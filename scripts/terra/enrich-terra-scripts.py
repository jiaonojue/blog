#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将 Kengxxiao/ArknightsGameData 官方国服剧情脚本（1,741 份 .txt）的 AVG 演出指令
逐句对齐并注入到 tmp/blog-terra/books/*.json（89 卷 · 1,567 节 · 30.6 万条双语台词）：

每句仅增量写入变化的演出字段（保持体积小巧）：
  - bg : 官方背景图文件名（位于 ArknightsAssets2/cn/assets/dyn/avg/backgrounds/），"" 表示黑屏
  - cg : 官方全屏 CG 文件名（位于 ArknightsAssets2/cn/assets/dyn/avg/images/），"" 表示关闭 CG
  - ch : 当前在场角色槽位列表 [["l"|"m"|"r", "folder/sprite.png", 1|0], ...]，[] 表示退场

所有 bg / cg / ch 路径均对照 tmp/ak-assets-tree.json（17,155 张真实贴图树）
做存在性校验，保证零 404 破图。
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
STORY_DIR = ROOT / "tmp" / "ak-gamedata" / "zh_CN" / "gamedata" / "story"
ASSETS_TREE_PATH = ROOT / "tmp" / "ak-assets-tree.json"
TERRA_BOOKS_DIR = ROOT / "tmp" / "blog-terra" / "books"


def norm_zh(raw: str) -> str:
    if not raw:
        return ""
    s = raw.replace("{@nickname}", "博士").replace("Dr.{@nickname}", "博士")
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"[\s\u3000\W_]+", "", s, flags=re.UNICODE)
    return s.lower()


class AssetResolver:
    """将官方脚本里的 image/name 参数精确解析为 ArknightsAssets2 中真实存在的文件路径。"""

    def __init__(self, tree_data: dict[str, list[str]]) -> None:
        self.bg_map: dict[str, str] = {}
        for f in tree_data.get("backgrounds", []):
            stem = Path(f).stem.lower()
            self.bg_map.setdefault(stem, f)

        self.cg_map: dict[str, str] = {}
        for f in tree_data.get("images", []):
            stem = Path(f).stem.lower()
            self.cg_map.setdefault(stem, f)

        # stem -> relative path inside characters/ (e.g. "char_148_nearl_4" -> "char_148_nearl_1/char_148_nearl_4.png")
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
        # 1. 直接精确匹配（含 #N$M、avg_npc 等）
        if low in self.char_stem_map:
            return self.char_stem_map[low]

        # 2. 常见默认 $1 补全（如 avg_1037_amiya3_1#10 -> avg_1037_amiya3_1#10$1）
        if "#" in low and "$" not in low:
            c = f"{low}$1"
            if c in self.char_stem_map:
                return self.char_stem_map[c]

        # 3. 经典老格式：char_148_nearl_1#4 -> char_148_nearl_4；char_130_doberm_ex#2 -> char_130_doberm_ex_2
        if "#" in low:
            base, suffix = low.split("#", 1)
            expr_num = suffix.split("$", 1)[0]
            # 尝试 base + "_" + expr_num
            if f"{base}_{expr_num}" in self.char_stem_map:
                return self.char_stem_map[f"{base}_{expr_num}"]
            # 若 base 以 _1 结尾，替换为 _<expr_num>（如 char_148_nearl_1#4 -> char_148_nearl_4）
            if base.endswith("_1"):
                alt = f"{base[:-2]}_{expr_num}"
                if alt in self.char_stem_map:
                    return self.char_stem_map[alt]
            # 若 expr_num == "1"，尝试直接用 base
            if expr_num == "1" and base in self.char_stem_map:
                return self.char_stem_map[base]
            # 去掉 $M 再试
            if "$" in low:
                no_dollar = low.split("$", 1)[0]
                if no_dollar in self.char_stem_map:
                    return self.char_stem_map[no_dollar]
            # 退回到同角色目录的 #1$1 / #1 / 第一张立绘
            for fb in (f"{base}#1$1", f"{base}#1", base):
                if fb in self.char_stem_map:
                    return self.char_stem_map[fb]
            if base in self.char_folder_first:
                return self.char_folder_first[base]

        # 4. 裸目录名（无 #）：补 #1$1 或 #1 或取目录首图
        for fb in (f"{low}#1$1", f"{low}#1", f"{low}_1"):
            if fb in self.char_stem_map:
                return self.char_stem_map[fb]
        if low in self.char_folder_first:
            return self.char_folder_first[low]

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


def snapshot_slots(
    slots: dict[str, str], focus: str
) -> list[list[Any]]:
    """序列化当前立绘槽位为稳定列表：[['l', path, 1|0], ...]。"""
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
    """逐行模拟明日方舟 AVG 引擎状态机，输出每条台词/旁白对应的精确舞台快照。"""
    cur_bg = ""
    cur_cg = ""
    slots: dict[str, str] = {}
    focus = "all"

    records: list[dict[str, Any]] = []

    for raw_line in txt.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//"):
            continue

        # 1. 带发言人的对白行：[name="杜宾"] 台词正文
        if line.startswith("[name="):
            m = re.match(r'^\[name="([^"]*)"\]\s*(.*)$', line)
            if m:
                text = m.group(2).strip()
                n = norm_zh(text)
                if n:
                    records.append(
                        {
                            "norm": n,
                            "bg": cur_bg,
                            "cg": cur_cg,
                            "ch": snapshot_slots(slots, focus),
                        }
                    )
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
                if not attrs:
                    slots.clear()
                    focus = "all"
                else:
                    slot = norm_slot(attrs.get("slot", "m"))
                    cname = attrs.get("name", "").strip()
                    if cname:
                        p = resolver.resolve_char(cname)
                        if p:
                            slots[slot] = p
                    # 淡出退场指令（afrom=1, ato=0 且无新 name）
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
            elif cmd in ("subtitle", "sticker"):
                text = attrs.get("text", "").strip()
                n = norm_zh(text)
                if n:
                    records.append(
                        {
                            "norm": n,
                            "bg": cur_bg,
                            "cg": cur_cg,
                            "ch": snapshot_slots(slots, focus),
                        }
                    )
            elif trailing:
                n = norm_zh(trailing)
                if n:
                    records.append(
                        {
                            "norm": n,
                            "bg": cur_bg,
                            "cg": cur_cg,
                            "ch": snapshot_slots(slots, focus),
                        }
                    )
            continue

        # 3. 纯旁白行
        n = norm_zh(line)
        if n:
            records.append(
                {
                    "norm": n,
                    "bg": cur_bg,
                    "cg": cur_cg,
                    "ch": snapshot_slots(slots, focus),
                }
            )

    return records


def main() -> None:
    if not STORY_DIR.exists() or not ASSETS_TREE_PATH.exists():
        print("[enrich] 缺少 tmp/ak-gamedata 或 tmp/ak-assets-tree.json", file=sys.stderr)
        sys.exit(1)

    print("[enrich] 加载 ArknightsAssets2 贴图树……")
    tree_data = json.loads(ASSETS_TREE_PATH.read_text(encoding="utf-8-sig"))
    resolver = AssetResolver(tree_data)

    txt_files = sorted(STORY_DIR.rglob("*.txt"))
    print(f"[enrich] 解析 {len(txt_files)} 份官方国服剧情脚本并建立倒排索引……")

    scripts_records: list[list[dict[str, Any]]] = []
    # 10字规范片段 -> 脚本下标集合（用于 O(1) 锁定对应官方脚本）
    shingle_index: dict[str, list[int]] = defaultdict(list)

    for s_idx, p in enumerate(txt_files):
        txt = p.read_text(encoding="utf-8", errors="replace")
        recs = parse_ak_script(txt, resolver)
        scripts_records.append(recs)
        # 对脚本的若干条代表性长句建索引
        added = 0
        for r in recs:
            n = r["norm"]
            if len(n) >= 6:
                key = n[:12]
                shingle_index[key].append(s_idx)
                added += 1
                if added >= 35:
                    break

    book_files = sorted(TERRA_BOOKS_DIR.glob("*.json"))
    matched_chapters = 0
    total_chapters = 0
    enriched_lines = 0
    total_lines = 0

    for bf in book_files:
        book = json.loads(bf.read_text(encoding="utf-8"))
        for chap in book.get("chapters", []):
            total_chapters += 1
            items = chap.get("items", [])
            line_norms: list[tuple[int, str]] = []
            for idx, it in enumerate(items):
                if it.get("t") == "l":
                    n = norm_zh(it.get("z", ""))
                    if n:
                        line_norms.append((idx, n))
            total_lines += len(line_norms)
            if not line_norms:
                continue

            # 投票选出最匹配的官方脚本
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

            # 线性双指针逐句对齐并增量写入 bg / cg / ch
            r_ptr = 0
            r_len = len(recs)
            prev_bg: str | None = None
            prev_cg: str | None = None
            prev_ch: list[list[Any]] | None = None

            for idx, n in line_norms:
                hit_idx = -1
                # 先在附近窗口 [r_ptr, r_ptr + 18] 精确/前缀匹配
                win_end = min(r_len, r_ptr + 18)
                for k in range(r_ptr, win_end):
                    rn = recs[k]["norm"]
                    if rn == n or (len(n) >= 6 and (rn.startswith(n[:10]) or n.startswith(rn[:10]))):
                        hit_idx = k
                        break
                # 窗口未命中时，放大到 +60 找一次（应对选项分支跳跃）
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

                if rec["bg"] != prev_bg:
                    it["bg"] = rec["bg"]
                    prev_bg = rec["bg"]
                if rec["cg"] != prev_cg:
                    it["cg"] = rec["cg"]
                    prev_cg = rec["cg"]
                if rec["ch"] != prev_ch:
                    it["ch"] = rec["ch"]
                    prev_ch = rec["ch"]

        bf.write_text(json.dumps(book, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    books_mb = sum(p.stat().st_size for p in book_files) / 1024 / 1024
    print(
        f"[enrich] 完成！\n"
        f"  匹配章节 : {matched_chapters} / {total_chapters} ({matched_chapters * 100 / max(1, total_chapters):.1f}%)\n"
        f"  对齐句数 : {enriched_lines} / {total_lines} ({enriched_lines * 100 / max(1, total_lines):.1f}%)\n"
        f"  更新后 books/*.json 总大小 : {books_mb:.2f} MB"
    )


if __name__ == "__main__":
    main()
