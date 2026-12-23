#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将 E:/blog-assets/_cache/kivotos/exceldb/ 中的蔚蓝档案官方全量剧情表
编译为前端可直接消费的轻量结构化目录与分节剧本：
  - E:/blog-assets/blog-kivotos/index.json          (6 大分类全剧情目录)
  - E:/blog-assets/blog-kivotos/tables.json         (背景/角色/BGM 紧凑映射表)
  - E:/blog-assets/blog-kivotos/stories/{id}.json   (单节推剧情状态指令数组)
  - E:/blog-assets/_cache/kivotos/kivotos-manifest.json (精确去重素材清单)

语言策略：官方 global 繁中经 OpenCC tw2sp + 蔚蓝档案官方术语表转为自然简体中文，
同时保留官方日文原文（text_jp），支持剧场内「中/日」「仅中」「仅日」实时切换。
"""

from __future__ import annotations

import json
import re
import struct
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from opencc import OpenCC

CACHE_DIR = Path(r"E:\blog-assets\_cache\kivotos")
EXCEL_DIR = CACHE_DIR / "exceldb"
OUT_ROOT = Path(r"E:\blog-assets\blog-kivotos")
STORIES_DIR = OUT_ROOT / "stories"
MANIFEST_PATH = CACHE_DIR / "kivotos-manifest.json"

_cc = OpenCC("tw2sp")

# 蔚蓝档案简体官方常用译名校正（在 OpenCC 之后执行）
TERM_FIXES: tuple[tuple[str, str], ...] = (
    ("奇普托斯", "基沃托斯"),
    ("夏莱", "夏莱"),
    ("彩奈", "阿罗娜"),
    ("亚罗娜", "阿罗娜"),
    ("普拉娜", "普拉娜"),
    ("阿比多斯", "阿拜多斯"),
    ("盖亨纳", "格黑娜"),
    ("三一综合学园", "圣三一综合学园"),
    ("三一", "圣三一"),
    ("千禧年", "千年"),
    ("百鬼夜行", "百鬼夜行"),
    ("山海经", "山海经"),
    ("赤冬", "红冬"),
    ("女武神", "瓦尔基里"),
    ("阿里乌斯", "阿里乌斯"),
    ("对策委员会", "对策委员会"),
    ("补课部", "补习部"),
    ("美食研究会", "美食研究会"),
    ("便利屋68", "便利屋68"),
    ("兔女郎", "兔女郎"),
    ("伊甸园条约", "伊甸条约"),
    ("老师", "老师"),
)


_TAG_RE = re.compile(
    r"\[(?:ruby=[^\]]*|/ruby|log|/log|i|/i|b|/b|-|wa:\d+|[0-9a-fA-F]{6})\]"
)


def clean_ba_text(raw: str | None) -> str:
    if not raw:
        return ""
    s = str(raw).replace("#n", "\n")
    s = _TAG_RE.sub("", s)
    return s.strip()


def to_zh(raw: str | None) -> str:
    s = clean_ba_text(raw)
    if not s:
        return ""
    s = _cc.convert(s)
    for old, new in TERM_FIXES:
        if old != new and old in s:
            s = s.replace(old, new)
    return s.strip()


_OPT_LINE_RE = re.compile(r"^\[n?s(\d*)\]\s*(.*)$")


def parse_option_lines(raw: str | None, convert_zh: bool) -> list[tuple[int, str]]:
    if not raw:
        return []
    out: list[tuple[int, str]] = []
    for ln in str(raw).splitlines():
        m = _OPT_LINE_RE.match(ln.strip())
        if m:
            target_sg = int(m.group(1)) if m.group(1) else 0
            txt = to_zh(m.group(2)) if convert_zh else clean_ba_text(m.group(2))
            out.append((target_sg, txt))
    return out


def xxh32(data: bytes, seed: int = 0) -> int:
    """纯 Python XXHash32（seed=0），用于匹配蔚蓝档案 LocalizeExcel 哈希 key。"""
    P1, P2, P3, P4, P5 = 2654435761, 2246822519, 3266489917, 668265263, 374761393
    M = 0xFFFFFFFF

    def rotl(x: int, r: int) -> int:
        return ((x << r) | (x >> (32 - r))) & M

    n = len(data)
    idx = 0
    if n >= 16:
        v1 = (seed + P1 + P2) & M
        v2 = (seed + P2) & M
        v3 = seed & M
        v4 = (seed - P1) & M
        limit = n - 16
        while idx <= limit:
            k1, k2, k3, k4 = struct.unpack_from("<4I", data, idx)
            v1 = (rotl((v1 + k1 * P2) & M, 13) * P1) & M
            v2 = (rotl((v2 + k2 * P2) & M, 13) * P1) & M
            v3 = (rotl((v3 + k3 * P2) & M, 13) * P1) & M
            v4 = (rotl((v4 + k4 * P2) & M, 13) * P1) & M
            idx += 16
        h = (rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18)) & M
    else:
        h = (seed + P5) & M

    h = (h + n) & M
    while idx + 4 <= n:
        k = struct.unpack_from("<I", data, idx)[0]
        h = (rotl((h + k * P3) & M, 17) * P4) & M
        idx += 4
    while idx < n:
        h = (rotl((h + data[idx] * P5) & M, 11) * P1) & M
        idx += 1

    h ^= h >> 15
    h = (h * P2) & M
    h ^= h >> 13
    h = (h * P3) & M
    h ^= h >> 16
    return h


def hash_key(s: str) -> int:
    return xxh32(s.encode("utf-8"))


MAIN_VOL_TITLES: dict[int, tuple[str, str]] = {
    0: ("序幕", "プロローグ"),
    1: ("Vol.1 对策委员会篇", "Vol.1 対策委員会編"),
    2: ("Vol.2 发条花的帕凡舞曲篇", "Vol.2 時計じかけの花のパヴァーヌ編"),
    3: ("Vol.3 伊甸条约篇", "Vol.3 エデン条約編"),
    4: ("Vol.4 卡班诺的兔子篇", "Vol.4 カルバノグの兎編"),
    5: ("Vol.5 百花缭乱篇", "Vol.5 百花繚乱編"),
    6: ("Vol.6 主线新篇", "Vol.6 メインストーリー"),
    100: ("Vol.F 最终篇「一切奇迹的起点」", "Vol.F あまねく奇跡の始発点"),
}


def extract_spine_folder(prefab_name: str) -> tuple[str, bool]:
    """
    依据 ba-story-player 规则解析 CharacterSpine 文件夹名与来源仓标志：
    返回 (folder_lower, use_spine42_bucket)
    """
    raw = (prefab_name or "").strip()
    if not raw:
        return ("", False)
    tail = raw.split("/")[-1]
    if tail.startswith("CharacterSpine_"):
        tail = tail[len("CharacterSpine_") :]
    if tail.endswith("ND"):
        tail = tail[:-2]
    folder = f"{tail}_spr".lower()
    use_s42 = bool(re.match(r"^(ch|np)\d+", tail, re.I))
    return (folder, use_s42)


def load_list(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    raw = json.loads(path.read_text(encoding="utf-8"))
    return raw.get("data_list", raw) if isinstance(raw, dict) else raw


def compile_episode_script(
    rows: list[dict[str, Any]],
    chars_by_hash: dict[str, dict[str, Any]],
    bgs_by_hash: dict[str, dict[str, Any]],
    bgms_by_id: dict[str, dict[str, Any]],
    emotions_by_hash: dict[int, str],
    voices_by_id: dict[int, str],
    used_bgs: set[str],
    used_popups: set[str],
    used_chars: set[str],
    used_bgms: set[int],
    used_sfx: set[str],
    used_voices: set[str],
) -> tuple[list[dict[str, Any]], str, str, str]:
    """
    将某个 scenario_group_id 的官方原始脚本行编译为精简推剧情步骤数组。
    返回 (steps, detected_title_zh, detected_title_ja, first_bg_rel)
    """
    steps: list[dict[str, Any]] = []
    # 5 槽位状态：slot(1..5) -> {hash, expr, flags}
    slots: dict[int, dict[str, Any]] = {}
    cur_bg = ""
    cur_pop = ""
    cur_bgm = 0
    prev_emitted_bg: str | None = None
    prev_emitted_pop: str | None = None
    prev_emitted_bgm: int | None = None
    prev_emitted_ch: list[list[Any]] | None = None

    title_zh = ""
    title_ja = ""
    first_bg_rel = ""

    pending_fx = ""
    pending_se = ""
    pending_slot_actions: dict[int, str] = {}
    pending_slot_emotions: dict[int, str] = {}

    def resolve_emotion(raw_em: str) -> str:
        raw_em = raw_em.strip()
        if not raw_em:
            return ""
        h = hash_key(raw_em)
        if h in emotions_by_hash:
            return emotions_by_hash[h]
        # 去掉外层方括号再试
        stripped = raw_em.strip("[]")
        h2 = hash_key(stripped)
        if h2 in emotions_by_hash:
            return emotions_by_hash[h2]
        return stripped or raw_em

    def build_ch_snapshot(speaking_slot: int | None, speaker_hash: str) -> list[list[Any]]:
        out: list[list[Any]] = []
        for s_num in sorted(slots.keys()):
            st = slots[s_num]
            ch_h = st["hash"]
            used_chars.add(ch_h)
            foc = 1 if (speaking_slot == s_num or (speaking_slot is None and speaker_hash and ch_h == speaker_hash)) else 0
            if speaking_slot is None and not speaker_hash:
                foc = 0
            act = pending_slot_actions.get(s_num, "")
            emo = pending_slot_emotions.get(s_num, "")
            entry: list[Any] = [s_num, ch_h, st["expr"], foc, st["flags"]]
            if act or emo:
                entry.append(act)
                if emo:
                    entry.append(emo)
            out.append(entry)
        return out

    for row in rows:
        sg = int(row.get("selection_group") or 0)
        bg_num = int(row.get("bg_name") or 0)
        bgm_id = int(row.get("bgm_id") or 0)
        sound = (row.get("sound") or "").strip()
        popup = (row.get("popup_file_name") or "").strip()
        voice_id = int(row.get("voice_id") or 0)
        script_kr = (row.get("script_kr") or "").strip()
        raw_tw = (row.get("text_tw") or "").strip()
        raw_jp = (row.get("text_jp") or "").strip()

        # 更新背景 / 弹窗 / BGM / 音效
        if bg_num:
            bg_key = str(bg_num)
            if bg_key in bgs_by_hash:
                cur_bg = bg_key
                used_bgs.add(bg_key)
                if not first_bg_rel and bgs_by_hash[bg_key]["t"] == 1:
                    first_bg_rel = bgs_by_hash[bg_key]["f"]
        if bgm_id:
            cur_bgm = bgm_id
            if bgm_id != 999 and str(bgm_id) in bgms_by_id:
                used_bgms.add(bgm_id)
        if sound and sound != "999":
            pending_se = sound
            used_sfx.add(sound)
        if popup:
            cur_pop = f"popup/{popup}.webp"
            used_popups.add(popup)

        # 解析 script_kr 多行指令
        speaking_slot: int | None = None
        speaker_hash = ""
        row_title = False
        row_place = False

        for cmd_line in script_kr.splitlines():
            cl = cmd_line.strip()
            if not cl:
                continue
            parts = [p.strip() for p in cl.split(";")]
            head = parts[0].lower()

            # A. 角色登场 / 换表情 / 对白行（不带 # 号！格式: 1..5;<韩文角色名>;<表情>[;<韩文台词>]）
            if head in ("1", "2", "3", "4", "5") and len(parts) >= 2:
                s_num = int(head)
                raw_char = parts[1]
                ch_h = raw_char if raw_char in chars_by_hash else str(hash_key(raw_char))
                if ch_h in chars_by_hash:
                    expr = parts[2] if len(parts) >= 3 and parts[2] else "01"
                    prev_flags = slots[s_num]["flags"] if s_num in slots and slots[s_num]["hash"] == ch_h else 0
                    slots[s_num] = {"hash": ch_h, "expr": expr, "flags": prev_flags}
                    used_chars.add(ch_h)
                    # 第 4 段非空表示该槽位正在说话
                    if len(parts) >= 4 and parts[3]:
                        speaking_slot = s_num
                        speaker_hash = ch_h
                continue

            # B. 槽位特效 / 退场 / 移动 / 情绪 / 全息 / 剪影（带 # 号！格式: #1..#5;<cmd>[;<arg>]）
            if head in ("#1", "#2", "#3", "#4", "#5") and len(parts) >= 2:
                s_num = int(head[1])
                arg1 = parts[1].lower()
                if arg1 in ("hide", "d", "dl", "dr"):
                    slots.pop(s_num, None)
                elif arg1 == "em" and len(parts) >= 3:
                    pending_slot_emotions[s_num] = resolve_emotion(parts[2])
                elif arg1 in ("jump", "hop", "hophop", "shake", "closeup", "close", "stiff", "greeting", "falldownl", "falldownr"):
                    pending_slot_actions[s_num] = "hop" if arg1 == "hophop" else ("close" if arg1 == "closeup" else arg1)
                elif arg1 in ("h", "hl", "hologram"):
                    if s_num in slots:
                        slots[s_num]["flags"] = 2
                elif arg1 in ("black", "sh", "silhouette"):
                    if s_num in slots:
                        slots[s_num]["flags"] = 1
                elif arg1 in ("a", "al", "ar", "appear", "normal"):
                    if s_num in slots:
                        slots[s_num]["flags"] = 0
                elif arg1 in ("m1", "m2", "m3", "m4", "m5"):
                    dst_slot = int(arg1[1])
                    if s_num in slots and dst_slot != s_num:
                        slots[dst_slot] = slots.pop(s_num)
                elif arg1 == "m" and len(parts) >= 3:
                    try:
                        dst_slot = int(parts[2])
                        if s_num in slots and 1 <= dst_slot <= 5 and dst_slot != s_num:
                            slots[dst_slot] = slots.pop(s_num)
                    except ValueError:
                        pass
            elif head == "#all":
                if len(parts) >= 2 and parts[1].lower() in ("hide", "d"):
                    slots.clear()
            elif head == "#em" and len(parts) >= 3:
                try:
                    s_num = int(parts[1])
                    pending_slot_emotions[s_num] = resolve_emotion(parts[2])
                except ValueError:
                    pass
            elif head == "#title":
                row_title = True
                if not title_zh and len(parts) >= 2 and not raw_tw:
                    title_zh = to_zh(parts[1])
            elif head == "#place":
                row_place = True
            elif head == "#bgshake":
                pending_fx = "shake"
            elif head == "#zmc":
                pending_fx = "zmc_reset" if (len(parts) >= 2 and parts[1].lower() == "instant" and "1" in cl) else "zmc_in"
            elif head in ("#flash", "#whiteout"):
                pending_fx = "flash_white"
            elif head in ("#hidepopup", "#popupclose"):
                cur_pop = ""
            elif head == "#na":
                # #na;角色名;台词 -> 画外音角色名；#na;台词 -> 旁白
                speaking_slot = None
                if len(parts) >= 3 and parts[1]:
                    off_h = str(hash_key(parts[1]))
                    if off_h in chars_by_hash:
                        speaker_hash = off_h
                        used_chars.add(off_h)
                    else:
                        speaker_hash = ""
                else:
                    speaker_hash = ""

        # C. 选项行解析（官方格式：[s] / [ns] / [s1]\n[s2] / [ns1]\n[ns2]）
        opts_zh = parse_option_lines(raw_tw, True)
        opts_ja = parse_option_lines(raw_jp, False)
        if opts_zh or opts_ja:
            n_opts = max(len(opts_zh), len(opts_ja))
            opts_list: list[list[Any]] = []
            for idx_o in range(n_opts):
                tg = opts_zh[idx_o][0] if idx_o < len(opts_zh) else opts_ja[idx_o][0]
                tz = opts_zh[idx_o][1] if idx_o < len(opts_zh) else ""
                tj = opts_ja[idx_o][1] if idx_o < len(opts_ja) else ""
                opts_list.append([tz, tj, tg])
            step_opt: dict[str, Any] = {"t": "o", "opts": opts_list}
            if sg:
                step_opt["sg"] = sg
            steps.append(step_opt)
            continue

        # 章节标题 / 地点卡
        if row_title:
            tz = to_zh(raw_tw) or title_zh
            tj = clean_ba_text(raw_jp) or title_ja
            if tz and not title_zh:
                title_zh = tz
            if tj and not title_ja:
                title_ja = tj
            if tz or tj:
                step = {"t": "title", "z": tz, "j": tj}
                if sg:
                    step["sg"] = sg
                steps.append(step)
            continue

        if row_place and (raw_tw or raw_jp):
            step = {"t": "place", "z": to_zh(raw_tw), "j": clean_ba_text(raw_jp)}
            if sg:
                step["sg"] = sg
            steps.append(step)
            continue

        # 正文对白或旁白行
        zh_txt = to_zh(raw_tw)
        jp_txt = clean_ba_text(raw_jp)
        if not zh_txt and not jp_txt:
            continue

        ch_snap = build_ch_snapshot(speaking_slot, speaker_hash)
        step: dict[str, Any] = {"t": "l"}
        if sg:
            step["sg"] = sg
        if speaker_hash:
            step["spk"] = speaker_hash
        if zh_txt:
            step["z"] = zh_txt
        if jp_txt:
            step["j"] = jp_txt

        # 增量写入 bg / pop / bgm / ch
        if cur_bg != prev_emitted_bg:
            step["bg"] = cur_bg
            prev_emitted_bg = cur_bg
        if cur_pop != prev_emitted_pop:
            step["pop"] = cur_pop
            prev_emitted_pop = cur_pop
        if cur_bgm != prev_emitted_bgm:
            step["bgm"] = cur_bgm
            prev_emitted_bgm = cur_bgm
        if ch_snap != prev_emitted_ch or pending_slot_actions or pending_slot_emotions:
            step["ch"] = ch_snap
            prev_emitted_ch = ch_snap

        if pending_se:
            step["se"] = f"audio/sfx/{pending_se}.wav"
            pending_se = ""
        if voice_id and voice_id in voices_by_id:
            v_rel = voices_by_id[voice_id]
            step["vo"] = v_rel
            used_voices.add(v_rel)
        if pending_fx:
            step["fx"] = pending_fx
            pending_fx = ""

        pending_slot_actions.clear()
        pending_slot_emotions.clear()
        steps.append(step)

    return (steps, title_zh, title_ja, first_bg_rel)


def main() -> None:
    req_files = [
        "ScenarioModeExcel.json",
        "EventContentScenarioExcel.json",
        "EventContentSeasonExcel.json",
        "AcademyFavorScheduleExcel.json",
        "ContentsScenarioExcel.json",
        "LocalizeCharProfileExcel.json",
        "LocalizeEtcExcel.json",
        "LocalizeExcel.json",
        "CharacterExcel.json",
        "BGMExcel.json",
        "ScenarioBGNameExcel.json",
        "ScenarioCharacterNameExcel.json",
        "VoiceExcel.json",
        "ScenarioScriptExcel_0.json",
        "ScenarioScriptExcel_1.json",
        "ScenarioScriptExcel_2.json",
        "ScenarioScriptExcel_3.json",
    ]
    missing = [f for f in req_files if not (EXCEL_DIR / f).exists()]
    if missing:
        print(f"[build-kivotos] 缺少官方表文件: {missing}", file=sys.stderr)
        sys.exit(1)

    print("[build-kivotos] 加载本地化与素材映射表……", flush=True)
    loc_etc = {int(x["key"]): x for x in load_list(EXCEL_DIR / "LocalizeEtcExcel.json")}
    loc_ui = {int(x["key"]): x for x in load_list(EXCEL_DIR / "LocalizeExcel.json")}
    char_profiles = {int(x["character_id"]): x for x in load_list(EXCEL_DIR / "LocalizeCharProfileExcel.json")}

    def lookup_loc(key_str: str) -> tuple[str, str]:
        h = hash_key(key_str)
        if h in loc_etc:
            e = loc_etc[h]
            return (to_zh(e.get("name_tw") or e.get("name_en")), (e.get("name_jp") or "").strip())
        if h in loc_ui:
            e = loc_ui[h]
            return (to_zh(e.get("tw") or e.get("en")), (e.get("jp") or "").strip())
        return ("", "")

    # 1. BGM 映射表
    bgms_by_id: dict[str, dict[str, Any]] = {}
    bgm_source_map: dict[int, str] = {}
    for b in load_list(EXCEL_DIR / "BGMExcel.json"):
        bid = int(b["id"])
        paths = b.get("path") or []
        vols = b.get("volume") or [0.8]
        if not paths or not paths[0] or "Mute" in paths[0]:
            continue
        raw_p = paths[0].strip()
        stem = Path(raw_p).name
        rel_p = f"audio/bgm/{stem}.mp3"
        bgms_by_id[str(bid)] = {"p": rel_p, "v": round(float(vols[0] if vols else 0.8), 2)}
        bgm_source_map[bid] = raw_p

    # 2. BG 映射表
    bgs_by_hash: dict[str, dict[str, Any]] = {}
    bg_source_map: dict[str, tuple[str, int]] = {}  # hash -> (raw_file_name, bg_type)
    for bg in load_list(EXCEL_DIR / "ScenarioBGNameExcel.json"):
        h = str(bg["name"])
        fn = (bg.get("bg_file_name") or "").strip()
        bt = int(bg.get("bg_type") or 1)
        if not fn:
            continue
        if bt == 3:
            # Spine 动态背景（ba-all-data-spine42 中命名规则：SpineBG_LobbyHoshino -> hoshino_home）
            tail = fn.split("/")[-1]
            if tail.lower().startswith("spinebg_lobby"):
                folder = f"{tail[len('SpineBG_Lobby'):].lower()}_home"
            else:
                folder = tail.lower()
            bgs_by_hash[h] = {"f": f"spine/{folder}", "t": 3, "anim": bg.get("animation_name") or "Idle_01"}
            bg_source_map[h] = (folder, 3)
        else:
            stem = Path(fn).stem
            bgs_by_hash[h] = {"f": f"bg/{stem}.webp", "t": 1}
            bg_source_map[h] = (fn, 1)

    # 3. 角色映射表（含 Spine 文件夹与头像）
    chars_by_hash: dict[str, dict[str, Any]] = {}
    spine_source_map: dict[str, bool] = {}  # spine_folder -> use_spine42
    avatar_source_map: dict[str, str] = {}  # avatar_rel -> raw_path
    for ch in load_list(EXCEL_DIR / "ScenarioCharacterNameExcel.json"):
        h = str(ch["character_name"])
        zh = to_zh(ch.get("name_tw") or ch.get("name_en") or ch.get("name_jp"))
        ja = (ch.get("name_jp") or "").strip()
        club_zh = to_zh(ch.get("nickname_tw") or "")
        club_ja = (ch.get("nickname_jp") or "").strip()
        sp_folder, use_s42 = extract_spine_folder(ch.get("spine_prefab_name") or "")
        sp_port = (ch.get("small_portrait") or "").strip()
        av_rel = ""
        if sp_port:
            av_rel = f"avatar/{Path(sp_port).stem}.webp"
            avatar_source_map[av_rel] = sp_port
        entry: dict[str, Any] = {"zh": zh, "ja": ja}
        if club_zh:
            entry["clubZh"] = club_zh
        if club_ja:
            entry["clubJa"] = club_ja
        if sp_folder:
            entry["sp"] = sp_folder
            spine_source_map[sp_folder] = use_s42
        if av_rel:
            entry["av"] = av_rel
        chars_by_hash[h] = entry

    # 4. 情绪气泡哈希表 + 日配语音映射表
    emotions_by_hash: dict[int, str] = {}
    for em in load_list(EXCEL_DIR / "ScenarioCharacterEmotionExcel.json"):
        em_h = int(em.get("name") or 0)
        em_n = (em.get("emoticon_name") or "").strip()
        if em_h and em_n:
            emotions_by_hash[em_h] = em_n

    voices_by_id: dict[int, str] = {}
    voice_source_map: dict[str, str] = {}  # rel_mp3 -> yuuka raw path
    for v in load_list(EXCEL_DIR / "VoiceExcel.json"):
        vid = int(v.get("id") or 0)
        if not vid:
            continue
        nations = v.get("nation") or []
        paths = v.get("path") or []
        jp_path = ""
        for idx_n, nat in enumerate(nations):
            if nat == 2 and idx_n < len(paths):  # 2 = JP（仅保留真实日配，不回退韩配）
                jp_path = paths[idx_n]
                break
        if jp_path and "VOC_JP" in jp_path:
            # Audio/VOC_JP/JP_Arona/Arona_Default_TTS -> audio/voice/JP_Arona/Arona_Default_TTS.mp3
            parts = jp_path.replace("\\", "/").split("/")
            sub = "/".join(parts[-2:]) if len(parts) >= 2 else parts[-1]
            rel = f"audio/voice/{sub}.mp3"
            voices_by_id[vid] = rel
            voice_source_map[rel] = jp_path

    # 5. 加载全部 4 张 ScenarioScriptExcel 按 group_id 分桶
    print("[build-kivotos] 正在读取全游 4 张剧本大表（~311 MB）并按 group_id 分桶……", flush=True)
    scripts_by_gid: dict[int, list[dict[str, Any]]] = defaultdict(list)
    total_raw_rows = 0
    for i in range(4):
        rows = load_list(EXCEL_DIR / f"ScenarioScriptExcel_{i}.json")
        total_raw_rows += len(rows)
        for r in rows:
            gid = int(r.get("group_id") or 0)
            if gid:
                scripts_by_gid[gid].append(r)
        print(f"  已载入 ScenarioScriptExcel_{i}.json ({len(rows)} 行)", flush=True)
    print(f"  全游总剧本行数: {total_raw_rows:,}，独立剧情节 (group_id): {len(scripts_by_gid):,}", flush=True)

    # 6. 编译全部独立 group_id 并输出 stories/{gid}.json
    STORIES_DIR.mkdir(parents=True, exist_ok=True)
    used_bgs: set[str] = set()
    used_popups: set[str] = set()
    used_chars: set[str] = set()
    used_bgms: set[int] = set()
    used_sfx: set[str] = set()
    used_voices: set[str] = set()

    ep_compiled_meta: dict[int, tuple[int, str, str, str]] = {}  # gid -> (lines, titleZh, titleJa, cover)
    for gid, rows in scripts_by_gid.items():
        steps, t_zh, t_ja, cov = compile_episode_script(
            rows,
            chars_by_hash,
            bgs_by_hash,
            bgms_by_id,
            emotions_by_hash,
            voices_by_id,
            used_bgs,
            used_popups,
            used_chars,
            used_bgms,
            used_sfx,
            used_voices,
        )
        if not steps:
            continue
        (STORIES_DIR / f"{gid}.json").write_text(
            json.dumps({"id": gid, "steps": steps}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        ep_compiled_meta[gid] = (len(steps), t_zh, t_ja, cov)

    print(f"[build-kivotos] 已输出 {len(ep_compiled_meta):,} 节可执行剧情 JSON。", flush=True)

    # 7. 按 6 大分类组装完整目录 index.json
    groups_out: list[dict[str, Any]] = []
    assigned_gids: set[int] = set()

    def make_ep(gid: int, code: str, fallback_zh: str = "", fallback_ja: str = "") -> dict[str, Any] | None:
        if gid not in ep_compiled_meta:
            return None
        lines, t_zh, t_ja, cov = ep_compiled_meta[gid]
        assigned_gids.add(gid)
        ep: dict[str, Any] = {
            "id": gid,
            "code": code,
            "titleZh": t_zh or fallback_zh or f"剧情 {code}",
            "titleJa": t_ja or fallback_ja or "",
            "lines": lines,
        }
        if cov:
            ep["cover"] = cov
        return ep

    # 7A. ScenarioModeExcel -> 主线(main: 6, 1, 5) / 社团支线(group: 2) / 迷你(mini: 4)
    modes = load_list(EXCEL_DIR / "ScenarioModeExcel.json")
    buckets: dict[tuple[str, int, int], list[dict[str, Any]]] = defaultdict(list)
    for m in modes:
        mt = int(m.get("mode_type") or 0)
        vol = int(m.get("volume_id") or 0)
        chp = int(m.get("chapter_id") or 1)
        if mt == 6:
            buckets[("main", 0, 0)].append(m)
        elif mt == 1:
            buckets[("main", vol, chp)].append(m)
        elif mt == 5:
            buckets[("main", 200, chp)].append(m)
        elif mt == 2:
            buckets[("group", vol, 1)].append(m)
        elif mt == 4:
            buckets[("mini", vol, 1)].append(m)

    for (cat, vol, chp) in sorted(buckets.keys()):
        mlist = sorted(buckets[(cat, vol, chp)], key=lambda x: (int(x.get("episode_id") or 0), int(x.get("mode_id") or 0)))
        eps: list[dict[str, Any]] = []
        for m in mlist:
            ep_num = int(m.get("episode_id") or 0)
            gids = list(m.get("front_scenario_group_id") or []) + list(m.get("back_scenario_group_id") or [])
            for sub_i, gid in enumerate(gids):
                suffix = f"-{sub_i+1}" if len(gids) > 1 else ""
                code = f"EP.{ep_num:02d}{suffix}"
                ep = make_ep(int(gid), code)
                if ep:
                    eps.append(ep)
        if not eps:
            continue
        if cat == "main":
            if vol == 0 and chp == 0:
                v_zh, v_ja = "序章", "プロローグ"
                t_zh, t_ja = "序章 · 联邦学生会与夏莱", "プロローグ"
            elif vol == 200:
                v_zh, v_ja = "Vol.EX", "Vol.EX"
                t_zh, t_ja = f"迪卡格拉玛顿篇 第{chp}章", f"デカグラマトン編 第{chp}章"
            else:
                v_zh, v_ja = MAIN_VOL_TITLES.get(vol, (f"Vol.{vol}", f"Vol.{vol}"))
                t_zh, t_ja = f"{v_zh} · 第{chp}章", f"{v_ja} 第{chp}章"
            groups_out.append({
                "id": f"main-{vol}-{chp}",
                "cat": "main",
                "catLabel": "主线",
                "volume": v_zh,
                "titleZh": t_zh,
                "titleJa": t_ja,
                "cover": eps[0].get("cover", ""),
                "episodes": eps,
            })
        elif cat == "group":
            first_t = eps[0]["titleZh"]
            groups_out.append({
                "id": f"group-{vol}",
                "cat": "group",
                "catLabel": "社团支线",
                "volume": f"社团 #{vol:02d}",
                "titleZh": f"社团支线 {vol:02d} · {first_t}",
                "titleJa": eps[0].get("titleJa", ""),
                "cover": eps[0].get("cover", ""),
                "episodes": eps,
            })
        elif cat == "mini":
            first_t = eps[0]["titleZh"]
            groups_out.append({
                "id": f"mini-{vol}",
                "cat": "mini",
                "catLabel": "迷你",
                "volume": f"迷你 #{vol:02d}",
                "titleZh": f"迷你剧情 {vol:02d} · {first_t}",
                "titleJa": eps[0].get("titleJa", ""),
                "cover": eps[0].get("cover", ""),
                "episodes": eps,
            })

    # 7B. EventContentScenarioExcel + EventContentSeasonExcel -> 活动剧情 (event)
    seasons = load_list(EXCEL_DIR / "EventContentSeasonExcel.json")
    ev_name_key: dict[int, str] = {}
    for s in seasons:
        eid = int(s.get("event_content_id") or 0)
        if eid and s.get("name"):
            ev_name_key.setdefault(eid, s["name"])

    ev_scens = load_list(EXCEL_DIR / "EventContentScenarioExcel.json")
    ev_buckets: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for es in ev_scens:
        ev_buckets[int(es.get("event_content_id") or 0)].append(es)

    for eid in sorted(ev_buckets.keys()):
        elist = sorted(ev_buckets[eid], key=lambda x: (int(x.get("order") or 0), int(x.get("id") or 0)))
        eps = []
        seen_g: set[int] = set()
        for es in elist:
            ord_n = int(es.get("order") or 0)
            for gid in es.get("scenario_group_id") or []:
                ig = int(gid)
                if ig in seen_g:
                    continue
                seen_g.add(ig)
                ep = make_ep(ig, f"#{ord_n:02d}")
                if ep:
                    eps.append(ep)
        if not eps:
            continue
        loc_zh, loc_ja = lookup_loc(ev_name_key.get(eid, f"Event_Name_{eid}"))
        groups_out.append({
            "id": f"event-{eid}",
            "cat": "event",
            "catLabel": "活动",
            "volume": f"活动 {eid}",
            "titleZh": loc_zh or f"活动剧情 {eid} · {eps[0]['titleZh']}",
            "titleJa": loc_ja or eps[0].get("titleJa", ""),
            "cover": eps[0].get("cover", ""),
            "episodes": eps,
        })

    # 7C. AcademyFavorScheduleExcel -> 学生羁绊 (favor)
    favors = load_list(EXCEL_DIR / "AcademyFavorScheduleExcel.json")
    fav_buckets: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for fv in favors:
        cid = int(fv.get("character_id") or 0)
        if cid:
            fav_buckets[cid].append(fv)

    for cid in sorted(fav_buckets.keys()):
        flist = sorted(fav_buckets[cid], key=lambda x: (int(x.get("order_in_group") or 0), int(x.get("favor_rank") or 0)))
        prof = char_profiles.get(cid, {})
        c_zh = to_zh(prof.get("full_name_tw") or prof.get("personal_name_tw") or prof.get("full_name_en")) or f"学生 {cid}"
        c_ja = (prof.get("full_name_jp") or prof.get("personal_name_jp") or "").strip()
        club_zh = to_zh(prof.get("club_name_for_gacha_tw") or "")
        eps = []
        for fv in flist:
            gid = int(fv.get("scenario_sript_group_id") or fv.get("scenario_script_group_id") or 0)
            rk = int(fv.get("favor_rank") or 0)
            ep = make_ep(gid, f"羁绊{rk}", f"{c_zh} 羁绊剧情 {rk}", c_ja)
            if ep:
                eps.append(ep)
        if not eps:
            continue
        groups_out.append({
            "id": f"favor-{cid}",
            "cat": "favor",
            "catLabel": "学生羁绊",
            "volume": club_zh or "羁绊剧情",
            "titleZh": c_zh,
            "titleJa": c_ja,
            "cover": eps[0].get("cover", ""),
            "episodes": eps,
        })

    # 7D. 其余未归类但有真实内容的特别/其他剧情 -> other
    leftover_gids = sorted(gid for gid in ep_compiled_meta.keys() if gid not in assigned_gids)
    if leftover_gids:
        # 按万位分桶（避免单个列表过长）
        other_buckets: dict[int, list[int]] = defaultdict(list)
        for gid in leftover_gids:
            other_buckets[gid // 10000].append(gid)
        for bk_id in sorted(other_buckets.keys()):
            eps = []
            for idx_g, gid in enumerate(other_buckets[bk_id], 1):
                ep = make_ep(gid, f"#{idx_g:02d}")
                if ep:
                    eps.append(ep)
            if eps:
                groups_out.append({
                    "id": f"other-{bk_id}",
                    "cat": "other",
                    "catLabel": "其他",
                    "volume": f"特别档案 {bk_id}",
                    "titleZh": f"特别剧情组 {bk_id} · {eps[0]['titleZh']}",
                    "titleJa": eps[0].get("titleJa", ""),
                    "cover": eps[0].get("cover", ""),
                    "episodes": eps,
                })

    counts = {c: 0 for c in ("main", "event", "group", "mini", "favor", "other")}
    total_eps = 0
    for g in groups_out:
        counts[g["cat"]] = counts.get(g["cat"], 0) + len(g["episodes"])
        total_eps += len(g["episodes"])

    from datetime import datetime, timezone
    index_payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "totalGroups": len(groups_out),
        "totalEpisodes": total_eps,
        "counts": counts,
        "groups": groups_out,
    }
    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 8. 输出精简 tables.json（仅保留实际用到的 BG/角色/BGM，控制体积）
    tables_payload = {
        "bgs": {k: bgs_by_hash[k] for k in sorted(used_bgs) if k in bgs_by_hash},
        "chars": {k: chars_by_hash[k] for k in sorted(used_chars) if k in chars_by_hash},
        "bgms": {str(k): bgms_by_id[str(k)] for k in sorted(used_bgms) if str(k) in bgms_by_id},
    }
    (OUT_ROOT / "tables.json").write_text(
        json.dumps(tables_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # 9. 生成精准去重素材下载清单 kivotos-manifest.json
    bg_items = []
    l2d_spines = {}
    for bh in sorted(used_bgs):
        if bh not in bg_source_map:
            continue
        raw_fn, bt = bg_source_map[bh]
        if bt == 3:
            l2d_spines[raw_fn] = True
        else:
            bg_items.append({"rel": bgs_by_hash[bh]["f"], "raw": raw_fn})

    char_spines: dict[str, bool] = {}
    used_avatars: dict[str, str] = {}
    for ch_h in sorted(used_chars):
        meta = chars_by_hash.get(ch_h)
        if not meta:
            continue
        sp = meta.get("sp")
        if sp:
            char_spines[sp] = spine_source_map.get(sp, False)
        av = meta.get("av")
        if av and av in avatar_source_map:
            used_avatars[av] = avatar_source_map[av]

    # 合并动态背景 Spine（不覆盖角色 Spine）
    for sp, s42 in l2d_spines.items():
        char_spines.setdefault(sp, s42)

    bgm_items = [
        {"rel": bgms_by_id[str(bid)]["p"], "raw": bgm_source_map[bid]}
        for bid in sorted(used_bgms)
        if bid in bgm_source_map
    ]
    sfx_items = [{"rel": f"audio/sfx/{s}.wav", "raw": s} for s in sorted(used_sfx)]
    voice_items = [
        {"rel": rel, "raw": voice_source_map[rel]}
        for rel in sorted(used_voices)
        if rel in voice_source_map
    ]
    popup_items = [{"rel": f"popup/{p}.webp", "raw": p} for p in sorted(used_popups)]
    avatar_items = [{"rel": rel, "raw": raw} for rel, raw in sorted(used_avatars.items())]

    manifest = {
        "bgs": bg_items,
        "popups": popup_items,
        "avatars": avatar_items,
        "spines": [{"folder": k, "spine42": v} for k, v in sorted(char_spines.items())],
        "bgms": bgm_items,
        "sfx": sfx_items,
        "voices": voice_items,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    stories_mb = sum(f.stat().st_size for f in STORIES_DIR.glob("*.json")) / (1024**2)
    print(
        "\n[build-kivotos] 全游编译完成！\n"
        f"  篇章总数   : {len(groups_out)} 篇章 · {total_eps} 节\n"
        f"  分类明细   : {counts}\n"
        f"  剧本 JSON  : {stories_mb:.1f} MB (位于 {OUT_ROOT})\n"
        f"  去重素材   : bg={len(bg_items)}, popup={len(popup_items)}, avatar={len(avatar_items)}, "
        f"spine={len(char_spines)}, bgm={len(bgm_items)}, sfx={len(sfx_items)}, voice={len(voice_items)}\n"
        f"  清单已输出 : {MANIFEST_PATH}",
        flush=True,
    )


if __name__ == "__main__":
    main()
