"""Generates Mimir's toolbar icons (public/icons/<theme>-<size>.png) from the M Rune mark.

The mark is Mannaz, the Norse rune for "M": two upright staves crossed at the head,
on a rounded square. The source drawing is assets/logo-concepts/b-rune.svg (128x128).

  default theme: blue rune on a near-black tile (the master logo)
  other themes:  the theme colour as the tile, with a white rune, or a near-black one
                 where white wouldn't reach 3:1 contrast (yellow, white)

Run: python scripts/make-icons.py   (needs Pillow)
Keep THEMES in step with THEME_COLORS in src/lib/theme.ts.
"""

from pathlib import Path

from PIL import Image, ImageDraw

THEMES = {
    "default": "#4287f5",
    "red": "#A4262C",
    "orange": "#CA5010",
    "darkblue": "#40587C",
    "green": "#407855",
    "purple": "#8764B8",
    "teal": "#038387",
    "yellow": "#CEA230",
    "white": "#ffffff",
    "black": "#000000",
}
SIZES = [16, 32, 48, 128]
MASTER_TILE = "#111827"
MASTER_RUNE = "#5995f6"
DARK_RUNE = "#111111"
SUPERSAMPLE = 8

# Pro theme packs (src/lib/appearance.ts): each has its own mark, used unless the member
# picks a custom colour. Classic uses the theme-colour icons above.
PACK_ICONS = {
    "midnight": ("#1c2541", "#9db8ff"),   # navy tile, starlight rune
    "forest": ("#1f3a2a", "#8fdca6"),     # pine tile, fern rune
    "nord": ("#4c566a", "#88c0d0"),       # slate tile, frost rune
    "parchment": ("#8a5a2b", "#fbf2e2"),  # leather tile, cream rune
}

# Rune geometry on the 128 grid (matches b-rune.svg).
STAVES = [((40, 26), (40, 102)), ((88, 26), (88, 102)), ((40, 26), (88, 64)), ((88, 26), (40, 64))]
RADIUS = 28


def rgb(hex_: str) -> tuple[int, int, int]:
    h = hex_.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def luminance(hex_: str) -> float:
    def ch(v: int) -> float:
        c = v / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb(hex_)
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a: str, b: str) -> float:
    hi, lo = sorted([luminance(a), luminance(b)], reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def colours(theme: str) -> tuple[str, str]:
    if theme == "default":
        return MASTER_TILE, MASTER_RUNE
    tile = THEMES[theme]
    return tile, ("#ffffff" if contrast(tile, "#ffffff") >= 3 else DARK_RUNE)


def stroke_for(size: int) -> float:
    """Stroke width on the 128 grid: thicker at small sizes so the rune survives 16 px."""
    return {16: 17, 32: 14}.get(size, 12)


def render(theme: str, size: int) -> Image.Image:
    return render_colours(*colours(theme), size)


def render_colours(tile: str, rune: str, size: int) -> Image.Image:
    big = size * SUPERSAMPLE
    k = big / 128
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=RADIUS * k, fill=tile)
    width = stroke_for(size) * k
    for (x1, y1), (x2, y2) in STAVES:
        draw.line((x1 * k, y1 * k, x2 * k, y2 * k), fill=rune, width=round(width))
        for x, y in ((x1, y1), (x2, y2)):  # round caps and joins
            r = width / 2
            draw.ellipse((x * k - r, y * k - r, x * k + r, y * k + r), fill=rune)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    out = Path(__file__).resolve().parent.parent / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for theme in THEMES:
        for size in SIZES:
            render(theme, size).save(out / f"{theme}-{size}.png", optimize=True)
    for pack, (tile, rune) in PACK_ICONS.items():
        for size in SIZES:
            render_colours(tile, rune, size).save(out / f"pack-{pack}-{size}.png", optimize=True)
    print(f"Wrote {(len(THEMES) + len(PACK_ICONS)) * len(SIZES)} icons to {out}")


if __name__ == "__main__":
    main()
