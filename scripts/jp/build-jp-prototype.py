# -*- coding: utf-8 -*-
"""
Phase 0 offline prototype builder for the Japanese Learning System.

Processes:
  - Arknights (Terra): m00 (Main Chapter 0, 14 chapters)
  - Blue Archive (Kivotos): main-0-0 (Prologue, 9 episodes incl. official vo)
                            + main-1-1 (Vol.1 Abydos Ch.1, 38 episodes)

Outputs sharded static JSON assets to E:/blog-assets/blog-jp/:
  - manifest.json
  - meta/proper-nouns.json
  - ann/terra/m00/<chapId>.json
  - ann/kivotos/<epId>.json
  - dict/shards/<00..ff>.json
  - books/kana.json
  - books/grammar.json
  - books/preview-index.json
"""

from __future__ import annotations

import json
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from sudachipy import dictionary, tokenizer

try:
    from opencc import OpenCC

    _OPENCC_T2S = OpenCC("t2s")
except Exception:
    _OPENCC_T2S = None

sys.path.insert(0, str(Path(__file__).resolve().parent))
from core_dict import COLLOQUIAL_MAP, CORE_DICT, GRAMMAR_PATTERNS, KANA_BOOK, LORE_PROPER_NOUNS

ROOT = Path(__file__).resolve().parents[2]
TERRA_ROOT = ROOT / "tmp" / "blog-terra"
KIVOTOS_ROOT = Path("E:/blog-assets/blog-kivotos")
OUT_ROOT = Path("E:/blog-assets/blog-jp")

KANJI_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf々]")
PURE_KANJI_RE = re.compile(r"^[\u4e00-\u9fff\u3400-\u4dbf々]{2,}$")
KATAKANA_RE = re.compile(r"^[\u30a1-\u30faー・]+$")
TAG_RE = re.compile(r"\[[0-9a-fA-F]{6}\](.*?)\[-\]|\[/?[bicu]\]", re.I)

# Japanese Shinjitai -> Simplified Chinese common character fixes
SHINJITAI_TO_SC = str.maketrans(
    {
        "駅": "驿",
        "絵": "绘",
        "応": "应",
        "価": "价",
        "画": "画",
        "会": "会",
        "海": "海",
        "学": "学",
        "楽": "乐",
        "関": "关",
        "観": "观",
        "気": "气",
        "帰": "归",
        "拠": "据",
        "挙": "举",
        "駆": "驱",
        "経": "经",
        "継": "继",
        "撃": "击",
        "欠": "缺",
        "決": "决",
        "研": "研",
        "県": "县",
        "検": "检",
        "権": "权",
        "険": "险",
        "験": "验",
        "広": "广",
        "構": "构",
        "鉱": "矿",
        "国": "国",
        "黒": "黑",
        "済": "济",
        "際": "际",
        "雑": "杂",
        "参": "参",
        "残": "残",
        "糸": "丝",
        "歯": "齿",
        "児": "儿",
        "辞": "辞",
        "湿": "湿",
        "実": "实",
        "写": "写",
        "社": "社",
        "収": "收",
        "従": "从",
        "渋": "涩",
        "獣": "兽",
        "縦": "纵",
        "粛": "肃",
        "処": "处",
        "書": "书",
        "乗": "乘",
        "剰": "剩",
        "浄": "净",
        "譲": "让",
        "醸": "酿",
        "触": "触",
        "寝": "寝",
        "慎": "慎",
        "尽": "尽",
        "図": "图",
        "粋": "粹",
        "酔": "醉",
        "随": "随",
        "枢": "枢",
        "数": "数",
        "瀬": "濑",
        "声": "声",
        "斉": "齐",
        "静": "静",
        "摂": "摄",
        "節": "节",
        "専": "专",
        "戦": "战",
        "浅": "浅",
        "践": "践",
        "銭": "钱",
        "禅": "禅",
        "双": "双",
        "壮": "壮",
        "捜": "搜",
        "挿": "插",
        "争": "争",
        "総": "总",
        "聡": "聪",
        "臓": "脏",
        "蔵": "藏",
        "続": "续",
        "対": "对",
        "帯": "带",
        "滞": "滞",
        "台": "台",
        "滝": "瀑",
        "択": "择",
        "沢": "泽",
        "単": "单",
        "担": "担",
        "胆": "胆",
        "団": "团",
        "弾": "弹",
        "断": "断",
        "痴": "痴",
        "遅": "迟",
        "昼": "昼",
        "虫": "虫",
        "鋳": "铸",
        "庁": "厅",
        "聴": "听",
        "鎮": "镇",
        "墜": "坠",
        "逓": "递",
        "鉄": "铁",
        "転": "转",
        "点": "点",
        "伝": "传",
        "党": "党",
        "闘": "斗",
        "働": "动",
        "徳": "德",
        "独": "独",
        "読": "读",
        "届": "届",
        "難": "难",
        "弐": "贰",
        "脳": "脑",
        "悩": "恼",
        "覇": "霸",
        "拝": "拜",
        "廃": "废",
        "売": "卖",
        "発": "发",
        "抜": "拔",
        "髪": "发",
        "蛮": "蛮",
        "秘": "秘",
        "浜": "滨",
        "敏": "敏",
        "払": "拂",
        "仏": "佛",
        "変": "变",
        "辺": "边",
        "弁": "辩",
        "舗": "铺",
        "歩": "步",
        "穂": "穗",
        "宝": "宝",
        "豊": "丰",
        "没": "没",
        "翻": "翻",
        "毎": "每",
        "満": "满",
        "黙": "默",
        "薬": "药",
        "訳": "译",
        "予": "预",
        "余": "余",
        "与": "与",
        "誉": "誉",
        "揺": "摇",
        "様": "样",
        "謡": "谣",
        "来": "来",
        "頼": "赖",
        "乱": "乱",
        "覧": "览",
        "略": "略",
        "竜": "龙",
        "両": "两",
        "猟": "猎",
        "緑": "绿",
        "隣": "邻",
        "涙": "泪",
        "塁": "垒",
        "類": "类",
        "励": "励",
        "礼": "礼",
        "隷": "隶",
        "霊": "灵",
        "齢": "龄",
        "暦": "历",
        "歴": "历",
        "恋": "恋",
        "練": "练",
        "錬": "炼",
        "炉": "炉",
        "労": "劳",
        "楼": "楼",
        "録": "录",
        "湾": "湾",
    }
)


def kata_to_hira(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out.append(chr(code - 0x60))
        else:
            out.append(ch)
    return "".join(out)


def clean_ba_text(raw: str | None) -> str:
    if not raw:
        return ""
    s = raw.replace("[USERNAME]", "先生").replace("{USERNAME}", "先生").replace("{@nickname}", "先生")
    s = TAG_RE.sub(lambda m: m.group(1) or "", s)
    return s.strip()


def map_pos(pos_tuple: tuple[str, ...]) -> str:
    p0 = pos_tuple[0] if pos_tuple else ""
    p1 = pos_tuple[1] if len(pos_tuple) > 1 else ""
    if p0 == "名詞":
        if p1 == "固有名詞":
            return "prop"
        return "n"
    if p0 == "代名詞":
        return "pron"
    if p0 == "動詞":
        return "v"
    if p0 == "形容詞":
        return "adj"
    if p0 == "形状詞":
        return "na"
    if p0 == "副詞":
        return "adv"
    if p0 == "助詞":
        return "prt"
    if p0 == "助動詞":
        return "aux"
    if p0 == "接続詞":
        return "conj"
    if p0 == "感動詞":
        return "int"
    if p0 == "連体詞":
        return "adn"
    if p0 == "接頭辞":
        return "pref"
    if p0 == "接尾辞":
        return "suf"
    if p0 in ("補助記号", "記号", "空白"):
        return "sym"
    return "oth"


def simplify_conj_type(raw_ctype: str) -> str:
    if not raw_ctype or raw_ctype == "*":
        return ""
    if raw_ctype.startswith("五段-"):
        return f"v5-{raw_ctype.split('-', 1)[1]}"
    if raw_ctype.startswith("上一段") or raw_ctype.startswith("下一段"):
        return "v1"
    if raw_ctype.startswith("サ行変格"):
        return "vs"
    if raw_ctype.startswith("カ行変格"):
        return "vk"
    if raw_ctype.startswith("形容詞"):
        return "adj-i"
    if raw_ctype.startswith("助動詞"):
        return "aux"
    return raw_ctype


def simplify_conj_form(raw_cform: str, pos_code: str, surface: str) -> str:
    if pos_code == "prt":
        return PARTICLE_ROLE.get(surface, "助词")
    if not raw_cform or raw_cform == "*":
        return ""
    if "連用形-促音便" in raw_cform or "連用形-撥音便" in raw_cform or "連用形-イ音便" in raw_cform:
        return "连用音便(て/た形)"
    if raw_cform.startswith("連用形"):
        return "连用形(ます形)"
    if raw_cform.startswith("未然形"):
        return "未然形(否定/被动)"
    if raw_cform.startswith("終止形"):
        return "终止形(原形)"
    if raw_cform.startswith("連体形"):
        return "连体形(修饰名词)"
    if raw_cform.startswith("仮定形"):
        return "假定形(ば形)"
    if raw_cform.startswith("命令形"):
        return "命令形"
    if raw_cform.startswith("意志推量形"):
        return "意志推量形"
    return raw_cform.split("-", 1)[0]


PARTICLE_ROLE = {
    "は": "主题提示",
    "が": "主语/逆接",
    "を": "直接宾语",
    "に": "时间/地点/对象",
    "で": "场所/手段/原因",
    "へ": "移动方向",
    "と": "并列/引用/条件",
    "の": "所有/修饰/名词化",
    "も": "类同/强调(也)",
    "から": "起点/原因",
    "まで": "终点/程度",
    "より": "比较基准",
    "か": "疑问/选择",
    "ね": "确认/感叹",
    "よ": "告知/强调",
    "わ": "柔和语气",
    "ぞ": "强断言语气",
    "ぜ": "豪爽语气",
    "さ": "轻描淡写",
    "な": "感叹/禁止",
    "て": "动作接续",
    "ば": "假定条件",
    "けど": "逆接转折",
    "のに": "意外逆接",
    "ので": "客观原因",
    "し": "并列理由",
    "って": "口语引用",
    "だけ": "限定(只)",
    "しか": "限定(+否定)",
    "ばかり": "尽是/刚刚",
    "など": "举例(等)",
    "なんて": "惊讶/轻视",
    "さえ": "极端举例(连…都)",
    "ながら": "同时进行",
    "たり": "动作列举",
    "や": "不完全列举",
    "とか": "口语举例",
}

CONTENT_POS = {"n", "prop", "pron", "v", "adj", "na", "adv", "conj", "int", "adn", "pref"}
AUX_VERB_LEMMAS = {"いる", "ある", "しまう", "おく", "くる", "いく", "みる", "くれる", "くださる", "あげる", "もらう", "いただく"}


def compute_bunsetsu(tokens: list[list[Any]]) -> list[int]:
    """Compute 100%-coverage bunsetsu start indices."""
    starts: list[int] = []
    prev_was_content = False
    prev_surface = ""
    for i, tok in enumerate(tokens):
        surf = tok[0]
        lemma = tok[2] or surf
        pos = tok[3]
        if pos == "sym":
            prev_was_content = False
            prev_surface = surf
            continue
        if not starts:
            starts.append(i)
            prev_was_content = pos in CONTENT_POS
            prev_surface = surf
            continue
        # Auxiliary verb right after て/で stays in same bunsetsu
        if pos == "v" and lemma in AUX_VERB_LEMMAS and prev_surface in ("て", "で"):
            prev_was_content = False
            prev_surface = surf
            continue
        # Suru right after noun stays attached if noun+する compound
        if pos == "v" and lemma == "する" and prev_was_content:
            prev_was_content = False
            prev_surface = surf
            continue
        if pos in CONTENT_POS and not (pos == "n" and prev_surface in ("お", "ご")):
            if prev_surface not in ("お", "ご"):
                starts.append(i)
            prev_was_content = True
        else:
            prev_was_content = False
        prev_surface = surf
    return starts or ([0] if tokens else [])


def detect_sentence_style(ja: str, tokens: list[list[Any]]) -> str:
    polite = any((t[2] or t[0]) in ("です", "ます", "くださる", "いらっしゃる", "ござる") for t in tokens)
    reg = "敬体" if polite else "简体"
    if "？" in ja or "?" in ja or any(t[0] == "か" and t[3] == "prt" for t in tokens[-3:]):
        mood = "疑问"
    elif any(t[0] in ("ください", "下さい", "くれ") for t in tokens[-4:]):
        mood = "请求"
    elif "！" in ja or "!" in ja:
        mood = "感叹"
    elif any((t[2] or t[0]) in ("ない", "ぬ") for t in tokens[-4:]):
        mood = "否定"
    elif len(ja) >= 28 and not polite:
        mood = "书面/叙述"
    else:
        mood = "陈述"
    return f"{reg}·{mood}"


def build_proper_nouns(terra_m00: dict[str, Any], kivotos_tables: dict[str, Any]) -> dict[str, str]:
    proper = dict(LORE_PROPER_NOUNS)
    # Extract speaker pairs from Terra m00
    for ch in terra_m00.get("chapters", []):
        for it in ch.get("items", []):
            if it.get("t") == "l":
                nj = (it.get("nj") or "").strip()
                nz = (it.get("nz") or "").strip()
                if nj and nz and len(nj) >= 2 and nj not in CORE_DICT:
                    proper.setdefault(nj, nz)
    # Extract all students & clubs from Kivotos tables.json
    for ch_meta in kivotos_tables.get("chars", {}).values():
        ja = (ch_meta.get("ja") or "").strip()
        zh = (ch_meta.get("zh") or "").strip()
        if ja and zh and len(ja) >= 2 and ja not in CORE_DICT:
            proper.setdefault(ja, zh)
            # Also split space-separated full names (e.g. 砂狼 シロコ)
            for part in re.split(r"[\s・　]+", ja):
                if len(part) >= 2 and part not in CORE_DICT:
                    proper.setdefault(part, zh)
        club_ja = (ch_meta.get("clubJa") or "").strip()
        club_zh = (ch_meta.get("clubZh") or "").strip()
        if club_ja and club_zh and len(club_ja) >= 2 and club_ja not in CORE_DICT:
            proper.setdefault(club_ja, club_zh)
    return proper


def auto_kanji_gloss(word: str) -> str:
    if not PURE_KANJI_RE.match(word):
        return ""
    s = word.translate(SHINJITAI_TO_SC)
    if _OPENCC_T2S is not None:
        s = _OPENCC_T2S.convert(s)
    return s


def main() -> None:
    t0 = time.time()
    print("[jp-proto] Initializing SudachiPy (core)...")
    tok = dictionary.Dictionary(dict="core").tokenizer()
    mode = tokenizer.Tokenizer.SplitMode.C

    terra_m00 = json.loads((TERRA_ROOT / "books" / "m00.json").read_text(encoding="utf8"))
    kivotos_idx = json.loads((KIVOTOS_ROOT / "index.json").read_text(encoding="utf8"))
    kivotos_tables = json.loads((KIVOTOS_ROOT / "tables.json").read_text(encoding="utf8"))

    proper_nouns = build_proper_nouns(terra_m00, kivotos_tables)
    print(f"[jp-proto] Proper noun whitelist size: {len(proper_nouns)}")

    compiled_grammar = [
        (g, re.compile(g["regex"])) for g in GRAMMAR_PATTERNS
    ]
    grammar_examples: dict[str, list[list[str]]] = defaultdict(list)

    # Dictionary registry: lemma -> dictId
    lemma_to_id: dict[str, int] = {}
    dict_entries: dict[int, dict[str, Any]] = {}

    def ensure_dict_entry(
        lemma: str,
        surface: str,
        reading_hira: str,
        pos_code: str,
        conj_type: str,
        is_proper: bool,
    ) -> int:
        if pos_code == "sym" or not lemma.strip():
            return 0
        key = lemma
        if key in lemma_to_id:
            return lemma_to_id[key]

        did = len(lemma_to_id) + 1
        lemma_to_id[key] = did

        zh = ""
        pitch = -1
        jlpt = 0
        prop_flag = 1 if is_proper else 0

        if is_proper:
            zh = proper_nouns.get(surface) or proper_nouns.get(lemma) or f"专有名词（{lemma}）"
        elif lemma in CORE_DICT:
            zh, pitch, jlpt = CORE_DICT[lemma]
        elif surface in CORE_DICT:
            zh, pitch, jlpt = CORE_DICT[surface]
        elif lemma in COLLOQUIAL_MAP:
            zh = f"口语形：{COLLOQUIAL_MAP[lemma]}"
            jlpt = 4
        else:
            auto_zh = auto_kanji_gloss(lemma)
            if auto_zh:
                zh = f"{auto_zh}（汉字词）"
            elif KATAKANA_RE.match(lemma):
                zh = f"外来语/片假名词（{lemma}）"
            else:
                pos_cn = {
                    "v": "动词",
                    "adj": "い形容词",
                    "na": "な形容词",
                    "adv": "副词",
                    "n": "名词",
                    "int": "感叹词",
                    "prt": "助词",
                    "aux": "助动词",
                }.get(pos_code, "词语")
                zh = f"{pos_cn}（结合语境理解）"

        dict_entries[did] = {
            "id": did,
            "w": lemma,
            "r": reading_hira,
            "p": pitch,
            "z": zh,
            "j": jlpt,
            "pos": pos_code,
            "ct": conj_type,
            "prop": prop_flag,
            "ex": [],
        }
        return did

    def annotate_sentence(
        ja: str,
        zh: str,
        work: str,
        target_id: str,
        line_key: str,
        speaker: str,
        chapter_word_counter: Counter[int],
    ) -> dict[str, Any]:
        tokens: list[list[Any]] = []
        for m in tok.tokenize(ja, mode):
            surf = m.surface()
            if not surf:
                continue
            pos_tuple = m.part_of_speech()
            pos_code = map_pos(pos_tuple)
            lemma = m.dictionary_form()
            read_kata = m.reading_form()
            read_hira = kata_to_hira(read_kata) if read_kata and read_kata != "*" else kata_to_hira(surf)

            # Furigana only when surface contains Kanji
            furi = read_hira if KANJI_RE.search(surf) and read_hira != surf else ""
            # Proper noun check
            is_proper = (
                pos_code == "prop"
                or surf in proper_nouns
                or lemma in proper_nouns
            )
            if is_proper and pos_code != "sym":
                pos_code = "prop"

            # Colloquial check
            col_hint = COLLOQUIAL_MAP.get(surf) or COLLOQUIAL_MAP.get(lemma) or ""
            flags = (1 if is_proper else 0) | (2 if col_hint else 0)

            conj_type = simplify_conj_type(pos_tuple[4] if len(pos_tuple) > 4 else "")
            conj_label = simplify_conj_form(
                pos_tuple[5] if len(pos_tuple) > 5 else "", pos_code, surf
            )

            # Dictionary reading for lemma
            lemma_read = read_hira
            if lemma != surf:
                try:
                    lm = tok.tokenize(lemma, mode)
                    if lm:
                        lr = "".join(kata_to_hira(x.reading_form()) for x in lm)
                        if lr:
                            lemma_read = lr
                except Exception:
                    pass

            did = ensure_dict_entry(lemma, surf, lemma_read, pos_code, conj_type, is_proper)

            # Attach example sentence (up to 4 diverse examples, prefer concise lines)
            if did > 0 and zh and 4 <= len(ja) <= 68:
                entry = dict_entries[did]
                exs = entry["ex"]
                if len(exs) < 4 and not any(e[0] == work and e[4] == ja for e in exs):
                    # Try to keep at least 1 slot for the other work
                    same_work = sum(1 for e in exs if e[0] == work)
                    if len(exs) < 3 or same_work < 3:
                        exs.append([work, target_id, line_key, speaker, ja, zh])

            # Count for chapter preview vocab (content words, non-proper, non-particle/aux/pron)
            if (
                did > 0
                and not is_proper
                and pos_code in ("n", "v", "adj", "na", "adv")
                and len(lemma) >= 1
                and lemma not in ("する", "いる", "ある", "なる", "こと", "もの", "いう", "言う", "やる", "くる", "いく")
            ):
                chapter_word_counter[did] += 1

            dict_field = "" if lemma == surf else lemma
            row: list[Any] = [surf, furi, dict_field, pos_code, conj_label, did, flags]
            if col_hint:
                row.append(col_hint)
            tokens.append(row)

        bun = compute_bunsetsu(tokens)
        style = detect_sentence_style(ja, tokens)
        g_hits: list[str] = []
        for g, rgx in compiled_grammar:
            if rgx.search(ja):
                gid = g["id"]
                g_hits.append(gid)
                if zh and 4 <= len(ja) <= 64 and len(grammar_examples[gid]) < 6:
                    if not any(e[4] == ja for e in grammar_examples[gid]):
                        grammar_examples[gid].append([work, target_id, line_key, speaker, ja, zh])
                if len(g_hits) >= 4:
                    break

        return {"t": tokens, "b": bun, "g": g_hits, "s": style}

    # Prepare output directories
    (OUT_ROOT / "ann" / "terra" / "m00").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "ann" / "kivotos").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "dict" / "shards").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "books").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "meta").mkdir(parents=True, exist_ok=True)

    preview_index: dict[str, list[int]] = {}
    terra_ch_ids: list[str] = []
    terra_line_count = 0

    # ── 1. Process Terra m00 ──
    for ch in terra_m00.get("chapters", []):
        cid = ch["id"]
        terra_ch_ids.append(cid)
        lines_out: dict[str, Any] = {}
        ch_words: Counter[int] = Counter()
        for idx, it in enumerate(ch.get("items", [])):
            if it.get("t") != "l":
                continue
            ja = (it.get("j") or "").strip()
            if not ja:
                continue
            zh = (it.get("z") or "").strip()
            lkey = it.get("id") or f"line-{idx}"
            spk = (it.get("nz") or it.get("nj") or "").strip()
            lines_out[lkey] = annotate_sentence(
                ja, zh, "terra", f"m00/{cid}", lkey, spk, ch_words
            )
            terra_line_count += 1

        out_file = OUT_ROOT / "ann" / "terra" / "m00" / f"{cid}.json"
        out_file.write_text(
            json.dumps({"v": 1, "work": "terra", "bookId": "m00", "chapId": cid, "lines": lines_out}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf8",
        )
        # Prioritize words with rich CORE_DICT definitions + high frequency
        ranked = sorted(
            ch_words.keys(),
            key=lambda d: (
                0 if dict_entries[d]["w"] in CORE_DICT else 1,
                -ch_words[d],
                d,
            ),
        )[:30]
        preview_index[f"terra:m00:{cid}"] = ranked

    # ── 2. Process Kivotos main-0-0 (Prologue, with VO!) & main-1-1 (Abydos Ch.1) ──
    kivotos_ep_ids: list[int] = []
    kivotos_line_count = 0
    kivotos_vo_count = 0

    for gid in ("main-0-0", "main-1-1"):
        grp = next((g for g in kivotos_idx["groups"] if g["id"] == gid), None)
        if not grp:
            continue
        for ep in grp["episodes"]:
            ep_id = ep["id"]
            if ep_id in kivotos_ep_ids:
                continue
            story_path = KIVOTOS_ROOT / "stories" / f"{ep_id}.json"
            if not story_path.exists():
                continue
            story = json.loads(story_path.read_text(encoding="utf8"))
            kivotos_ep_ids.append(ep_id)
            lines_out = {}
            ep_words: Counter[int] = Counter()
            for s_idx, step in enumerate(story.get("steps", [])):
                if step.get("t") not in ("l", "title"):
                    continue
                ja = clean_ba_text(step.get("j"))
                if not ja:
                    continue
                zh = clean_ba_text(step.get("z"))
                lkey = f"s-{s_idx}"
                spk_meta = kivotos_tables.get("chars", {}).get(step.get("spk") or "", {})
                spk = (step.get("nz") or spk_meta.get("zh") or step.get("nj") or spk_meta.get("ja") or "").strip()
                lines_out[lkey] = annotate_sentence(
                    ja, zh, "kivotos", f"{gid}/{ep_id}", lkey, spk, ep_words
                )
                kivotos_line_count += 1
                if step.get("vo"):
                    kivotos_vo_count += 1

            out_file = OUT_ROOT / "ann" / "kivotos" / f"{ep_id}.json"
            out_file.write_text(
                json.dumps({"v": 1, "work": "kivotos", "groupId": gid, "epId": ep_id, "lines": lines_out}, ensure_ascii=False, separators=(",", ":")),
                encoding="utf8",
            )
            ranked = sorted(
                ep_words.keys(),
                key=lambda d: (
                    0 if dict_entries[d]["w"] in CORE_DICT else 1,
                    -ep_words[d],
                    d,
                ),
            )[:30]
            preview_index[f"kivotos:{ep_id}"] = ranked

    # ── 3. Write 256 dictionary shards ──
    shards: dict[str, dict[str, Any]] = defaultdict(dict)
    for did, entry in dict_entries.items():
        shard_key = f"{did & 0xFF:02x}"
        shards[shard_key][str(did)] = entry

    for shard_key, payload in shards.items():
        (OUT_ROOT / "dict" / "shards" / f"{shard_key}.json").write_text(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf8",
        )

    # ── 4. Write books/kana.json, books/grammar.json, books/preview-index.json, meta/proper-nouns.json ──
    (OUT_ROOT / "books" / "kana.json").write_text(
        json.dumps(KANA_BOOK, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    grammar_out = []
    for g in GRAMMAR_PATTERNS:
        gid = g["id"]
        grammar_out.append(
            {
                "id": gid,
                "level": g["level"],
                "title": g["title"],
                "formula": g["formula"],
                "meaning": g["meaning"],
                "note": g["note"],
                "examples": grammar_examples.get(gid, []),
            }
        )
    (OUT_ROOT / "books" / "grammar.json").write_text(
        json.dumps({"version": 1, "items": grammar_out}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    (OUT_ROOT / "books" / "preview-index.json").write_text(
        json.dumps({"version": 1, "chapters": preview_index}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    (OUT_ROOT / "meta" / "proper-nouns.json").write_text(
        json.dumps({"version": 1, "count": len(proper_nouns), "map": proper_nouns}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    # ── 5. Write manifest.json ──
    manifest = {
        "version": 1,
        "phase": 0,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "stats": {
            "terraLines": terra_line_count,
            "kivotosLines": kivotos_line_count,
            "kivotosVoLines": kivotos_vo_count,
            "dictEntries": len(dict_entries),
            "dictShards": len(shards),
            "grammarPatterns": len(grammar_out),
            "properNouns": len(proper_nouns),
        },
        "terra": {"m00": terra_ch_ids},
        "kivotos": sorted(kivotos_ep_ids),
    }
    (OUT_ROOT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf8",
    )

    elapsed = time.time() - t0
    print(
        f"[jp-proto] Done in {elapsed:.2f}s!\n"
        f"  Terra m00: {len(terra_ch_ids)} chapters / {terra_line_count} lines\n"
        f"  Kivotos main-0-0 + main-1-1: {len(kivotos_ep_ids)} episodes / {kivotos_line_count} lines (VO: {kivotos_vo_count})\n"
        f"  Dict entries: {len(dict_entries)} across {len(shards)} shards\n"
        f"  Output root: {OUT_ROOT}"
    )


if __name__ == "__main__":
    main()
