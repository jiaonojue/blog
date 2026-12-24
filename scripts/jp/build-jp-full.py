# -*- coding: utf-8 -*-
"""
Phase 1 full-corpus offline builder for the Japanese Learning System.

Processes ALL 509,333 bilingual lines:
  - Arknights (Terra): all 89 books (~1,567 chapters / ~303k lines)
  - Blue Archive (Kivotos): all 481 groups (~3,379 episodes / ~206k lines, incl. official vo)

Outputs to E:/blog-assets/blog-jp/:
  - manifest.json
  - meta/proper-nouns.json
  - meta/difficulty.json          (all ~4,946 chapters/episodes: lines, avgLen, kanjiPct, stars, voCount, coreWordIds)
  - ann/terra/<bookId>/<chapId>.json
  - ann/kivotos/<epId>.json
  - dict/shards/<00..ff>.json     (256 dictionary shards with pitch, JLPT, zh, pos, conjType, bilingual examples)
  - search/<00..ff>.json          (256 inverted search shards for 509k-line bilingual instant search)
  - books/kana.json
  - books/top2000.json            (real top 2,000 non-proper content words across 509k lines)
  - books/jlpt.json               (N5~N1 vocab wordbooks sorted by real corpus frequency)
  - books/grammar.json            (N5~N1 grammar handbook with real dual-work examples)
  - books/characters.json         (top 60 Arknights + Blue Archive characters with avatars, vocab packs & lines)
  - books/quiz-pool.json          (300 curated bunsetsu-chunked sentences for word-order practice)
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
from build_helpers import (
    EXTRA_GRAMMAR,
    EXTRA_JLPT_WORDS,
    SHINJITAI_TO_SC,
    clean_ba_text,
    compute_bunsetsu,
    detect_sentence_style,
    fnv1a_hex,
    kata_to_hira,
    map_pos,
    simplify_conj_form,
    simplify_conj_type,
)

ROOT = Path(__file__).resolve().parents[2]
TERRA_ROOT = ROOT / "tmp" / "blog-terra"
KIVOTOS_ROOT = Path("E:/blog-assets/blog-kivotos")
OUT_ROOT = Path("E:/blog-assets/blog-jp")

KANJI_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf々]")
PURE_KANJI_RE = re.compile(r"^[\u4e00-\u9fff\u3400-\u4dbf々]{2,}$")
KATAKANA_RE = re.compile(r"^[\u30a1-\u30faー・]+$")
ZH_CLEAN_RE = re.compile(r"[\u4e00-\u9fff]{2,}")

STOP_PREVIEW_LEMMAS = {
    "する",
    "いる",
    "ある",
    "なる",
    "こと",
    "もの",
    "いう",
    "言う",
    "やる",
    "くる",
    "いく",
    "見る",
    "みる",
    "思う",
    "おもう",
    "れる",
    "られる",
    "せる",
    "させる",
    "ない",
    "よう",
    "てる",
    "ちゃう",
    "ところ",
    "ため",
    "わけ",
    "いい",
    "よい",
    "そう",
    "どう",
    "もう",
    "まだ",
    "また",
    "ちょっと",
    "今",
    "人",
    "中",
    "前",
    "後",
    "上",
    "下",
    "方",
    "時",
    "日",
}

GENERIC_SPEAKERS = {
    "",
    "旁白",
    "系统",
    "通讯",
    "广播",
    "声音",
    "士兵",
    "干员",
    "学生",
    "市民",
    "整合运动成员",
    "罗德岛干员",
    "近卫局成员",
    "头盔团成员",
    "不良学生",
    "机器人",
    "???",
    "？？？",
    "？",
    "?",
    "博士",
    "老师",
    "先生",
}


def main() -> None:
    t0 = time.time()
    print("[jp-full] Initializing SudachiPy (core) & merged lexicon...")
    tok = dictionary.Dictionary(dict="core").tokenizer()
    mode = tokenizer.Tokenizer.SplitMode.C

    merged_dict: dict[str, tuple[str, int, int]] = dict(EXTRA_JLPT_WORDS)
    merged_dict.update(CORE_DICT)

    all_grammar = list(GRAMMAR_PATTERNS) + list(EXTRA_GRAMMAR)
    compiled_grammar = [(g, re.compile(g["regex"])) for g in all_grammar]

    terra_index = json.loads((TERRA_ROOT / "index.json").read_text(encoding="utf8"))
    terra_cast = json.loads((TERRA_ROOT / "cast.json").read_text(encoding="utf8"))
    kivotos_index = json.loads((KIVOTOS_ROOT / "index.json").read_text(encoding="utf8"))
    kivotos_tables = json.loads((KIVOTOS_ROOT / "tables.json").read_text(encoding="utf8"))

    # ── 1. Build comprehensive proper-noun whitelist ──
    proper_nouns: dict[str, str] = dict(LORE_PROPER_NOUNS)
    kivotos_char_by_zh: dict[str, dict[str, str]] = {}
    for ch_meta in kivotos_tables.get("chars", {}).values():
        ja = (ch_meta.get("ja") or "").strip()
        zh = (ch_meta.get("zh") or "").strip()
        av = (ch_meta.get("av") or "").strip()
        if zh and av and zh not in kivotos_char_by_zh:
            kivotos_char_by_zh[zh] = {"zh": zh, "ja": ja, "av": av}
        if ja and zh and len(ja) >= 2 and ja not in merged_dict:
            proper_nouns.setdefault(ja, zh)
            for part in re.split(r"[\s・　]+", ja):
                if len(part) >= 2 and part not in merged_dict:
                    proper_nouns.setdefault(part, zh)
        club_ja = (ch_meta.get("clubJa") or "").strip()
        club_zh = (ch_meta.get("clubZh") or "").strip()
        if club_ja and club_zh and len(club_ja) >= 2 and club_ja not in merged_dict:
            proper_nouns.setdefault(club_ja, club_zh)

    # Add Terra cast keys (non-core Japanese names)
    for cname in terra_cast.keys():
        if len(cname) >= 2 and cname not in merged_dict and not re.match(r"^[a-zA-Z0-9_\s]+$", cname):
            if KATAKANA_RE.match(cname):
                proper_nouns.setdefault(cname, cname)

    print(f"[jp-full] Proper noun whitelist seed: {len(proper_nouns)}")

    # Caches for speed across 509k lines
    lemma_read_cache: dict[str, str] = {}
    kanji_gloss_cache: dict[str, str] = {}
    lemma_to_id: dict[str, int] = {}
    dict_entries: dict[int, dict[str, Any]] = {}

    word_total_freq: Counter[int] = Counter()
    word_terra_freq: Counter[int] = Counter()
    word_kivotos_freq: Counter[int] = Counter()

    grammar_examples: dict[str, list[list[str]]] = defaultdict(list)

    # Inverted search index: shardHex -> term -> list of compact rows
    # Row: [workFlag(0=terra,1=kivotos), target, lineKey, speaker, ja, zh, vo?]
    search_shards: list[dict[str, list[list[Any]]]] = [defaultdict(list) for _ in range(256)]
    MAX_POSTINGS_PER_TERM = 24

    # Character stats (for top 60 character packs)
    char_lines: dict[tuple[str, str], list[list[Any]]] = defaultdict(list)
    char_counts: Counter[tuple[str, str]] = Counter()
    char_words: dict[tuple[str, str], Counter[int]] = defaultdict(Counter)
    char_ja_name: dict[tuple[str, str], str] = {}

    # Quiz pool candidates (short-to-medium clean sentences with 3..7 bunsetsu)
    quiz_pool_terra: list[list[Any]] = []
    quiz_pool_kivotos: list[list[Any]] = []

    def get_lemma_reading(lemma: str, fallback: str) -> str:
        hit = lemma_read_cache.get(lemma)
        if hit is not None:
            return hit
        try:
            ms = tok.tokenize(lemma, mode)
            r = "".join(kata_to_hira(x.reading_form()) for x in ms if x.reading_form() != "*")
            res = r or fallback
        except Exception:
            res = fallback
        lemma_read_cache[lemma] = res
        return res

    def auto_kanji_gloss(word: str) -> str:
        hit = kanji_gloss_cache.get(word)
        if hit is not None:
            return hit
        if not PURE_KANJI_RE.match(word):
            kanji_gloss_cache[word] = ""
            return ""
        s = word.translate(SHINJITAI_TO_SC)
        if _OPENCC_T2S is not None:
            s = _OPENCC_T2S.convert(s)
        kanji_gloss_cache[word] = s
        return s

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
        hit = lemma_to_id.get(lemma)
        if hit is not None:
            return hit

        did = len(lemma_to_id) + 1
        lemma_to_id[lemma] = did

        zh = ""
        pitch = -1
        jlpt = 0
        prop_flag = 1 if is_proper else 0

        if is_proper:
            zh = proper_nouns.get(surface) or proper_nouns.get(lemma) or f"专有名词（{lemma}）"
        elif lemma in merged_dict:
            zh, pitch, jlpt = merged_dict[lemma]
        elif surface in merged_dict:
            zh, pitch, jlpt = merged_dict[surface]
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

    def index_search_term(term: str, row: list[Any], work_flag: int, has_vo: bool) -> None:
        if not term:
            return
        bucket = int(fnv1a_hex(term), 16)
        postings = search_shards[bucket][term]
        n = len(postings)
        if n >= MAX_POSTINGS_PER_TERM:
            # Allow Kivotos VO lines to replace a non-VO line once for better listening search
            if has_vo and len(postings[-1]) < 7:
                postings[-1] = row
            return
        # Keep diversity between Terra(0) and Kivotos(1)
        if n >= 16:
            same = sum(1 for p in postings if p[0] == work_flag)
            if same >= 16 and not has_vo:
                return
        # Dedupe identical Japanese text
        ja_txt = row[4]
        for p in postings:
            if p[4] == ja_txt:
                return
        postings.append(row)

    def annotate_sentence(
        ja: str,
        zh: str,
        work: str,
        work_flag: int,
        target_id: str,
        line_key: str,
        speaker: str,
        speaker_ja: str,
        vo: str,
        ch_words: Counter[int],
    ) -> tuple[dict[str, Any], int, int]:
        tokens: list[list[Any]] = []
        kanji_chars = len(KANJI_RE.findall(ja))
        ja_len = len(ja)
        search_terms_ja: set[str] = set()
        line_content_dids: list[int] = []
        n3_plus_hits = 0

        for m in tok.tokenize(ja, mode):
            surf = m.surface()
            if not surf:
                continue
            pos_tuple = m.part_of_speech()
            pos_code = map_pos(pos_tuple)
            lemma = m.dictionary_form()
            read_kata = m.reading_form()
            read_hira = (
                kata_to_hira(read_kata) if read_kata and read_kata != "*" else kata_to_hira(surf)
            )

            furi = read_hira if KANJI_RE.search(surf) and read_hira != surf else ""
            is_proper = pos_code == "prop" or surf in proper_nouns or lemma in proper_nouns
            if is_proper and pos_code != "sym":
                pos_code = "prop"

            col_hint = COLLOQUIAL_MAP.get(surf) or COLLOQUIAL_MAP.get(lemma) or ""
            flags = (1 if is_proper else 0) | (2 if col_hint else 0)

            conj_type = simplify_conj_type(pos_tuple[4] if len(pos_tuple) > 4 else "")
            conj_label = simplify_conj_form(
                pos_tuple[5] if len(pos_tuple) > 5 else "", pos_code, surf
            )

            lemma_read = read_hira if lemma == surf else get_lemma_reading(lemma, read_hira)
            did = ensure_dict_entry(lemma, surf, lemma_read, pos_code, conj_type, is_proper)

            if did > 0:
                entry = dict_entries[did]
                # Global word frequencies (excluding proper nouns & particles/aux)
                if not is_proper and pos_code in ("n", "v", "adj", "na", "adv"):
                    word_total_freq[did] += 1
                    if work_flag == 0:
                        word_terra_freq[did] += 1
                    else:
                        word_kivotos_freq[did] += 1
                    if lemma not in STOP_PREVIEW_LEMMAS:
                        ch_words[did] += 1
                        line_content_dids.append(did)
                    if entry["j"] in (1, 2, 3) or entry["j"] == 0:
                        n3_plus_hits += 1

                # Attach diverse examples to dict entry
                if zh and 4 <= ja_len <= 64:
                    exs = entry["ex"]
                    if len(exs) < 4 and not any(e[4] == ja for e in exs):
                        same_w = sum(1 for e in exs if e[0] == work)
                        if len(exs) < 2 or same_w < 2 or (work_flag == 1 and vo):
                            exs.append([work, target_id, line_key, speaker, ja, zh])

                # Collect JA search terms for this line
                if pos_code not in ("sym", "prt", "aux") and (len(lemma) >= 2 or KANJI_RE.search(lemma)):
                    search_terms_ja.add(lemma)
                    if surf != lemma and len(surf) >= 2:
                        search_terms_ja.add(surf)
                    if len(lemma_read) >= 2 and lemma_read != lemma:
                        search_terms_ja.add(lemma_read)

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
                if zh and 5 <= ja_len <= 62 and len(grammar_examples[gid]) < 6:
                    exs = grammar_examples[gid]
                    if not any(e[4] == ja for e in exs):
                        same_w = sum(1 for e in exs if e[0] == work)
                        if len(exs) < 3 or same_w < 3:
                            exs.append([work, target_id, line_key, speaker, ja, zh])
                if len(g_hits) >= 4:
                    break

        # Index into 256 search shards (clean bilingual lines)
        if zh and 4 <= ja_len <= 72:
            s_row: list[Any] = [work_flag, target_id, line_key, speaker, ja, zh]
            if vo:
                s_row.append(vo)
            has_vo = bool(vo)
            for term in search_terms_ja:
                index_search_term(term, s_row, work_flag, has_vo)
            # Chinese 2-char bigrams (capped per sentence to keep index lean)
            zh_grams: set[str] = set()
            for seg in ZH_CLEAN_RE.findall(zh):
                for i in range(0, min(len(seg) - 1, 14)):
                    zh_grams.add(seg[i : i + 2])
            for bg in zh_grams:
                index_search_term(bg, s_row, work_flag, has_vo)

        # Character pack accumulation
        if speaker and speaker not in GENERIC_SPEAKERS and len(speaker) <= 12:
            ckey = (work, speaker)
            char_counts[ckey] += 1
            if speaker_ja and ckey not in char_ja_name:
                char_ja_name[ckey] = speaker_ja
            for d in line_content_dids:
                char_words[ckey][d] += 1
            if zh and 6 <= ja_len <= 56 and len(char_lines[ckey]) < 40:
                if not any(x[2] == ja for x in char_lines[ckey]):
                    crow: list[Any] = [target_id, line_key, ja, zh]
                    if vo:
                        crow.append(vo)
                    char_lines[ckey].append(crow)

        # Quiz pool candidates (clean 3..7 bunsetsu lines for word-order practice)
        target_pool = quiz_pool_terra if work_flag == 0 else quiz_pool_kivotos
        if (
            len(target_pool) < 150
            and zh
            and 8 <= ja_len <= 34
            and 3 <= len(bun) <= 6
            and "…" not in ja
            and "—" not in ja
        ):
            chunks = []
            for bi, start in enumerate(bun):
                end = bun[bi + 1] if bi + 1 < len(bun) else len(tokens)
                txt = "".join(t[0] for t in tokens[start:end] if t[3] != "sym")
                if txt:
                    chunks.append(txt)
            if 3 <= len(chunks) <= 6 and not any(q[4] == ja for q in target_pool):
                lvl = "N5" if kanji_chars <= 3 else ("N4" if kanji_chars <= 7 else "N3")
                target_pool.append([work, target_id, line_key, speaker, ja, zh, vo, chunks, lvl])

        ann_obj: dict[str, Any] = {"t": tokens, "b": bun, "s": style}
        if g_hits:
            ann_obj["g"] = g_hits
        return ann_obj, kanji_chars, n3_plus_hits

    # Prepare directories
    (OUT_ROOT / "ann" / "terra").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "ann" / "kivotos").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "dict" / "shards").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "search").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "books").mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / "meta").mkdir(parents=True, exist_ok=True)

    difficulty_map: dict[str, list[Any]] = {}
    terra_manifest: dict[str, list[str]] = {}
    terra_line_total = 0
    terra_chap_total = 0

    # ── 2. Process ALL 89 Arknights (Terra) books ──
    print(f"[jp-full] Processing {len(terra_index['books'])} Arknights books...")
    for b_idx, book_meta in enumerate(terra_index["books"]):
        bid = book_meta["id"]
        bpath = TERRA_ROOT / "books" / f"{bid}.json"
        if not bpath.exists():
            continue
        book = json.loads(bpath.read_text(encoding="utf8"))
        b_dir = OUT_ROOT / "ann" / "terra" / bid
        b_dir.mkdir(parents=True, exist_ok=True)
        ch_ids: list[str] = []

        # Supplement proper nouns from book speaker pairs
        for ch in book.get("chapters", []):
            for it in ch.get("items", []):
                if it.get("t") == "l":
                    nj = (it.get("nj") or "").strip()
                    nz = (it.get("nz") or "").strip()
                    if nj and nz and len(nj) >= 2 and nj not in merged_dict:
                        proper_nouns.setdefault(nj, nz)

        for ch in book.get("chapters", []):
            cid = ch["id"]
            ch_ids.append(cid)
            lines_out: dict[str, Any] = {}
            ch_words: Counter[int] = Counter()
            ch_lines = 0
            ch_chars = 0
            ch_kanji = 0

            for idx, it in enumerate(ch.get("items", [])):
                if it.get("t") != "l":
                    continue
                ja = (it.get("j") or "").strip()
                if not ja:
                    continue
                zh = (it.get("z") or "").strip()
                lkey = it.get("id") or f"line-{idx}"
                spk_zh = (it.get("nz") or "").strip()
                spk_ja = (it.get("nj") or "").strip()
                spk = spk_zh or spk_ja
                ann, k_cnt, _ = annotate_sentence(
                    ja, zh, "terra", 0, f"{bid}/{cid}", lkey, spk, spk_ja, "", ch_words
                )
                lines_out[lkey] = ann
                ch_lines += 1
                ch_chars += len(ja)
                ch_kanji += k_cnt
                terra_line_total += 1

            (b_dir / f"{cid}.json").write_text(
                json.dumps(
                    {"v": 1, "work": "terra", "bookId": bid, "chapId": cid, "lines": lines_out},
                    ensure_ascii=False,
                    separators=(",", ":"),
                ),
                encoding="utf8",
            )
            terra_chap_total += 1

            avg_len = round(ch_chars / max(1, ch_lines), 1)
            kanji_pct = round((ch_kanji / max(1, ch_chars)) * 100)
            score = (avg_len / 10.0) + (kanji_pct / 12.0)
            stars = max(1, min(5, round(score)))
            core_ids = [
                d
                for d, _ in sorted(
                    ch_words.items(),
                    key=lambda kv: (0 if dict_entries[kv[0]]["w"] in merged_dict else 1, -kv[1]),
                )[:18]
            ]
            difficulty_map[f"terra:{bid}:{cid}"] = [ch_lines, avg_len, kanji_pct, stars, 0, core_ids]

        terra_manifest[bid] = ch_ids
        if (b_idx + 1) % 15 == 0 or (b_idx + 1) == len(terra_index["books"]):
            print(
                f"  [terra] {b_idx + 1}/{len(terra_index['books'])} books · {terra_line_total} lines ({time.time() - t0:.1f}s)",
                flush=True,
            )

    # ── 3. Process ALL Blue Archive (Kivotos) episodes ──
    print(f"[jp-full] Processing {len(kivotos_index['groups'])} Kivotos groups...")
    seen_eps: set[int] = set()
    kivotos_line_total = 0
    kivotos_vo_total = 0

    for g_idx, grp in enumerate(kivotos_index["groups"]):
        gid = grp["id"]
        for ep in grp["episodes"]:
            ep_id = ep["id"]
            if ep_id in seen_eps:
                continue
            spath = KIVOTOS_ROOT / "stories" / f"{ep_id}.json"
            if not spath.exists():
                continue
            seen_eps.add(ep_id)
            story = json.loads(spath.read_text(encoding="utf8"))

            lines_out = {}
            ep_words: Counter[int] = Counter()
            ep_lines = 0
            ep_chars = 0
            ep_kanji = 0
            ep_vos = 0

            for s_idx, step in enumerate(story.get("steps", [])):
                if step.get("t") not in ("l", "title"):
                    continue
                ja = clean_ba_text(step.get("j"))
                if not ja:
                    continue
                zh = clean_ba_text(step.get("z"))
                lkey = f"s-{s_idx}"
                spk_meta = kivotos_tables.get("chars", {}).get(step.get("spk") or "", {})
                spk_zh = (step.get("nz") or spk_meta.get("zh") or "").strip()
                spk_ja = (step.get("nj") or spk_meta.get("ja") or "").strip()
                spk = spk_zh or spk_ja
                vo = (step.get("vo") or "").strip()

                ann, k_cnt, _ = annotate_sentence(
                    ja, zh, "kivotos", 1, f"{gid}/{ep_id}", lkey, spk, spk_ja, vo, ep_words
                )
                lines_out[lkey] = ann
                ep_lines += 1
                ep_chars += len(ja)
                ep_kanji += k_cnt
                kivotos_line_total += 1
                if vo:
                    ep_vos += 1
                    kivotos_vo_total += 1

            (OUT_ROOT / "ann" / "kivotos" / f"{ep_id}.json").write_text(
                json.dumps(
                    {"v": 1, "work": "kivotos", "groupId": gid, "epId": ep_id, "lines": lines_out},
                    ensure_ascii=False,
                    separators=(",", ":"),
                ),
                encoding="utf8",
            )

            avg_len = round(ep_chars / max(1, ep_lines), 1)
            kanji_pct = round((ep_kanji / max(1, ep_chars)) * 100)
            score = (avg_len / 11.0) + (kanji_pct / 13.0)
            stars = max(1, min(5, round(score)))
            core_ids = [
                d
                for d, _ in sorted(
                    ep_words.items(),
                    key=lambda kv: (0 if dict_entries[kv[0]]["w"] in merged_dict else 1, -kv[1]),
                )[:18]
            ]
            difficulty_map[f"kivotos:{ep_id}"] = [ep_lines, avg_len, kanji_pct, stars, ep_vos, core_ids]

        if (g_idx + 1) % 80 == 0 or (g_idx + 1) == len(kivotos_index["groups"]):
            print(
                f"  [kivotos] {g_idx + 1}/{len(kivotos_index['groups'])} groups · {len(seen_eps)} eps · {kivotos_line_total} lines ({time.time() - t0:.1f}s)",
                flush=True,
            )

    # ── 4. Write 256 dictionary shards ──
    print(f"[jp-full] Writing {len(dict_entries)} dict entries across 256 shards...")
    d_shards: list[dict[str, Any]] = [{} for _ in range(256)]
    for did, entry in dict_entries.items():
        d_shards[did & 0xFF][str(did)] = entry
    for i, payload in enumerate(d_shards):
        (OUT_ROOT / "dict" / "shards" / f"{i:02x}.json").write_text(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf8",
        )

    # ── 5. Write 256 inverted search shards ──
    print("[jp-full] Writing 256 inverted search shards...")
    total_search_terms = 0
    for i, bucket in enumerate(search_shards):
        total_search_terms += len(bucket)
        (OUT_ROOT / "search" / f"{i:02x}.json").write_text(
            json.dumps(bucket, ensure_ascii=False, separators=(",", ":")),
            encoding="utf8",
        )

    # ── 6. Write books/top2000.json & books/jlpt.json ──
    top2000 = [
        [did, freq, word_terra_freq[did], word_kivotos_freq[did]]
        for did, freq in word_total_freq.most_common(2500)
        if not dict_entries[did].get("prop")
    ][:2000]
    (OUT_ROOT / "books" / "top2000.json").write_text(
        json.dumps({"version": 1, "items": top2000}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    jlpt_books: dict[str, list[int]] = {"N5": [], "N4": [], "N3": [], "N2": [], "N1": []}
    for did, entry in dict_entries.items():
        lvl = entry.get("j", 0)
        if lvl in (1, 2, 3, 4, 5) and not entry.get("prop"):
            jlpt_books[f"N{lvl}"].append(did)
    for k in jlpt_books:
        jlpt_books[k].sort(key=lambda d: -word_total_freq[d])
    (OUT_ROOT / "books" / "jlpt.json").write_text(
        json.dumps({"version": 1, "levels": jlpt_books}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    # ── 7. Write books/characters.json (top 30 Terra + top 30 Kivotos) ──
    def build_char_list(work: str, limit: int) -> list[dict[str, Any]]:
        ranked = [
            ((w, name), cnt)
            for (w, name), cnt in char_counts.most_common()
            if w == work and cnt >= 25
        ][:limit]
        out = []
        for (w, name), cnt in ranked:
            ja_n = char_ja_name.get((w, name), "")
            avatar = ""
            if w == "terra":
                avatar = terra_cast.get(name) or terra_cast.get(ja_n) or ""
            else:
                km = kivotos_char_by_zh.get(name)
                if km:
                    avatar = km.get("av", "")
                    if not ja_n:
                        ja_n = km.get("ja", "")
            top_w = [
                d
                for d, _ in sorted(
                    char_words[(w, name)].items(),
                    key=lambda kv: (0 if dict_entries[kv[0]]["w"] in merged_dict else 1, -kv[1]),
                )[:24]
            ]
            out.append(
                {
                    "id": f"{w}:{name}",
                    "work": w,
                    "nameZh": name,
                    "nameJa": ja_n,
                    "avatar": avatar,
                    "lineCount": cnt,
                    "topWords": top_w,
                    "lines": char_lines[(w, name)][:36],
                }
            )
        return out

    characters_payload = {
        "version": 1,
        "items": build_char_list("terra", 30) + build_char_list("kivotos", 30),
    }
    (OUT_ROOT / "books" / "characters.json").write_text(
        json.dumps(characters_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    # ── 8. Write books/kana.json, grammar.json, quiz-pool.json, meta/difficulty.json ──
    (OUT_ROOT / "books" / "kana.json").write_text(
        json.dumps(KANA_BOOK, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    grammar_out = [
        {
            "id": g["id"],
            "level": g["level"],
            "title": g["title"],
            "formula": g["formula"],
            "meaning": g["meaning"],
            "note": g["note"],
            "examples": grammar_examples.get(g["id"], []),
        }
        for g in all_grammar
    ]
    (OUT_ROOT / "books" / "grammar.json").write_text(
        json.dumps({"version": 1, "items": grammar_out}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    (OUT_ROOT / "books" / "quiz-pool.json").write_text(
        json.dumps(
            {"version": 1, "items": quiz_pool_kivotos + quiz_pool_terra},
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf8",
    )

    (OUT_ROOT / "meta" / "difficulty.json").write_text(
        json.dumps({"version": 1, "chapters": difficulty_map}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    # Keep preview-index.json lightweight (pointing directly to top core IDs) for compatibility
    preview_compat = {k: v[5] for k, v in difficulty_map.items() if v[5]}
    (OUT_ROOT / "books" / "preview-index.json").write_text(
        json.dumps({"version": 1, "chapters": preview_compat}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    (OUT_ROOT / "meta" / "proper-nouns.json").write_text(
        json.dumps({"version": 1, "count": len(proper_nouns), "map": proper_nouns}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf8",
    )

    # ── 9. Write manifest.json ──
    manifest = {
        "version": 2,
        "phase": 1,
        "fullCoverage": True,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "stats": {
            "terraBooks": len(terra_manifest),
            "terraChapters": terra_chap_total,
            "terraLines": terra_line_total,
            "kivotosEpisodes": len(seen_eps),
            "kivotosLines": kivotos_line_total,
            "kivotosVoLines": kivotos_vo_total,
            "totalLines": terra_line_total + kivotos_line_total,
            "dictEntries": len(dict_entries),
            "dictShards": 256,
            "searchTerms": total_search_terms,
            "grammarPatterns": len(grammar_out),
            "characters": len(characters_payload["items"]),
            "properNouns": len(proper_nouns),
        },
        "terra": terra_manifest,
        "kivotos": sorted(seen_eps),
    }
    (OUT_ROOT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf8",
    )

    elapsed = time.time() - t0
    print(
        f"[jp-full] ALL DONE in {elapsed:.1f}s!\n"
        f"  Terra: {len(terra_manifest)} books / {terra_chap_total} chaps / {terra_line_total} lines\n"
        f"  Kivotos: {len(seen_eps)} eps / {kivotos_line_total} lines (VO: {kivotos_vo_total})\n"
        f"  Total lines: {terra_line_total + kivotos_line_total}\n"
        f"  Dict entries: {len(dict_entries)} | Search terms: {total_search_terms} | Characters: {len(characters_payload['items'])}\n"
        f"  Grammar patterns: {len(grammar_out)} | Quiz pool: {len(quiz_pool_terra) + len(quiz_pool_kivotos)}"
    )


if __name__ == "__main__":
    main()
