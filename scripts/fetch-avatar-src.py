"""按 post id 从 safebooru 拉回原图，存到 tmp/avatars-src/。

用法：py scripts/fetch-avatar-src.py
只处理 CREDITS.md 里能查到 post id 的头像；查不到的跳过并打印出来。
"""
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tmp" / "avatars-src"
OUT.mkdir(parents=True, exist_ok=True)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) avatar-recropper/1.0"

# GIRLS 数组顺序 —— CREDITS 里那 15 行是按这个顺序写的
IDS = [
    ("p4", 7274361),
    ("p5", 7274570),
    ("l6", 6849187),
    ("k1", 6903234),
    ("c01", 7175355),
    ("c06", None),
    ("c07", None),
    ("d05", 3876791),
    ("d07", 6654709),
    ("k04", 3537580),
    ("k06", 153848),
    ("k09", 5141927),
    ("l02", 2977020),
    ("o02", 7264158),
    ("o04", 7292885),
]


def api(post_id: int) -> dict:
    url = f"https://safebooru.org/index.php?page=dapi&s=post&q=index&id={post_id}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=40) as r:
        raw = r.read()
    root = ET.fromstring(raw)
    post = root.find("post")
    if post is None:
        raise RuntimeError("not found")
    return post.attrib


def download(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://safebooru.org/"})
    with urllib.request.urlopen(req, timeout=90) as r:
        dest.write_bytes(r.read())


def main() -> int:
    for name, pid in IDS:
        if pid is None:
            print(f"[skip] {name}: CREDITS 里没有 post id")
            continue
        existing = list(OUT.glob(f"{name}.*"))
        if existing:
            print(f"[have] {name}: {existing[0].name}")
            continue
        try:
            info = api(pid)
            file_url = info.get("file_url") or info.get("sample_url")
            if not file_url:
                print(f"[fail] {name}: 没有 file_url")
                continue
            ext = os.path.splitext(urllib.parse.urlparse(file_url).path)[1] or ".jpg"
            dest = OUT / f"{name}{ext}"
            download(file_url, dest)
            print(f"[ok]   {name}: {info.get('width')}x{info.get('height')} -> {dest.name}")
            time.sleep(1.2)
        except Exception as exc:  # noqa: BLE001
            print(f"[fail] {name}: {exc}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
