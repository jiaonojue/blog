#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
动漫封面转码 —— raw/anime/covers/ 里的原始图 → public/images/anime/{id}.webp。

【为什么单独一个脚本】
  年表管道（build-items.mjs）只负责下载原始封面到 raw/anime/covers/，
  转码交给这里：300×450（2:3）cover-fit 裁切 + WebP，单张压到 80KB 以内。
  和 optimize-images.py 分开，是因为年表封面是"按 id 批量"处理，
  不是一张一个任务的清单模式。

【怎么用】
  1. build-items.mjs / apply-patch.mjs 跑完后，raw/anime/covers/ 里会有原始图
  2. 运行：npm run anime:covers
  3. 处理好的图出现在 public/images/anime/，items 的 cover 路径即可生效

【压缩策略】
  质量从 82 往下试（每次 -6），直到 ≤80KB 或到 40 为止。
  还压不到 80KB 就保留 40 档的结果——绝大多数封面 82 档就达标。

【依赖】py -m pip install pillow
"""

from __future__ import annotations

import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("[封面] 缺少 Pillow。请运行：py -m pip install pillow")
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent.parent
COVERS = ROOT / "raw" / "anime" / "covers"
OUT = ROOT / "public" / "images" / "anime"

WIDTH, HEIGHT = 300, 450
MAX_KB = 80


def convert(src: Path, dst: Path) -> None:
    with Image.open(src) as im:
        # 动图取第一帧；RGBA 先铺白底再转（半透明 PNG 直接转会发黑）
        if getattr(im, "is_animated", False):
            im.seek(0)
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        im = bg.convert("RGB")

        # cover-fit：等比放大到盖住目标框，居中裁掉多余部分
        ratio = max(WIDTH / im.width, HEIGHT / im.height)
        resized = im.resize(
            (round(im.width * ratio), round(im.height * ratio)), Image.LANCZOS
        )
        left = (resized.width - WIDTH) // 2
        top = (resized.height - HEIGHT) // 2
        canvas = resized.crop((left, top, left + WIDTH, top + HEIGHT))

        quality = 82
        while quality >= 40:
            canvas.save(dst, "WEBP", quality=quality, method=6)
            if dst.stat().st_size <= MAX_KB * 1024:
                break
            quality -= 6


def main() -> None:
    if not COVERS.exists():
        print("[封面] raw/anime/covers/ 不存在，先跑 build-items / apply-patch 下载封面")
        return
    OUT.mkdir(parents=True, exist_ok=True)

    sources = sorted(p for p in COVERS.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
    if not sources:
        print("[封面] covers/ 里没有待处理的图")
        return

    done = skipped = over = 0
    for src in sources:
        stem = src.stem
        # 已存在的 webp 原图直接改名复制（不想重压缩二次损画质）
        if src.suffix.lower() == ".webp":
            dst = OUT / f"{stem}.webp"
            if src.stat().st_size <= MAX_KB * 1024:
                dst.write_bytes(src.read_bytes())
                done += 1
            else:
                convert(src, dst)
                done += 1
            continue

        dst = OUT / f"{stem}.webp"
        if dst.exists():
            skipped += 1
            continue
        try:
            convert(src, dst)
            if dst.stat().st_size > MAX_KB * 1024:
                over += 1
                print(f"  ! {stem}.webp 超过 {MAX_KB}KB（{dst.stat().st_size // 1024}KB），仍已输出")
            done += 1
        except Exception as err:  # noqa: BLE001 —— 单张失败不拖垮整批
            print(f"  ! 处理失败 {src.name}：{err}")

    print(f"[封面] 完成：新处理 {done}，跳过已有 {skipped}，超限 {over}")
    print("[封面] 输出目录：public/images/anime/")


if __name__ == "__main__":
    main()
