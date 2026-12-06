/** PDFs with product photos but no reliable text layer (e.g. flattened Corel exports). */
export const VISUAL_CATALOG_FILE_PATTERN =
  /beluga|table\s+lamp|visual\s+catalog|nl\s*edition/i;

export const VISUAL_CATALOG_RULES = {
  minPixelEdge: 280,
  minBytes: 20_000,
  maxAspectRatio: 6,
  renderFallbackDpi: 150,
};
