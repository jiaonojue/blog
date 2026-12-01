"""按既定构图重裁 FAB 头像，输出 80x80 与 160x160 的圆形 WebP。

原图放在 tmp/avatars-src/（由 scripts/fetch-avatar-src.py 下载）。
裁切参数是"人脸中心 + 边长"的相对值，跟着原图走，与分辨率无关：

    x, y  人脸中心在图片里的相对位置（0~1）
    s     正方形边长 / 图片宽度

用法：py scripts/recoat-avatars.py
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tmp" / "avatars-src"
DEST = ROOT / "public" / "art" / "girls"

# 15 张里构图被切边的 8 张；其余 7 张（k1/c06/c07/d05/k06/l02/o02）保持原样
CROPS = {
    "p4": (0.45, 0.30, 0.52),
    "p5": (0.45, 0.30, 0.52),
    "l6": (0.42, 0.45, 0.78),
    "c01": (0.50, 0.29, 0.30),
    "d07": (0.12, 0.20, 0.32),
    "k04": (0.60, 0.30, 0.38),
    "k09": (0.48, 0.31, 0.46),
    "o04": (0.38, 0.26, 0.38),
}


def load(name: str) -> Image.Image:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        p = SRC / f"{name}{ext}"
        if p.exists():
            return Image.open(p).convert("RGBA")
    raise FileNotFoundError(f"缺原图：{name}")


def circle_mask(size: int) -> Image.Image:
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def main() -> int:
    DEST.mkdir(parents=True, exist_ok=True)
    for name, (x, y, s) in CROPS.items():
        img = load(name)
        side = s * img.width
        left = x * img.width - side / 2
        top = y * img.height - side / 2
        left = max(0, min(left, img.width - side))
        top = max(0, min(top, img.height - side))
        box = (int(left), int(top), int(left + side), int(top + side))

        square = img.crop(box)
        for size, suffix, quality in ((160, "@2x", 92), (80, "", 90)):
            piece = square.resize((size, size), Image.LANCZOS)
            piece.putalpha(circle_mask(size))
            out = DEST / f"girl-{name}{suffix}.webp"
            piece.save(out, "WEBP", quality=quality, method=6)
            print(f"{out.name:22} {size}x{size} {out.stat().st_size / 1024:5.1f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
