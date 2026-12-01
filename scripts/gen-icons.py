#!/usr/bin/env python3
"""
生成「书海沉浮」的粉色应用图标与 iOS 启动图。

设计：低饱和粉底 + 翻开的两页书 + 一条水波（呼应「沉浮」）。
- icon-180 / 192 / 512：内容占中心约 80%，系统加圆角不裁字
- icon-maskable-512：内容再缩到中心 72% 并留安全边距，适配 Android maskable 裁切
- 启动图：纯背景色 + 居中小 logo，背景与 manifest background_color (#FFF6F8) 一致以免启动白闪

所有产物写到 public/icons/。
"""
import os
import math
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'icons'
)
FONT_BOLD = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'

BG = (255, 246, 248, 255)          # #FFF6F8 manifest background_color
PINK_LIGHT = (227, 169, 184)       # #E3A9B8
PINK_MID = (215, 144, 159)         # #D7909F
PINK_DEEP = (156, 90, 108)         # #9C5A6C
CREAM = (255, 251, 252, 255)

SS = 4  # 超采样倍数，先大后缩，得到平滑边缘


def rounded_gradient(size: int) -> Image.Image:
    """粉色对角渐变底（方形，系统负责圆角）。"""
    small = Image.new('RGB', (size // SS, size // SS))
    w, h = small.size
    px = small.load()
    for y in range(h):
        for x in range(w):
            t = (x / max(1, w - 1) + y / max(1, h - 1)) / 2.0
            c0, c1 = (251, 228, 234), (231, 176, 192)
            px[x, y] = (
                int(c0[0] + (c1[0] - c0[0]) * t),
                int(c0[1] + (c1[1] - c0[1]) * t),
                int(c0[2] + (c1[2] - c0[2]) * t),
            )
    return small.resize((size, size), Image.LANCZOS).convert('RGBA')


def draw_book_mark(img: Image.Image, cx: float, cy: float, scale: float) -> None:
    """
    在 (cx, cy) 画一个「摊开的书」。scale = 1 时书宽约占画布 60%。
    形状用多边形近似，避免依赖字体渲染的差异。
    """
    d = ImageDraw.Draw(img, 'RGBA')
    half_w = 0.30 * img.width * scale
    half_h = 0.20 * img.width * scale
    spine = 0.035 * img.width * scale

    left = [
        (cx - spine, cy - half_h),
        (cx - half_w, cy - half_h - 0.052 * img.width * scale),
        (cx - half_w, cy + half_h - 0.030 * img.width * scale),
        (cx - spine, cy + half_h),
    ]
    right = [
        (cx + spine, cy - half_h),
        (cx + half_w, cy - half_h - 0.052 * img.width * scale),
        (cx + half_w, cy + half_h - 0.030 * img.width * scale),
        (cx + spine, cy + half_h),
    ]

    d.polygon(left, fill=CREAM)
    d.polygon(right, fill=(255, 255, 255, 235))

    # 页面横线（左页 3 条、右页 3 条），营造「字」的暗示
    line_w = max(2, int(0.008 * img.width * scale))
    for i in range(3):
        yy = cy - half_h * 0.45 + i * half_h * 0.45
        d.line(
            [(cx - half_w * 0.86, yy - 0.012 * img.width * scale),
             (cx - spine - half_w * 0.10, yy + 0.004 * img.width * scale)],
            fill=(215, 144, 159, 190), width=line_w
        )
        d.line(
            [(cx + spine + half_w * 0.10, yy + 0.004 * img.width * scale),
             (cx + half_w * 0.86, yy - 0.012 * img.width * scale)],
            fill=(215, 144, 159, 190), width=line_w
        )

    # 书脊
    d.polygon(
        [(cx - spine, cy - half_h), (cx + spine, cy - half_h),
         (cx + spine, cy + half_h), (cx - spine, cy + half_h)],
        fill=PINK_DEEP
    )

    # 「沉浮」的波浪：书下方两道弧
    wave_y = cy + half_h + 0.085 * img.width * scale
    for k, alpha in ((0, 210), (1, 150)):
        amp = 0.026 * img.width * scale
        y0 = wave_y + k * 0.045 * img.width * scale
        pts = []
        steps = 60
        span = 0.34 * img.width * scale
        for i in range(steps + 1):
            t = i / steps
            x = cx - span + 2 * span * t
            y = y0 - amp * math.sin(t * math.pi * 2.2 + k * 1.4)
            pts.append((x, y))
        d.line(pts, fill=(255, 255, 255, alpha), width=max(3, int(0.011 * img.width * scale)), joint='curve')


def make_icon(size: int, scale: float, rounded_corners: bool = False) -> Image.Image:
    big = size * SS
    img = rounded_gradient(big)
    if rounded_corners:
        mask = Image.new('L', (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.22), fill=255)
        img.putalpha(mask)
    draw_book_mark(img, big / 2, big * 0.46, scale)
    return img.resize((size, size), Image.LANCZOS)


def make_startup(w: int, h: int) -> Image.Image:
    """启动图：纯背景 + 居中 logo（iOS 会整屏拉伸，故不必按设备像素精确排版）。"""
    img = Image.new('RGBA', (w, h), BG)
    # 居中标 + 应用名，尺寸按屏宽换算，保证各机型观感一致
    logo = make_icon(int(min(w, h) * 0.34), 1.0, rounded_corners=True)
    img.alpha_composite(logo, (int((w - logo.width) / 2), int(h * 0.36)))

    title = '书海沉浮'
    fsize = int(min(w, h) * 0.058)
    try:
        font = ImageFont.truetype(FONT_BOLD, fsize, index=2)  # index 2 = SC
    except Exception:
        font = ImageFont.truetype(FONT_BOLD, fsize)
    d = ImageDraw.Draw(img)
    bbox = d.textbbox((0, 0), title, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(
        ((w - tw) / 2 - bbox[0], h * 0.36 + logo.height + min(w, h) * 0.045 - bbox[1]),
        title, font=font, fill=PINK_DEEP
    )
    return img


def main() -> None:
    os.makedirs(OUT, exist_ok=True)

    # iOS 主屏图标：180，不透明，内容收在中心约 80%
    make_icon(180, 0.86).convert('RGB').save(os.path.join(OUT, 'icon-180.png'), 'PNG', optimize=True)
    make_icon(192, 0.86).convert('RGB').save(os.path.join(OUT, 'icon-192.png'), 'PNG', optimize=True)
    make_icon(512, 0.86).convert('RGB').save(os.path.join(OUT, 'icon-512.png'), 'PNG', optimize=True)

    # maskable：内容缩到约 72%，四周留安全边距（≥20%）
    maskable = Image.new('RGBA', (512 * SS, 512 * SS), (251, 228, 234, 255))
    draw_book_mark(maskable, 512 * SS / 2, 512 * SS * 0.46, 0.86 * 0.84)
    maskable.resize((512, 512), Image.LANCZOS).convert('RGB').save(
        os.path.join(OUT, 'icon-maskable-512.png'), 'PNG', optimize=True
    )

    # iOS 启动图（尺寸与 index.html 里的 media 查询一一对应）
    for w, h in [
        (1290, 2796), (1179, 2556), (1284, 2778), (1170, 2532),
        (1125, 2436), (828, 1792), (750, 1334),
    ]:
        make_startup(w, h).convert('RGB').save(
            os.path.join(OUT, f'startup-{w}x{h}.png'), 'PNG', optimize=True
        )

    for f in sorted(os.listdir(OUT)):
        p = os.path.join(OUT, f)
        print(f'{f:28s} {os.path.getsize(p)/1024:7.1f} KB')


if __name__ == '__main__':
    main()
