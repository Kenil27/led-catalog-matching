import type { Box2d, SpreadReading } from "@/lib/ingest/templates/radiant-la-shine/vision";

/** Image-only catalogs read by Gemini vision: Radiant spreads (La Shine, De Retro) and Sambhav Lights pages. */
export const LA_SHINE_FILE_PATTERN = /(?:la[\s_-]*shine|de[\s_-]*retro|sambhav)/i;

export const SAMBHAV_FILE_PATTERN = /sambhav/i;

export const SAMBHAV_PROMPT = `This image is one page of the Sambhav Lights catalog.
products: every lamp with a printed caption block (code, material, finish/colour, size, price).
Codes look like "9865", "6858/1D", "SL1101/450 BK", "SL6744/1". Copy code, material, colour, size and price exactly as printed.
box_2d must tightly cover the plain-background studio photo of that lamp, not its caption.
rooms: every interior/room photograph. box_2d covers the whole room photo.
If the main lamp in the room is one of the captioned products on this page, set code to that product's code; otherwise omit code.
Cover, index and contact pages: return empty arrays.
box_2d is [ymin, xmin, ymax, xmax] on a 0-1000 scale.`;

/** The Sambhav font draws "1" like "I": "SLI031" / "39308/IB" / "SL6745-DI50" → "SL1031" / "39308/1B" / "SL6745-D150". */
export function fixSambhavCode(code: string): string {
  return code.replace(/I(?=\d)|(?<=[\d/-])I/g, "1");
}

/** Fix Sambhav codes and drop code-less captions (the cover lists "wall light", "chandelier", …). */
export function fixSambhavReading(reading: SpreadReading): SpreadReading {
  const fix = (code: string | undefined) => (code ? fixSambhavCode(code) : code);
  return {
    products: reading.products
      .map((p) => ({ ...p, code: fixSambhavCode(p.code) }))
      .filter((p) => /\d/.test(p.code)),
    rooms: reading.rooms.map((r) => ({ ...r, code: fix(r.code) })),
  };
}

/** "6-445-16 x G9" / "6-445-16×G9" → "6-445-16xg9" so codes compare across catalogs. */
export function normalizeModelCode(code: string): string {
  return code.toLowerCase().replace(/[×*]/g, "x").replace(/\s+/g, "");
}

/** Gemini box (0–1000, y-first) → pixel crop, padded and clamped to the image. */
export function boxToCrop(
  box: Box2d,
  width: number,
  height: number,
  padRatio = 0.02,
): { left: number; top: number; width: number; height: number } {
  const [ymin, xmin, ymax, xmax] = box;
  const padX = width * padRatio;
  const padY = height * padRatio;
  const left = Math.max(0, Math.floor((xmin / 1000) * width - padX));
  const top = Math.max(0, Math.floor((ymin / 1000) * height - padY));
  const right = Math.min(width, Math.ceil((xmax / 1000) * width + padX));
  const bottom = Math.min(height, Math.ceil((ymax / 1000) * height + padY));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
