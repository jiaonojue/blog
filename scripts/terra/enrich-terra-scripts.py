#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将 Kengxxiao/ArknightsGameData 官方国服剧情脚本（5,942 份 .txt）的 AVG 视觉 + 音频演出指令
逐句对齐并注入到 tmp/blog-terra/books/*.json（89 卷 · 1,567 节 · ~29 万条双语台词）：

每句仅增量写入变化的演出字段（保持体积小巧）：
  - bg  : 场景背景 .webp 文件名（位于自有仓 blog-terra-bg/backgrounds/），"" 表示黑屏
  - cg  : 全屏 CG .webp 文件名（位于自有仓 blog-terra-bg/images/），"" 表示关闭 CG
  - ch  : 当前在场角色槽位列表 [["l"|"m"|"r", "folder/sprite.webp", 1|0], ...]，[] 表示退场
  - bgm : BGM 切换，"" 表示停止音乐，或 [introMp3, loopMp3, volume]（位于自有仓 blog-terra-audio/）
  - bmv : 当前 BGM 音量调节（0.0~1.0，不重播曲目）
  - se  : 本句触发的音效/环境音列表 [[mp3Path, volume, loop(0|1), channel], ...]
  - ses : 本句停止的循环音效通道列表 ["bgs", ...]（"*" 表示停止全部循环音效）

同时输出精准去重的下载清单 E:/blog-assets/_cache/terra-manifest.json，
供后续本地化抓取与 WebP 压缩脚本使用，保证零 404 且 100% 托管于自有仓库。
"""

from __future__ import annotations

import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
STORY_DIR = ROOT / "tmp" / "ak-gamedata" / "zh_CN" / "gamedata" / "story"
STORY_VARS_PATH = STORY_DIR / "story_variables.json"
ASSETS_TREE_PATH = ROOT / "tmp" / "ak-assets-tree.json"
TERRA_BOOKS_DIR = ROOT / "tmp" / "blog-terra" / "books"

ASSET_CACHE_DIR = Path(r"E:\blog-assets\_cache")
AUDIO_DATA_PATH = ASSET_CACHE_DIR / "audio_data.json"
AUDIO_TREE_PATH = ASSET_CACHE_DIR / "ak-audio-tree.json"
MANIFEST_OUT_PATH = ASSET_CACHE_DIR / "terra-manifest.json"


def norm_zh(raw: str) -> str:
    if not raw:
        return ""
    s = raw.replace("{@nickname}", "博士").replace("Dr.{@nickname}", "博士")
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"[\s\u3000\W_]+", "", s, flags=re.UNICODE)
    return s.lower()


def to_webp_rel(png_rel: str) -> str:
    if not png_rel:
        return ""
    if png_rel.lower().endswith(".png"):
        return png_rel[:-4] + ".webp"
    return png_rel


def parse_float(raw: str | None, default: float) -> float:
    if raw is None or raw == "":
        return default
    try:
        v = float(raw)
        return max(0.0, min(1.0, round(v, 2)))
    except ValueError:
        return default


class AssetResolver:
    """将官方脚本里的 image/name/music/sound 参数精确解析为真实存在的文件路径。"""

    def __init__(
        self,
        tree_data: dict[str, list[str]],
        story_vars: dict[str, str],
        audio_data: dict[str, Any],
        audio_tree: dict[str, dict[str, Any]],
    ) -> None:
        # --- Visuals ---
        self.bg_map: dict[str, str] = {}
        for f in tree_data.get("backgrounds", []):
            stem = Path(f).stem.lower()
            self.bg_map.setdefault(stem, f)

        self.cg_map: dict[str, str] = {}
        for f in tree_data.get("images", []):
            stem = Path(f).stem.lower()
            self.cg_map.setdefault(stem, f)

        self.char_stem_map: dict[str, str] = {}
        self.char_folder_first: dict[str, str] = {}
        self.char_folder_files: dict[str, list[str]] = defaultdict(list)

        for rel in tree_data.get("characters", []):
            parts = rel.split("/")
            fname = parts[-1]
            stem = Path(fname).stem.lower()
            self.char_stem_map.setdefault(stem, rel)
            if len(parts) >= 2:
                folder = parts[0].lower()
                self.char_folder_files[folder].append(rel)
                self.char_folder_first.setdefault(folder, rel)

        self._char_cache: dict[str, str] = {}

        # --- Audio ---
        self.sv_low: dict[str, str] = {k.lower(): str(v) for k, v in story_vars.items()}
        self.audio_tree: dict[str, dict[str, Any]] = audio_tree
        self.audio_stem_map: dict[str, str] = {}
        for low_p, info in audio_tree.items():
            stem = os.path.splitext(os.path.basename(low_p))[0]
            self.audio_stem_map.setdefault(stem, info["path"])

        self.bank_map: dict[str, str] = {}
        for b in audio_data.get("soundFXBanks", []):
            name = (b.get("name") or "").lower()
            sounds = b.get("sounds") or []
            if name and sounds and sounds[0].get("asset"):
                self.bank_map[name] = sounds[0]["asset"]

        self._audio_cache: dict[str, str] = {}

    def resolve_bg(self, raw: str) -> str:
        k = Path(raw.strip()).stem.lower()
        return self.bg_map.get(k, "")

    def resolve_cg(self, raw: str) -> str:
        k = Path(raw.strip()).stem.lower()
        return self.cg_map.get(k, "")

    def resolve_char(self, raw: str) -> str:
        key = raw.strip()
        if not key:
            return ""
        low = key.lower()
        if low in self._char_cache:
            return self._char_cache[low]

        ans = self._resolve_char_uncached(low)
        self._char_cache[low] = ans
        return ans

    def _resolve_char_uncached(self, low: str) -> str:
        if low in self.char_stem_map:
            return self.char_stem_map[low]

        if "#" in low and "$" not in low:
            c = f"{low}$1"
            if c in self.char_stem_map:
                return self.char_stem_map[c]

        if "#" in low:
            base, suffix = low.split("#", 1)
            suffix_parts = suffix.split("$", 1)
            expr_num = suffix_parts[0]
            dollar = suffix_parts[1] if len(suffix_parts) > 1 else ""
            if dollar and f"{base}${dollar}" in self.char_stem_map:
                return self.char_stem_map[f"{base}${dollar}"]
            if f"{base}$1" in self.char_stem_map:
                return self.char_stem_map[f"{base}$1"]
            if f"{base}_{expr_num}" in self.char_stem_map:
                return self.char_stem_map[f"{base}_{expr_num}"]
            if base.endswith("_1"):
                alt = f"{base[:-2]}_{expr_num}"
                if alt in self.char_stem_map:
                    return self.char_stem_map[alt]
            if expr_num == "1" and base in self.char_stem_map:
                return self.char_stem_map[base]
            if "$" in low:
                no_dollar = low.split("$", 1)[0]
                if no_dollar in self.char_stem_map:
                    return self.char_stem_map[no_dollar]
            for fb in (f"{base}#1$1", f"{base}#1", base):
                if fb in self.char_stem_map:
                    return self.char_stem_map[fb]
            if base in self.char_folder_first:
                return self.char_folder_first[base]

        for fb in (f"{low}#1$1", f"{low}#1", f"{low}$1", f"{low}_1"):
            if fb in self.char_stem_map:
                return self.char_stem_map[fb]
        if low in self.char_folder_first:
            return self.char_folder_first[low]

        return ""

    def resolve_audio(self, raw_key: str) -> str:
        k = raw_key.strip()
        if not k:
            return ""
        if k in self._audio_cache:
            return self._audio_cache[k]
        ans = self._resolve_audio_uncached(k)
        self._audio_cache[k] = ans
        return ans

    def _resolve_audio_uncached(self, k: str) -> str:
        if k.startswith("$"):
            k = self.sv_low.get(k[1:].lower(), k[1:])
        kl = k.lower().replace("\\", "/")
        if kl.startswith("audio/"):
            kl = kl[6:]
        c1 = kl if kl.endswith(".mp3") else (kl + ".mp3")
        if c1 in self.audio_tree:
            return self.audio_tree[c1]["path"]
        c2 = "sound_beta_2/" + c1
        if c2 in self.audio_tree:
            return self.audio_tree[c2]["path"]
        stem = os.path.splitext(os.path.basename(kl))[0]
        if stem in self.audio_stem_map:
            return self.audio_stem_map[stem]
        if kl in self.bank_map:
            return self._resolve_audio_uncached(self.bank_map[kl])
        return ""


ATTR_RE = re.compile(r'([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^,\)\s]+))')


def parse_attrs(arg_str: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for m in ATTR_RE.finditer(arg_str):
        k = m.group(1).lower()
        v = m.group(2) if m.group(2) is not None else (m.group(3) if m.group(3) is not None else m.group(4))
        out[k] = v or ""
    return out


def norm_slot(raw: str) -> str:
    s = raw.strip().lower()
    if s in ("l", "left"):
        return "l"
    if s in ("r", "right"):
        return "r"
    return "m"


def snapshot_slots(slots: dict[str, str], focus: str) -> list[list[Any]]:
    order = ("l", "m", "r")
    active = [(s, slots[s]) for s in order if slots.get(s)]
    if not active:
        return []
    out: list[list[Any]] = []
    for s, path in active:
        if focus == "none":
            f = 0
        elif focus == "all" or not focus:
            f = 1
        else:
            f = 1 if s == focus else 0
        out.append([s, path, f])
    return out


def parse_ak_script(txt: str, resolver: AssetResolver) -> list[dict[str, Any]]:
    """逐行模拟明日方舟 AVG 引擎状态机（视觉 + 音频），输出每条台词/旁白对应的精确舞台快照。"""
    cur_bg = ""
    cur_cg = ""
    slots: dict[str, str] = {}
    focus = "all"

    # BGM state: "" or (intro, loop) + current volume
    cur_bgm_track: tuple[str, str] | None = None
    cur_bgm_vol: float = 0.6

    # Pending SFX events accumulated since previous line
    pending_se: list[list[Any]] = []
    pending_ses: list[str] = []

    records: list[dict[str, Any]] = []

    def emit_line(norm_text: str) -> None:
        nonlocal pending_se, pending_ses
        bgm_val: Any = "" if cur_bgm_track is None else [cur_bgm_track[0], cur_bgm_track[1], cur_bgm_vol]
        rec: dict[str, Any] = {
            "norm": norm_text,
            "bg": cur_bg,
            "cg": cur_cg,
            "ch": snapshot_slots(slots, focus),
            "bgm": bgm_val,
            "bgm_track": cur_bgm_track,
            "bgm_vol": cur_bgm_vol,
        }
        if pending_se:
            # 最多保留最近 4 条同时触发音效，防止单句过度叠加
            rec["se"] = pending_se[-4:]
            pending_se = []
        if pending_ses:
            rec["ses"] = list(dict.fromkeys(pending_ses))
            pending_ses = []
        records.append(rec)

    for raw_line in txt.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//"):
            continue

        # 1. 带发言人的对白行：[name="杜宾"] 台词正文
        if line.startswith("[name="):
            m = re.match(r'^\[name="([^"]*)"\]\s*(.*)$', line)
            if m:
                n = norm_zh(m.group(2).strip())
                if n:
                    emit_line(n)
            continue

        # 2. 指令行：[Command(k=v, ...)]
        if line.startswith("[") and "]" in line:
            m = re.match(r"^\[([A-Za-z0-9_]+)(?:\((.*)\))?\]\s*(.*)$", line)
            if not m:
                continue
            cmd = m.group(1).lower()
            attrs = parse_attrs(m.group(2) or "")
            trailing = m.group(3).strip()

            if cmd == "background":
                img = attrs.get("image", "").strip()
                cur_bg = resolver.resolve_bg(img) if img else ""
            elif cmd == "image":
                img = attrs.get("image", "").strip()
                cur_cg = resolver.resolve_cg(img) if img else ""
            elif cmd == "character":
                n1 = attrs.get("name", "").strip()
                n2 = attrs.get("name2", "").strip()
                if not n1 and not n2:
                    slots.clear()
                    focus = "all"
                else:
                    slots.clear()
                    if n1 and n2:
                        p1 = resolver.resolve_char(n1)
                        p2 = resolver.resolve_char(n2)
                        if p1:
                            slots["l"] = p1
                        if p2:
                            slots["r"] = p2
                        f_raw = attrs.get("focus", "").strip()
                        if f_raw == "1":
                            focus = "l"
                        elif f_raw == "2":
                            focus = "r"
                        elif f_raw == "-1":
                            focus = "none"
                        else:
                            focus = "all"
                    else:
                        p1 = resolver.resolve_char(n1 or n2)
                        if p1:
                            slots["m"] = p1
                        focus = "none" if attrs.get("focus") == "-1" else "m"
            elif cmd == "charslot":
                if not attrs or (not attrs.get("slot") and not attrs.get("name")):
                    slots.clear()
                    focus = "all"
                else:
                    slot = norm_slot(attrs.get("slot", "m"))
                    cname = attrs.get("name", "").strip()
                    if cname:
                        p = resolver.resolve_char(cname)
                        if p:
                            slots[slot] = p
                    elif attrs.get("ato") == "0":
                        slots.pop(slot, None)

                    f_raw = attrs.get("focus", "").strip().lower()
                    if f_raw:
                        if f_raw in ("n", "none", "-1"):
                            focus = "none"
                        elif f_raw == "all":
                            focus = "all"
                        else:
                            focus = norm_slot(f_raw)
                    elif cname and len(slots) == 1:
                        focus = slot
            elif cmd == "playmusic":
                intro_p = resolver.resolve_audio(attrs.get("intro", ""))
                loop_p = resolver.resolve_audio(attrs.get("key", ""))
                if intro_p or loop_p:
                    cur_bgm_track = (intro_p, loop_p or intro_p)
                    cur_bgm_vol = parse_float(attrs.get("volume"), 0.6)
            elif cmd == "stopmusic":
                cur_bgm_track = None
            elif cmd == "musicvolume":
                cur_bgm_vol = parse_float(attrs.get("volume"), cur_bgm_vol)
            elif cmd == "playsound":
                p = resolver.resolve_audio(attrs.get("key", ""))
                if p:
                    vol = parse_float(attrs.get("volume"), 0.8)
                    is_loop = 1 if attrs.get("loop", "").lower() == "true" else 0
                    ch_name = attrs.get("channel", "").strip()
                    pending_se.append([p, vol, is_loop, ch_name])
            elif cmd == "stopsound":
                ch_name = attrs.get("channel", "").strip() or "*"
                pending_ses.append(ch_name)
            elif cmd in ("subtitle", "sticker"):
                n = norm_zh(attrs.get("text", "").strip())
                if n:
                    emit_line(n)
            elif trailing:
                n = norm_zh(trailing)
                if n:
                    emit_line(n)
            continue

        # 3. 纯旁白行
        n = norm_zh(line)
        if n:
            emit_line(n)

    return records


def main() -> None:
    missing = [
        p
        for p in (STORY_DIR, STORY_VARS_PATH, ASSETS_TREE_PATH, AUDIO_DATA_PATH, AUDIO_TREE_PATH)
        if not p.exists()
    ]
    if missing:
        print(f"[enrich] 缺少必要文件: {missing}", file=sys.stderr)
        sys.exit(1)

    print("[enrich] 加载贴图树、story_variables、audio_data 与音频树……")
    tree_data = json.loads(ASSETS_TREE_PATH.read_text(encoding="utf-8-sig"))
    story_vars = json.loads(STORY_VARS_PATH.read_text(encoding="utf-8"))
    audio_data = json.loads(AUDIO_DATA_PATH.read_text(encoding="utf-8"))
    audio_tree = json.loads(AUDIO_TREE_PATH.read_text(encoding="utf-8"))
    resolver = AssetResolver(tree_data, story_vars, audio_data, audio_tree)

    txt_files = sorted(STORY_DIR.rglob("*.txt"))
    print(f"[enrich] 解析 {len(txt_files)} 份官方国服剧情脚本并建立倒排索引……")

    scripts_records: list[list[dict[str, Any]]] = []
    shingle_index: dict[str, list[int]] = defaultdict(list)

    for s_idx, p in enumerate(txt_files):
        txt = p.read_text(encoding="utf-8", errors="replace")
        recs = parse_ak_script(txt, resolver)
        scripts_records.append(recs)
        added = 0
        for r in recs:
            n = r["norm"]
            if len(n) >= 6:
                shingle_index[n[:12]].append(s_idx)
                added += 1
                if added >= 35:
                    break

    book_files = sorted(TERRA_BOOKS_DIR.glob("*.json"))
    matched_chapters = 0
    total_chapters = 0
    enriched_lines = 0
    total_lines = 0
    bgm_cues = 0
    se_cues = 0

    # Manifest of exact original files referenced across all 89 books
    used_bg: set[str] = set()
    used_cg: set[str] = set()
    used_ch: set[str] = set()
    used_audio: set[str] = set()

    for bf in book_files:
        book = json.loads(bf.read_text(encoding="utf-8"))
        for chap in book.get("chapters", []):
            total_chapters += 1
            items = chap.get("items", [])

            # 清理旧的视觉/音频增量字段，保证每次运行幂等
            for it in items:
                for k in ("bg", "cg", "ch", "bgm", "bmv", "se", "ses"):
                    it.pop(k, None)

            line_norms: list[tuple[int, str]] = []
            for idx, it in enumerate(items):
                if it.get("t") == "l":
                    n = norm_zh(it.get("z", ""))
                    if n:
                        line_norms.append((idx, n))
            total_lines += len(line_norms)
            if not line_norms:
                continue

            votes: dict[int, int] = defaultdict(int)
            probe_count = 0
            for _, n in line_norms:
                if len(n) < 6:
                    continue
                for s_idx in shingle_index.get(n[:12], ()):
                    votes[s_idx] += 1
                probe_count += 1
                if probe_count >= 25:
                    break

            if not votes:
                continue
            best_s_idx, best_votes = max(votes.items(), key=lambda kv: kv[1])
            if best_votes < max(2, min(4, probe_count // 3)):
                continue

            recs = scripts_records[best_s_idx]
            matched_chapters += 1

            r_ptr = 0
            r_len = len(recs)
            prev_bg: str | None = None
            prev_cg: str | None = None
            prev_ch: list[list[Any]] | None = None
            prev_bgm_track: tuple[str, str] | None = None
            prev_bgm_active = False
            prev_bgm_vol: float = 0.6

            for idx, n in line_norms:
                hit_idx = -1
                win_end = min(r_len, r_ptr + 18)
                for k in range(r_ptr, win_end):
                    rn = recs[k]["norm"]
                    if rn == n or (len(n) >= 6 and (rn.startswith(n[:10]) or n.startswith(rn[:10]))):
                        hit_idx = k
                        break
                if hit_idx < 0:
                    far_end = min(r_len, r_ptr + 60)
                    for k in range(win_end, far_end):
                        rn = recs[k]["norm"]
                        if rn == n or (len(n) >= 8 and (rn.startswith(n[:12]) or n.startswith(rn[:12]))):
                            hit_idx = k
                            break

                if hit_idx < 0:
                    continue

                rec = recs[hit_idx]
                r_ptr = hit_idx + 1
                it = items[idx]
                enriched_lines += 1

                # Visuals -> store .webp relative paths, record original .png in manifest
                if rec["bg"] != prev_bg:
                    if rec["bg"]:
                        used_bg.add(rec["bg"])
                    it["bg"] = to_webp_rel(rec["bg"])
                    prev_bg = rec["bg"]

                if rec["cg"] != prev_cg:
                    if rec["cg"]:
                        used_cg.add(rec["cg"])
                    it["cg"] = to_webp_rel(rec["cg"])
                    prev_cg = rec["cg"]

                if rec["ch"] != prev_ch:
                    webp_ch = []
                    for slot, png_p, foc in rec["ch"]:
                        used_ch.add(png_p)
                        webp_ch.append([slot, to_webp_rel(png_p), foc])
                    it["ch"] = webp_ch
                    prev_ch = rec["ch"]

                # Audio: BGM state delta
                trk = rec["bgm_track"]
                vol = rec["bgm_vol"]
                if trk is None:
                    if prev_bgm_active:
                        it["bgm"] = ""
                        prev_bgm_track = None
                        prev_bgm_active = False
                        bgm_cues += 1
                else:
                    if (not prev_bgm_active) or trk != prev_bgm_track:
                        intro_p, loop_p = trk
                        if intro_p:
                            used_audio.add(intro_p)
                        if loop_p:
                            used_audio.add(loop_p)
                        it["bgm"] = [intro_p, loop_p, vol]
                        prev_bgm_track = trk
                        prev_bgm_active = True
                        prev_bgm_vol = vol
                        bgm_cues += 1
                    elif abs(vol - prev_bgm_vol) >= 0.05:
                        it["bmv"] = vol
                        prev_bgm_vol = vol

                # Audio: SFX & Ambience cues
                if rec.get("se"):
                    it["se"] = rec["se"]
                    se_cues += len(rec["se"])
                    for se_item in rec["se"]:
                        used_audio.add(se_item[0])
                if rec.get("ses"):
                    it["ses"] = rec["ses"]

        bf.write_text(json.dumps(book, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Write deduplicated asset manifest
    audio_mb = sum(audio_tree[p.lower()]["size"] for p in used_audio if p.lower() in audio_tree) / (1024**2)
    manifest = {
        "backgrounds": sorted(used_bg),
        "images": sorted(used_cg),
        "characters": sorted(used_ch),
        "audio": sorted(used_audio),
        "stats": {
            "backgrounds": len(used_bg),
            "images": len(used_cg),
            "characters": len(used_ch),
            "audio": len(used_audio),
            "audio_raw_mb": round(audio_mb, 2),
        },
    }
    MANIFEST_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_OUT_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    books_mb = sum(p.stat().st_size for p in book_files) / 1024 / 1024
    print(
        f"[enrich] 完成！\n"
        f"  匹配章节   : {matched_chapters} / {total_chapters} ({matched_chapters * 100 / max(1, total_chapters):.1f}%)\n"
        f"  对齐句数   : {enriched_lines} / {total_lines} ({enriched_lines * 100 / max(1, total_lines):.1f}%)\n"
        f"  BGM 切换点 : {bgm_cues}，SFX/环境音触发点 : {se_cues}\n"
        f"  去重素材   : bg={len(used_bg)}, cg={len(used_cg)}, ch={len(used_ch)}, audio={len(used_audio)} ({audio_mb:.1f} MB)\n"
        f"  更新后 books/*.json 总大小 : {books_mb:.2f} MB\n"
        f"  清单输出   : {MANIFEST_OUT_PATH}"
    )


if __name__ == "__main__":
    main()
