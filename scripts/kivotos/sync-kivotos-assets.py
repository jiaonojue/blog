#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
根据 E:/blog-assets/_cache/kivotos/kivotos-manifest.json，多线程断点续传拉取
蔚蓝档案全剧情实际用到的所有素材（100% 走中国大陆腾讯云 COS yuuka.cdn.diyigemt.com，
命中 Clash GEOIP,CN,DIRECT，0 代理流量），先落盘本地资源池 E:/blog-assets/_kivotos_pool/，
再按单仓 <= 650 MB 原子装箱到自有仓库目录：

  - E:/blog-assets/blog-kivotos-bg        (或 bg-a / bg-b)
  - E:/blog-assets/blog-kivotos-spine-a/b/c...  (完整 .skel+.atlas+.png 原子归属同一仓)
  - E:/blog-assets/blog-kivotos-audio-a/b...    (BGM MP3 + SFX + 日配语音)

最后自动生成 E:/blog-assets/blog-kivotos/shards.json 供前端零硬编码路由。
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import os
import shutil
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image

ASSET_ROOT = Path(r"E:\blog-assets")
MANIFEST_PATH = ASSET_ROOT / "_cache" / "kivotos" / "kivotos-manifest.json"
POOL_ROOT = ASSET_ROOT / "_kivotos_pool"
KIVOTOS_DATA_ROOT = ASSET_ROOT / "blog-kivotos"

CDN_HOST = "yuuka.cdn.diyigemt.com"
BASE_MAIN = f"https://{CDN_HOST}/image/ba-all-data"
BASE_S42 = f"https://{CDN_HOST}/image/ba-all-data-spine42"

WORKERS = 16
MAX_RETRIES = 4
SHARD_MAX_BYTES = 640 * 1024 * 1024  # 严格 <= 640 MB/仓，远离 GitHub 1 GB 上限


class StrictCnCosRedirect(urllib.request.HTTPRedirectHandler):
    """严格护栏：只允许访问中国大陆腾讯云 COS 域名，杜绝任何跳转进入代理。"""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        host = (urllib.parse.urlparse(newurl).hostname or "").lower()
        if host != CDN_HOST:
            raise RuntimeError(f"Blocked unexpected redirect: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), StrictCnCosRedirect())


def enc_url_path(path: str) -> str:
    return "/".join(urllib.parse.quote(seg, safe="") for seg in path.strip("/").split("/"))


def fetch_cos(url: str) -> bytes | None:
    for attempt in range(MAX_RETRIES):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with opener.open(req, timeout=30) as r:
                if r.status == 200:
                    data = r.read()
                    if data:
                        return data
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(0.5 * (attempt + 1))
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return None


def sync_image_webp(rel: str, urls: list[str], keep_alpha: bool, quality: int = 84) -> tuple[str, int]:
    dst = POOL_ROOT / rel
    if dst.exists() and dst.stat().st_size > 0:
        return ("skip", dst.stat().st_size)
    raw = None
    for url in urls:
        raw = fetch_cos(url)
        if raw:
            break
    if not raw:
        return ("miss", 0)
    try:
        im = Image.open(io.BytesIO(raw))
        if keep_alpha:
            if im.mode not in ("RGBA", "RGB"):
                im = im.convert("RGBA")
        else:
            if im.mode != "RGB":
                im = im.convert("RGB")
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_suffix(".webp.tmp")
        im.save(tmp, format="WEBP", quality=quality, method=4)
        os.replace(tmp, dst)
        return ("ok", dst.stat().st_size)
    except Exception:
        return ("err", 0)


def sync_spine_folder(folder: str, prefer_s42: bool) -> tuple[str, int]:
    sp_dir = POOL_ROOT / "spine" / folder
    skel_dst = sp_dir / f"{folder}.skel"
    atlas_dst = sp_dir / f"{folder}.atlas"
    if skel_dst.exists() and atlas_dst.exists() and skel_dst.stat().st_size > 0:
        # 检查 atlas 中引用的 png 是否都已存在
        pages = [ln.strip() for ln in atlas_dst.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip().lower().endswith(".png")]
        if pages and all((sp_dir / p).exists() and (sp_dir / p).stat().st_size > 0 for p in pages):
            tot = sum(f.stat().st_size for f in sp_dir.iterdir() if f.is_file())
            return ("skip", tot)

    bases = (BASE_S42, BASE_MAIN) if prefer_s42 else (BASE_MAIN, BASE_S42)
    chosen_base = ""
    skel_bytes: bytes | None = None
    atlas_bytes: bytes | None = None
    for base in bases:
        sb = fetch_cos(f"{base}/spine/{folder}/{folder}.skel")
        if sb:
            ab = fetch_cos(f"{base}/spine/{folder}/{folder}.atlas")
            if ab:
                chosen_base = base
                skel_bytes = sb
                atlas_bytes = ab
                break
    if not chosen_base or not skel_bytes or not atlas_bytes:
        return ("miss", 0)

    pages = [
        ln.strip()
        for ln in atlas_bytes.decode("utf-8", errors="ignore").splitlines()
        if ln.strip().lower().endswith(".png")
    ]
    sp_dir.mkdir(parents=True, exist_ok=True)
    tot = len(skel_bytes) + len(atlas_bytes)
    for pg in pages:
        pg_dst = sp_dir / pg
        if not (pg_dst.exists() and pg_dst.stat().st_size > 0):
            pb = fetch_cos(f"{chosen_base}/spine/{folder}/{urllib.parse.quote(pg)}")
            if not pb:
                return ("miss", 0)
            tmp = pg_dst.with_suffix(".png.tmp")
            tmp.write_bytes(pb)
            os.replace(tmp, pg_dst)
        tot += pg_dst.stat().st_size

    skel_dst.write_bytes(skel_bytes)
    atlas_dst.write_bytes(atlas_bytes)
    return ("ok", tot)


def sync_raw_audio(rel: str, urls: list[str]) -> tuple[str, int]:
    dst = POOL_ROOT / rel
    if dst.exists() and dst.stat().st_size > 0:
        return ("skip", dst.stat().st_size)
    # 兼容之前已落盘的 .ogg 同名文件（如新 BGM 为 ogg）
    if dst.suffix.lower() == ".mp3":
        alt = dst.with_suffix(".ogg")
        if alt.exists() and alt.stat().st_size > 0:
            return ("skip", alt.stat().st_size)
    for u in urls:
        raw = fetch_cos(u)
        if raw:
            ext = Path(urllib.parse.urlparse(u).path).suffix.lower()
            real_dst = dst.with_suffix(ext) if ext in (".mp3", ".ogg", ".wav") else dst
            real_dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = real_dst.with_suffix(real_dst.suffix + ".tmp")
            tmp.write_bytes(raw)
            os.replace(tmp, real_dst)
            return ("ok", len(raw))
    return ("miss", 0)


def run_batch(label: str, tasks: list[Any], fn: Any) -> tuple[int, int, int, int]:
    t0 = time.time()
    total = len(tasks)
    done = ok = skip = miss = total_bytes = 0
    print(f"[kivo-sync] 开始 {label}（{total} 项，{WORKERS} 线程，大陆腾讯云 COS 直连）……", flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = [ex.submit(fn, *t) for t in tasks]
        for fut in concurrent.futures.as_completed(futs):
            st, sz = fut.result()
            done += 1
            total_bytes += sz
            if st == "ok":
                ok += 1
            elif st == "skip":
                skip += 1
            else:
                miss += 1
            if done % 200 == 0 or done == total:
                print(
                    f"  [{label}] {done}/{total} (新拉 {ok}, 跳过 {skip}, 缺席/404 {miss}) "
                    f"占 {total_bytes/(1024**2):.1f} MB | {time.time()-t0:.1f}s",
                    flush=True,
                )
    return ok, skip, miss, total_bytes


def pack_into_shards(
    prefix: str,
    units: list[tuple[str, list[Path]]],
    shard_map: dict[str, str],
) -> list[tuple[str, float]]:
    """将原子资源单元按 <= SHARD_MAX_BYTES 装箱到 E:/blog-assets/{prefix}-{a,b,c...}（单仓时省去后缀）。"""
    # 计算各单元字节数
    sized: list[tuple[str, list[Path], int]] = []
    for key, files in units:
        valid = [f for f in files if f.exists() and f.is_file()]
        if not valid:
            continue
        sized.append((key, valid, sum(f.stat().st_size for f in valid)))

    total_sz = sum(x[2] for x in sized)
    if total_sz == 0:
        return []

    bins: list[list[tuple[str, list[Path], int]]] = [[]]
    cur_sz = 0
    for item in sized:
        if cur_sz > 0 and cur_sz + item[2] > SHARD_MAX_BYTES:
            bins.append([])
            cur_sz = 0
        bins[-1].append(item)
        cur_sz += item[2]

    repo_summaries: list[tuple[str, float]] = []
    for idx, b in enumerate(bins):
        suffix = "" if len(bins) == 1 else f"-{chr(ord('a') + idx)}"
        repo_name = f"{prefix}{suffix}"
        repo_dir = ASSET_ROOT / repo_name
        repo_dir.mkdir(parents=True, exist_ok=True)
        b_bytes = 0
        for key, files, sz in b:
            shard_map[key] = repo_name
            b_bytes += sz
            for src in files:
                rel = src.relative_to(POOL_ROOT)
                dst = repo_dir / rel
                if not (dst.exists() and dst.stat().st_size == src.stat().st_size):
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    # 硬链接优先（同在 E 盘，0 额外磁盘复制且 100% 独立文件），失败则复制
                    try:
                        if dst.exists():
                            dst.unlink()
                        os.link(src, dst)
                    except OSError:
                        shutil.copy2(src, dst)
        (repo_dir / ".nojekyll").touch(exist_ok=True)
        (repo_dir / "README.md").write_text(
            f"# {repo_name}\n\nBlue Archive assets shard ({b_bytes/(1024**2):.1f} MB) for jiaonojue/blog.\n",
            encoding="utf-8",
        )
        repo_summaries.append((repo_name, b_bytes / (1024**2)))
    return repo_summaries


def main() -> None:
    if not MANIFEST_PATH.exists():
        print(f"[kivo-sync] 找不到清单: {MANIFEST_PATH}", file=sys.stderr)
        sys.exit(1)

    m = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    POOL_ROOT.mkdir(parents=True, exist_ok=True)

    # 1. 背景 WebP + 弹窗 CG WebP + 头像 WebP
    img_tasks = []
    for it in m["bgs"]:
        raw_p = it["raw"]
        cands = [f"{BASE_MAIN}/{enc_url_path(raw_p)}.jpg", f"{BASE_MAIN}/{enc_url_path(raw_p)}.png"]
        if raw_p.lower().endswith("_c"):
            no_c = raw_p[:-2]
            cands.append(f"{BASE_MAIN}/{enc_url_path(no_c)}.jpg")
            cands.append(f"{BASE_MAIN}/{enc_url_path(no_c)}.png")
        img_tasks.append((it["rel"], cands, False, 84))
    for it in m["popups"]:
        p_raw = urllib.parse.quote(it["raw"])
        img_tasks.append((
            it["rel"],
            [
                f"{BASE_MAIN}/UIs/03_Scenario/04_ScenarioImage/{p_raw}.png",
                f"{BASE_MAIN}/UIs/03_Scenario/04_ScenarioImage/{p_raw}.jpg",
            ],
            True,
            84,
        ))
    for it in m["avatars"]:
        a_raw = enc_url_path(it["raw"])
        img_tasks.append((it["rel"], [f"{BASE_MAIN}/{a_raw}.png", f"{BASE_MAIN}/{a_raw}.jpg"], True, 82))
    run_batch("背景/弹窗CG/头像(WebP)", img_tasks, sync_image_webp)

    # 2. Spine 4.2 骨骼模型（.skel + .atlas + 全部图集 .png）
    sp_tasks = [(it["folder"], bool(it["spine42"])) for it in m["spines"]]
    run_batch("Spine 4.2 骨骼模型", sp_tasks, sync_spine_folder)

    # 3. 音频：BGM (MP3 优先，新曲自动回退 OGG) + SFX WAV + 日配语音 MP3 (兼容去掉 _gl 后缀)
    au_tasks = []
    for it in m["bgms"]:
        enc_b = enc_url_path(it["raw"])
        au_tasks.append((it["rel"], [f"{BASE_MAIN}/{enc_b}.mp3", f"{BASE_MAIN}/{enc_b}.ogg"]))
    for it in m["sfx"]:
        if it["raw"] == "999":
            continue
        au_tasks.append((it["rel"], [f"{BASE_MAIN}/Audio/Sound/{urllib.parse.quote(it['raw'])}.wav"]))
    for it in m["voices"]:
        raw_v = it["raw"].replace("Audio/VOC_JP/", "Audio/VoiceJp/Character_voice/")
        cands = [f"{BASE_MAIN}/{enc_url_path(raw_v)}.mp3"]
        if raw_v.lower().endswith("_gl"):
            cands.append(f"{BASE_MAIN}/{enc_url_path(raw_v[:-3])}.mp3")
        cands.append(f"{BASE_MAIN}/Audio/VoiceJp/{enc_url_path(it['raw'])}.mp3")
        au_tasks.append((it["rel"], cands))
    run_batch("BGM/音效/日配语音", au_tasks, sync_raw_audio)

    # 4. 按 <= 640 MB/仓自动原子分片装箱 + 生成 shards.json
    print("\n[kivo-sync] 开始自动安全分片装箱（单仓 <= 640 MB）……", flush=True)
    shard_map: dict[str, str] = {}

    bg_units = []
    for group_key in ("bgs", "popups", "avatars"):
        for it in m[group_key]:
            bg_units.append((it["rel"], [POOL_ROOT / it["rel"]]))
    bg_repos = pack_into_shards("blog-kivotos-bg", bg_units, shard_map)

    sp_units = []
    for it in m["spines"]:
        folder = it["folder"]
        sp_dir = POOL_ROOT / "spine" / folder
        if sp_dir.exists():
            sp_units.append((f"spine/{folder}", sorted(sp_dir.iterdir())))
    sp_repos = pack_into_shards("blog-kivotos-spine", sp_units, shard_map)

    au_units = []
    ogg_bgm_rewrites: dict[str, str] = {}
    for group_key in ("bgms", "sfx", "voices"):
        for it in m[group_key]:
            rel_p = it["rel"]
            fp = POOL_ROOT / rel_p
            if not fp.exists() and rel_p.endswith(".mp3"):
                alt_rel = rel_p[:-4] + ".ogg"
                alt_fp = POOL_ROOT / alt_rel
                if alt_fp.exists():
                    ogg_bgm_rewrites[rel_p] = alt_rel
                    rel_p = alt_rel
                    fp = alt_fp
            au_units.append((rel_p, [fp]))
    au_repos = pack_into_shards("blog-kivotos-audio", au_units, shard_map)

    # 若部分 BGM 实际落盘为 .ogg，同步更新 blog-kivotos/tables.json 中的路径后缀
    tables_path = KIVOTOS_DATA_ROOT / "tables.json"
    if ogg_bgm_rewrites and tables_path.exists():
        t_data = json.loads(tables_path.read_text(encoding="utf-8"))
        changed = 0
        for bid, entry in (t_data.get("bgms") or {}).items():
            old_p = entry.get("p")
            if old_p in ogg_bgm_rewrites:
                entry["p"] = ogg_bgm_rewrites[old_p]
                changed += 1
        if changed:
            tables_path.write_text(
                json.dumps(t_data, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            print(f"[kivo-sync] 已同步更新 tables.json 中 {changed} 首 .ogg BGM 路径。", flush=True)

    all_repos = bg_repos + sp_repos + au_repos
    shards_payload = {
        "defaultBgRepo": bg_repos[0][0] if bg_repos else "blog-kivotos-bg",
        "repos": [r[0] for r in all_repos],
        "map": shard_map,
    }
    KIVOTOS_DATA_ROOT.mkdir(parents=True, exist_ok=True)
    (KIVOTOS_DATA_ROOT / "shards.json").write_text(
        json.dumps(shards_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    print("\n[kivo-sync] 全量分片装箱完成！自有仓库目录清单：", flush=True)
    for rname, mb in all_repos:
        print(f"  E:\\blog-assets\\{rname:24s} : {mb:6.1f} MB", flush=True)
    print(f"  合计自有分片仓: {len(all_repos)} 个，总计 {sum(x[1] for x in all_repos):.1f} MB", flush=True)


if __name__ == "__main__":
    main()
