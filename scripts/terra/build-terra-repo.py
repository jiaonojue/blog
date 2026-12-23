#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将本地 89 本明日方舟 [中上日下] EPUB 批量提取为轻量结构化双语 JSON
与跨卷内容哈希去重后的 WebP 插图，输出到独立静态资源仓库目录 tmp/blog-terra/。

输出结构：
  tmp/blog-terra/
    .nojekyll
    index.json          全库 89 卷目录与小节清单（不含正文）
    books/<bookId>.json 每卷独立 JSON（按需加载，切节零延迟）
    img/<hash12>.webp   跨卷哈希去重 + WebP 压缩后的封面与剧情插图
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import html
import io
import json
import os
import re
import sys
import zipfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from PIL import Image

SRC_ROOT = Path(r"C:\D\download\quack\07 中上日下\07 中上日下\EPUB")
OUT_ROOT = Path(__file__).resolve().parents[2] / "tmp" / "blog-terra"

CAT_MAP = {
    "主线剧情": ("main", "主线剧情", 0),
    "活动剧情": ("event", "活动剧情", 1),
    "故事集": ("story", "故事集", 2),
}


def clean_text(raw: str) -> str:
    t = html.unescape(raw)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def strip_tags(raw: str) -> str:
    return clean_text(re.sub(r"<[^>]+>", "", raw))


class ChapterParser(HTMLParser):
    """解析单节 c*.xhtml：提取 header 标题、对白/旁白行、插画与分支选项。"""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tag_zh = ""
        self.tag_ja = ""
        self.title_zh = ""
        self.title_ja = ""
        self.items: list[dict[str, Any]] = []

        self._in_header = False
        self._in_tag_p = False
        self._in_h1 = False
        self._header_span: str | None = None

        self._in_options = False
        self._cur_options: list[dict[str, Any]] = []
        self._cur_opt: dict[str, Any] | None = None

        self._cur_line: dict[str, Any] | None = None
        self._cur_para: str | None = None  # 'primary' | 'second'
        self._cur_field: str | None = None  # 'nz' | 'nj' | 'z' | 'j' | 'num'
        self._skip_sep = False
        self._div_depth = 0
        self._line_depth = 0
        self._options_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        ad = {k: (v or "") for k, v in attrs}
        cls_list = ad.get("class", "").split()
        cls_set = set(cls_list)

        if tag == "header":
            self._in_header = True
            return

        if self._in_header:
            if tag == "p" and "tag" in cls_set:
                self._in_tag_p = True
            elif tag == "h1":
                self._in_h1 = True
            elif tag == "span":
                if "zh" in cls_set:
                    self._header_span = "zh"
                elif "ja" in cls_set:
                    self._header_span = "ja"
            return

        if tag == "div":
            self._div_depth += 1
            if "options" in cls_set:
                self._in_options = True
                self._options_depth = self._div_depth
                self._cur_options = []
                return
            if self._in_options and "option" in cls_set:
                self._cur_opt = {"id": ad.get("id", ""), "n": "", "z": "", "j": "", "to": ""}
                self._line_depth = self._div_depth
                return
            if "line" in cls_set and not self._in_options:
                self._cur_line = {
                    "t": "l",
                    "id": ad.get("id", ""),
                    "z": "",
                    "j": "",
                }
                if "repeat" in cls_set:
                    self._cur_line["r"] = 1
                if "speech" in cls_set:
                    self._cur_line["s"] = 1
                self._line_depth = self._div_depth
                return

        if self._cur_opt is not None:
            if tag == "a" and ad.get("href", "").startswith("#"):
                self._cur_opt["to"] = ad["href"][1:]
            elif tag == "p":
                if "primary" in cls_set:
                    self._cur_para = "primary"
                elif "second" in cls_set:
                    self._cur_para = "second"
            elif tag == "span":
                if "number" in cls_set:
                    self._cur_field = "num"
                elif "words" in cls_set:
                    self._cur_field = "j" if self._cur_para == "second" else "z"
            return

        if self._cur_line is not None:
            if tag == "img":
                src = ad.get("src", "").strip()
                if src and not src.endswith(".svg"):
                    self._cur_line["img"] = src
            elif tag == "p":
                if "primary" in cls_set:
                    self._cur_para = "primary"
                elif "second" in cls_set:
                    self._cur_para = "second"
            elif tag == "span":
                if "sep" in cls_set:
                    self._skip_sep = True
                elif "name" in cls_set:
                    self._cur_field = "nj" if self._cur_para == "second" else "nz"
                elif "words" in cls_set:
                    self._cur_field = "j" if self._cur_para == "second" else "z"

    def handle_endtag(self, tag: str) -> None:
        if tag == "header":
            self._in_header = False
            self._in_tag_p = False
            self._in_h1 = False
            self._header_span = None
            return

        if self._in_header:
            if tag == "p":
                self._in_tag_p = False
            elif tag == "h1":
                self._in_h1 = False
            elif tag == "span":
                self._header_span = None
            return

        if tag == "span":
            if self._skip_sep:
                self._skip_sep = False
            else:
                self._cur_field = None
            return

        if tag == "p":
            self._cur_para = None
            self._cur_field = None
            return

        if tag == "div":
            if self._cur_opt is not None and self._div_depth == self._line_depth:
                opt = {
                    k: (v.strip() if isinstance(v, str) else v)
                    for k, v in self._cur_opt.items()
                    if v
                }
                if opt.get("z") or opt.get("j"):
                    self._cur_options.append(opt)
                self._cur_opt = None
                self._cur_para = None
                self._cur_field = None
            elif self._in_options and self._div_depth == self._options_depth:
                if self._cur_options:
                    self.items.append({"t": "o", "opts": self._cur_options})
                self._cur_options = []
                self._in_options = False
            elif self._cur_line is not None and self._div_depth == self._line_depth:
                ln = self._cur_line
                for k in ("nz", "nj", "z", "j"):
                    if k in ln and isinstance(ln[k], str):
                        ln[k] = re.sub(r"\s+", " ", ln[k]).strip()
                        if not ln[k]:
                            del ln[k]
                if ln.get("z") or ln.get("j") or ln.get("img"):
                    self.items.append(ln)
                self._cur_line = None
                self._cur_para = None
                self._cur_field = None
            self._div_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_sep:
            return
        if self._in_header:
            if self._in_tag_p:
                if self._header_span == "zh":
                    self.tag_zh += data
                elif self._header_span == "ja":
                    self.tag_ja += data
                elif data.strip() and data.strip() != "/":
                    # 类似 "0-1 · " 前缀拼在中文和日文 tag 之前
                    prefix = data.strip()
                    if not self.tag_zh:
                        self.tag_zh += prefix + " "
                    if not self.tag_ja:
                        self.tag_ja += prefix + " "
            elif self._in_h1:
                if self._header_span == "zh":
                    self.title_zh += data
                elif self._header_span == "ja":
                    self.title_ja += data
            return

        if self._cur_opt is not None and self._cur_field:
            if self._cur_field == "num":
                self._cur_opt["n"] += data
            elif self._cur_field == "z":
                self._cur_opt["z"] += data
            elif self._cur_field == "j":
                self._cur_opt["j"] += data
            return

        if self._cur_line is not None and self._cur_field:
            self._cur_line[self._cur_field] = self._cur_line.get(self._cur_field, "") + data


def parse_book_title(ncx_text: str, filename: str) -> tuple[str, str]:
    m = re.search(r"<docTitle>\s*<text>(.*?)</text>", ncx_text, re.S)
    if m:
        raw = clean_text(m.group(1))
        if " / " in raw:
            zh, ja = raw.split(" / ", 1)
            return zh.strip(), ja.strip()
        return raw, ""
    base = re.sub(r"\s*\[中上日下\]$", "", Path(filename).stem).strip()
    return base, ""


def parse_chapter_list(ncx_text: str) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for m in re.finditer(
        r'<navPoint[^>]*>.*?<navLabel>\s*<text>(.*?)</text>\s*</navLabel>\s*<content\s+src="([^"]+)"',
        ncx_text,
        re.S,
    ):
        label = clean_text(m.group(1))
        src = m.group(2).split("#")[0]
        if src in ("plates.xhtml", "people.xhtml", "cover.xhtml", "rights.xhtml", "leaf.xhtml"):
            continue
        out.append((src, label))
    return out


def parse_people_cards(people_text: str) -> list[tuple[str, str, str]]:
    """解析 people.xhtml，提取 (img_src, zh_name, ja_name) 角色立绘映射。"""
    out: list[tuple[str, str, str]] = []
    for m in re.finditer(r'<div\s+class="card\s+person"[^>]*>(.*?)</div>', people_text, re.S):
        block = m.group(1)
        im = re.search(r'<img[^>]+src="([^"]+)"', block)
        if not im:
            continue
        src = im.group(1).strip()
        zm = re.search(r'<span[^>]*class="[^"]*cast-name[^"]*zh[^"]*"[^>]*>(.*?)</span>', block, re.S)
        jm = re.search(r'<span[^>]*class="[^"]*cast-name[^"]*ja[^"]*"[^>]*>(.*?)</span>', block, re.S)
        zh = clean_text(zm.group(1)) if zm else ""
        ja = clean_text(jm.group(1)) if jm else ""
        if src and (zh or ja):
            out.append((src, zh, ja))
    return out


def convert_to_webp(task: tuple[str, bytes, int, Path]) -> tuple[str, int]:
    """压缩单张图片到 WebP（自动保留立绘 PNG 的 RGBA 透明通道）。"""
    img_hash, raw_bytes, max_dim, out_path = task
    if out_path.exists():
        return img_hash, out_path.stat().st_size
    try:
        with Image.open(io.BytesIO(raw_bytes)) as im:
            has_alpha = im.mode in ("RGBA", "LA") or (
                im.mode == "P" and "transparency" in im.info
            )
            im = im.convert("RGBA" if has_alpha else "RGB")
            w, h = im.size
            if has_alpha:
                # 透明立绘按高度限制（保留清晰全身/半身比例）
                if h > max_dim:
                    nw = max(1, round(w * max_dim / h))
                    im = im.resize((nw, max_dim), Image.Resampling.LANCZOS)
            else:
                if w > max_dim:
                    nh = max(1, round(h * max_dim / w))
                    im = im.resize((max_dim, nh), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format="WEBP", quality=78 if has_alpha else 76, method=4)
            data = buf.getvalue()
            out_path.write_bytes(data)
            return img_hash, len(data)
    except Exception:
        out_path.write_bytes(raw_bytes)
        return img_hash, len(raw_bytes)


def main() -> None:
    if not SRC_ROOT.exists():
        print(f"[terra] 找不到源目录：{SRC_ROOT}", file=sys.stderr)
        sys.exit(1)

    books_dir = OUT_ROOT / "books"
    img_dir = OUT_ROOT / "img"
    books_dir.mkdir(parents=True, exist_ok=True)
    img_dir.mkdir(parents=True, exist_ok=True)
    (OUT_ROOT / ".nojekyll").write_text("", encoding="utf-8")

    # 扫描并排序全部 EPUB
    epub_entries: list[tuple[int, str, str, Path]] = []
    for cat_name, (cat_key, cat_label, cat_order) in CAT_MAP.items():
        d = SRC_ROOT / cat_name
        if not d.exists():
            continue
        for p in sorted(d.glob("*.epub"), key=lambda x: x.name):
            epub_entries.append((cat_order, cat_key, cat_label, p))

    print(f"[terra] 发现 {len(epub_entries)} 本 EPUB，开始解析正文并收集去重图片……")

    # hash -> (raw_bytes, max_w)
    pending_images: dict[str, tuple[bytes, int]] = {}
    global_cast: dict[str, str] = {}
    index_books: list[dict[str, Any]] = []
    total_chapters = 0
    total_lines = 0

    cat_counters: dict[str, int] = {"main": 0, "event": 0, "story": 0}

    for _, cat_key, cat_label, epub_path in epub_entries:
        idx_in_cat = cat_counters[cat_key]
        cat_counters[cat_key] += 1

        # 主线保留 00..17 序号作为代码
        m_num = re.match(r"^(\d{2})\s+", epub_path.stem)
        code = m_num.group(1) if m_num else f"{idx_in_cat + 1:02d}"
        book_id = f"{cat_key[0]}{idx_in_cat:02d}"

        with zipfile.ZipFile(epub_path, "r") as zf:
            names = zf.namelist()
            # 找路径前缀（通常是 OEBPS/）
            ncx_name = next((n for n in names if n.endswith(".ncx")), None)
            prefix = (ncx_name.rsplit("/", 1)[0] + "/") if (ncx_name and "/" in ncx_name) else ""
            ncx_text = zf.read(ncx_name).decode("utf-8", errors="replace") if ncx_name else ""

            title_zh, title_ja = parse_book_title(ncx_text, epub_path.name)
            chap_refs = parse_chapter_list(ncx_text)
            if not chap_refs:
                chap_refs = [
                    (n[len(prefix) :], n)
                    for n in sorted(names)
                    if re.search(r"/c\d+\.xhtml$", "/" + n)
                ]

            def register_img(rel_path: str, max_w: int) -> str | None:
                full_zip_path = prefix + rel_path.lstrip("/")
                if full_zip_path not in zf.namelist():
                    # 尝试裸路径
                    if rel_path in zf.namelist():
                        full_zip_path = rel_path
                    else:
                        return None
                raw = zf.read(full_zip_path)
                h = hashlib.sha1(raw).hexdigest()[:12]
                fname = f"{h}.webp"
                if h not in pending_images:
                    pending_images[h] = (raw, max_w)
                elif max_w > pending_images[h][1]:
                    pending_images[h] = (raw, max_w)
                return fname

            cover_file = register_img("cover.jpg", 480) or register_img("cover.png", 480) or ""

            # 提取本卷 people.xhtml 角色透明立绘映射
            book_cast: dict[str, str] = {}
            people_name = next((n for n in names if n.endswith("people.xhtml")), None)
            if people_name:
                people_text = zf.read(people_name).decode("utf-8", errors="replace")
                for src, zh_name, ja_name in parse_people_cards(people_text):
                    sprite = register_img(src, 860)
                    if not sprite:
                        continue
                    if zh_name:
                        book_cast[zh_name] = sprite
                        global_cast.setdefault(zh_name, sprite)
                    if ja_name:
                        book_cast[ja_name] = sprite
                        global_cast.setdefault(ja_name, sprite)

            chapters_payload: list[dict[str, Any]] = []
            chapters_meta: list[dict[str, Any]] = []
            book_plates: list[str] = []
            seen_plates: set[str] = set()

            for c_idx, (src, fallback_label) in enumerate(chap_refs):
                full_c = prefix + src
                if full_c not in zf.namelist():
                    continue
                xhtml = zf.read(full_c).decode("utf-8", errors="replace")
                parser = ChapterParser()
                parser.feed(xhtml)

                tag_zh = clean_text(parser.tag_zh)
                tag_ja = clean_text(parser.tag_ja)
                c_title_zh = clean_text(parser.title_zh) or fallback_label
                c_title_ja = clean_text(parser.title_ja)

                img_count = 0
                for it in parser.items:
                    if it.get("img"):
                        mapped = register_img(it["img"], 1200)
                        if mapped:
                            it["img"] = mapped
                            img_count += 1
                            if mapped not in seen_plates:
                                seen_plates.add(mapped)
                                book_plates.append(mapped)
                        else:
                            del it["img"]

                cid = f"c{c_idx}"
                chapters_payload.append(
                    {
                        "id": cid,
                        "tagZh": tag_zh,
                        "tagJa": tag_ja,
                        "titleZh": c_title_zh,
                        "titleJa": c_title_ja,
                        "items": parser.items,
                    }
                )
                chapters_meta.append(
                    {
                        "id": cid,
                        "tagZh": tag_zh,
                        "tagJa": tag_ja,
                        "titleZh": c_title_zh,
                        "titleJa": c_title_ja,
                        "lines": len(parser.items),
                        "imgs": img_count,
                    }
                )
                total_chapters += 1
                total_lines += len(parser.items)

            book_obj = {
                "id": book_id,
                "cat": cat_key,
                "catLabel": cat_label,
                "code": code,
                "titleZh": title_zh,
                "titleJa": title_ja,
                "cover": f"img/{cover_file}" if cover_file else "",
                "cast": book_cast,
                "plates": book_plates,
                "chapters": chapters_payload,
            }
            (books_dir / f"{book_id}.json").write_text(
                json.dumps(book_obj, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

            index_books.append(
                {
                    "id": book_id,
                    "cat": cat_key,
                    "catLabel": cat_label,
                    "code": code,
                    "titleZh": title_zh,
                    "titleJa": title_ja,
                    "cover": f"img/{cover_file}" if cover_file else "",
                    "chapterCount": len(chapters_meta),
                    "chapters": chapters_meta,
                }
            )

    print(
        f"[terra] 正文提取完成：{len(index_books)} 卷 · {total_chapters} 节 · {total_lines} 条对白/旁白"
    )
    print(f"[terra] 跨卷去重后待压缩图片：{len(pending_images)} 张，开始多线程 WebP 压缩……")

    tasks = [
        (h, raw, max_w, img_dir / f"{h}.webp") for h, (raw, max_w) in pending_images.items()
    ]
    total_img_bytes = 0
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(4, os.cpu_count() or 4)) as ex:
        for _, sz in ex.map(convert_to_webp, tasks):
            total_img_bytes += sz
            done += 1
            if done % 500 == 0 or done == len(tasks):
                print(f"[terra] 图片压缩进度：{done} / {len(tasks)}")

    index_payload = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "totalBooks": len(index_books),
        "totalChapters": total_chapters,
        "totalImages": len(pending_images),
        "books": index_books,
    }
    (OUT_ROOT / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    (OUT_ROOT / "cast.json").write_text(
        json.dumps(global_cast, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    books_bytes = sum(p.stat().st_size for p in books_dir.glob("*.json"))
    idx_bytes = (OUT_ROOT / "index.json").stat().st_size
    cast_bytes = (OUT_ROOT / "cast.json").stat().st_size
    total_mb = (books_bytes + idx_bytes + cast_bytes + total_img_bytes) / 1024 / 1024
    print(
        f"[terra] 全部完成！\n"
        f"  index.json : {idx_bytes / 1024:.1f} KB\n"
        f"  cast.json  : {cast_bytes / 1024:.1f} KB ({len(global_cast)} 个中/日角色名映射)\n"
        f"  books/*.json: {books_bytes / 1024 / 1024:.2f} MB ({len(index_books)} 卷)\n"
        f"  img/*.webp  : {total_img_bytes / 1024 / 1024:.2f} MB ({len(pending_images)} 张去重图片含透明立绘)\n"
        f"  总体积      : {total_mb:.2f} MB → {OUT_ROOT}"
    )


if __name__ == "__main__":
    main()
