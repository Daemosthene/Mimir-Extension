// Draws Mimir's M Rune mark in any colours (for a Pro custom accent). Same geometry as
// scripts/make-icons.py, which renders the fixed PNGs for the preset theme colours.
import type { ThemePalette } from "./theme";

const STAVES: ReadonlyArray<[number, number, number, number]> = [
  [40, 26, 40, 102], [88, 26, 88, 102], [40, 26, 88, 64], [88, 26, 40, 64]
];
const RADIUS = 28;

/** Stroke width on the 128 grid: thicker at small sizes so the rune survives 16 px. */
const strokeFor = (size: number) => (size <= 16 ? 17 : size <= 32 ? 14 : 12);

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function drawRune(ctx: Ctx, size: number, tile: string, rune: string): void {
  const k = size / 128;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = tile;
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, RADIUS * k);
  ctx.fill();
  ctx.strokeStyle = rune;
  ctx.lineWidth = strokeFor(size) * k;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [x1, y1, x2, y2] of STAVES) {
    ctx.beginPath();
    ctx.moveTo(x1 * k, y1 * k);
    ctx.lineTo(x2 * k, y2 * k);
    ctx.stroke();
  }
}

/** Tile in the accent's button colour, rune in its text-on-button colour. */
export const runeColours = (p: ThemePalette) => ({ tile: p.fill, rune: p.onFill });

/** Toolbar icon images (for chrome.action.setIcon), drawn off-screen. */
export function runeImageData(palette: ThemePalette, sizes = [16, 32, 48]): Record<number, ImageData> {
  const { tile, rune } = runeColours(palette);
  const out: Record<number, ImageData> = {};
  for (const size of sizes) {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    drawRune(ctx, size, tile, rune);
    out[size] = ctx.getImageData(0, 0, size, size);
  }
  return out;
}

/** A data: URL of the mark, for <img> logos on extension pages. */
export function runeDataUrl(palette: ThemePalette, size = 96): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const { tile, rune } = runeColours(palette);
  drawRune(ctx, size, tile, rune);
  return canvas.toDataURL("image/png");
}
