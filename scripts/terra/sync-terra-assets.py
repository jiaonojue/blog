#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
根据 E:/blog-assets/_cache/terra-manifest.json，多线程断点续传拉取全部 89 卷方舟剧情
实际用到的视觉素材与音频素材到本地 E:/blog-assets/ 目录，并按自有仓库分片整理：

  - E:/blog-assets/blog-terra-bg/backgrounds/*.webp  (900 张场景背景，WebP q84)
  - E:/blog-assets/blog-terra-bg/images/*.webp       (1,253 张剧情 CG，WebP q84)
  - E:/blog-assets/blog-terra-ch/characters/**/*.webp (7,761 张透明差分立绘，RGBA WebP q82)
  - E:/blog-assets/blog-terra-audio/sound_beta_2/**/*.mp3 (1,931 个原版 BGM/音效 MP3)

支持完整断点续传：已存在且非空的目标文件会自动跳过。
"""

from __future__ import annotations

import concurrent.futures
import io
import json
import os
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image

ASSET_ROOT = Path(r"E:\blog-assets")
MANIFEST_PATH = ASSET_ROOT / "_cache" / "terra-manifest.json"

BG_REPO_DIR = ASSET_ROOT / "blog-terra-bg"
CH_REPO_DIR = ASSET_ROOT / "blog-terra-ch"
AUDIO_REPO_DIR = ASSET_ROOT / "blog-terra-audio"

MIRROR_HOSTS = (
    "hk.gh-proxy.org",
    "hk.gh-proxy.org",
    "edgeone.gh-proxy.org",
)
ALLOWED_DIRECT_SUFFIXES = (".gh-proxy.org",)
AVG_PREFIX = "/https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/avg"
AUDIO_PREFIX = "/https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/voice/assets/dyn/audio"

WORKERS = 14
MAX_RETRIES = 5


class _StrictDirectRedirect(urllib.request.HTTPRedirectHandler):
    """安全护栏：禁止任何跳转脱离已配置 DIRECT 的白名单域名，杜绝误耗代理流量。"""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        host = (urllib.parse.urlparse(newurl).hostname or "").lower()
        if not any(host == s.lstrip(".") or host.endswith(s) for s in ALLOWED_DIRECT_SUFFIXES):
            raise RuntimeError(f"Blocked unexpected redirect outside DIRECT allowlist: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _StrictDirectRedirect())
_host_counter = 0
_host_lock = threading.Lock()


def _next_host(offset: int = 0) -> str:
    global _host_counter
    with _host_lock:
        idx = (_host_counter + offset) % len(MIRROR_HOSTS)
        _host_counter += 1
    return MIRROR_HOSTS[idx]


def fetch_bytes(url_path: str) -> bytes:
    last_err: Exception | None = None
    for attempt in range(MAX_RETRIES):
        host = _next_host(attempt)
        url = f"https://{host}{url_path}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with _opener.open(req, timeout=35) as resp:
                data = resp.read()
                if resp.status == 200 and data:
                    return data
                raise RuntimeError(f"HTTP {resp.status}: {url}")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise FileNotFoundError(f"404: {url_path}") from e
            last_err = e
            time.sleep(0.6 * (attempt + 1))
        except Exception as e:
            last_err = e
            time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"Failed after {MAX_RETRIES} retries: {url_path} ({last_err})")


def encode_path(rel: str) -> str:
    return "/".join(urllib.parse.quote(seg, safe="") for seg in rel.split("/"))


def to_webp_rel(rel: str) -> str:
    return rel[:-4] + ".webp" if rel.lower().endswith(".png") else rel


def process_image_task(kind: str, rel: str, dst_root: Path, quality: int, keep_alpha: bool) -> tuple[str, int, str]:
    dst = dst_root / kind / Path(to_webp_rel(rel))
    if dst.exists() and dst.stat().st_size > 0:
        return ("skip", dst.stat().st_size, "")

    url_path = f"{AVG_PREFIX}/{kind}/{encode_path(rel)}"
    try:
        raw = fetch_bytes(url_path)
        im = Image.open(io.BytesIO(raw))
        if keep_alpha:
            if im.mode not in ("RGBA", "RGB"):
                im = im.convert("RGBA")
        else:
            if im.mode in ("RGBA", "LA") and im.getextrema()[-1][0] < 255:
                im = im.convert("RGBA")
            elif im.mode != "RGB":
                im = im.convert("RGB")

        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_suffix(".webp.tmp")
        im.save(tmp, format="WEBP", quality=quality, method=4)
        os.replace(tmp, dst)
        return ("ok", dst.stat().st_size, "")
    except Exception as e:
        return ("err", 0, f"{kind}/{rel}: {e}")


def process_audio_task(rel: str, dst_root: Path) -> tuple[str, int, str]:
    dst = dst_root / Path(rel)
    if dst.exists() and dst.stat().st_size > 0:
        return ("skip", dst.stat().st_size, "")

    url_path = f"{AUDIO_PREFIX}/{encode_path(rel)}"
    try:
        raw = fetch_bytes(url_path)
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_suffix(".mp3.tmp")
        tmp.write_bytes(raw)
        os.replace(tmp, dst)
        return ("ok", len(raw), "")
    except Exception as e:
        return ("err", 0, f"{rel}: {e}")


def run_batch(label: str, tasks: list[Any], fn: Any) -> tuple[int, int, list[str], int]:
    t0 = time.time()
    total = len(tasks)
    done = 0
    ok_cnt = 0
    skip_cnt = 0
    total_bytes = 0
    errors: list[str] = []

    print(f"[sync] 开始 {label}（共 {total} 个文件，{WORKERS} 线程）……", flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = [ex.submit(fn, *t) for t in tasks]
        for fut in concurrent.futures.as_completed(futs):
            status, sz, err = fut.result()
            done += 1
            total_bytes += sz
            if status == "ok":
                ok_cnt += 1
            elif status == "skip":
                skip_cnt += 1
            else:
                errors.append(err)
            if done % 400 == 0 or done == total:
                elapsed = time.time() - t0
                print(
                    f"  [{label}] {done}/{total} (新拉取 {ok_cnt}, 跳过 {skip_cnt}, 失败 {len(errors)}) "
                    f"已占 {total_bytes / (1024**2):.1f} MB | {elapsed:.1f}s",
                    flush=True,
                )
    return ok_cnt, skip_cnt, errors, total_bytes


def dir_size_mb(p: Path) -> float:
    if not p.exists():
        return 0.0
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file() and ".git" not in f.parts) / (1024**2)


def main() -> None:
    if not MANIFEST_PATH.exists():
        print(f"[sync] 找不到清单文件: {MANIFEST_PATH}", file=sys.stderr)
        sys.exit(1)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    # 1. Backgrounds + CGs -> blog-terra-bg
    bg_tasks = [("backgrounds", r, BG_REPO_DIR, 84, False) for r in manifest["backgrounds"]]
    cg_tasks = [("images", r, BG_REPO_DIR, 84, False) for r in manifest["images"]]
    _, _, err_bg, _ = run_batch("背景与CG(WebP)", bg_tasks + cg_tasks, process_image_task)

    # 2. Characters -> blog-terra-ch
    ch_tasks = [("characters", r, CH_REPO_DIR, 82, True) for r in manifest["characters"]]
    _, _, err_ch, _ = run_batch("角色差分立绘(RGBA WebP)", ch_tasks, process_image_task)

    # 3. Audio -> blog-terra-audio
    au_tasks = [(r, AUDIO_REPO_DIR) for r in manifest["audio"]]
    _, _, err_au, _ = run_batch("BGM与音效(MP3)", au_tasks, process_audio_task)

    all_errors = err_bg + err_ch + err_au
    print(
        "\n[sync] 全部同步完成！本地仓库目录体积统计：\n"
        f"  E:\\blog-assets\\blog-terra-bg    : {dir_size_mb(BG_REPO_DIR):.1f} MB\n"
        f"  E:\\blog-assets\\blog-terra-ch    : {dir_size_mb(CH_REPO_DIR):.1f} MB\n"
        f"  E:\\blog-assets\\blog-terra-audio : {dir_size_mb(AUDIO_REPO_DIR):.1f} MB\n"
        f"  总失败数 : {len(all_errors)}",
        flush=True,
    )
    if all_errors:
        err_log = ASSET_ROOT / "_cache" / "terra-sync-errors.txt"
        err_log.write_text("\n".join(all_errors), encoding="utf-8")
        print(f"  失败明细已写入: {err_log}", flush=True)
        for line in all_errors[:10]:
            print("   ERR:", line, flush=True)


if __name__ == "__main__":
    main()
