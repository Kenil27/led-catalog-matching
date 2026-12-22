import type { Box2d } from "@/lib/ingest/templates/radiant-la-shine/vision";

export const LA_SHINE_FILE_PATTERN = /la[\s_-]*shine/i;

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
