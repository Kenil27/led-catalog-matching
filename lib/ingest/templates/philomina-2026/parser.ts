import type { ProductCategory, RawTextLine, SpecBlock } from "@/lib/ingest/core/types";

const CODE_LINE_RE = /^[567]-\d{3}-/i;
const SKIP_LINE_RE =
  /^(for illustration|all rights|internal circulation|mrp|all sizes|philomina|price list|index|symbolises)/i;
const PRICE_RE = /^`?:?\s*\d[\d,]*$/;
const DIMENSION_RE = /(ø|Ø|\d+\s*x\s*\d|mm\b)/i;

function lineSortKey(line: RawTextLine): number {
  return line.bbox[1] * 10_000 + line.bbox[0];
}

function unionBbox(lines: RawTextLine[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const line of lines) {
    x0 = Math.min(x0, line.bbox[0]);
    y0 = Math.min(y0, line.bbox[1]);
    x1 = Math.max(x1, line.bbox[2]);
    y1 = Math.max(y1, line.bbox[3]);
  }
  if (!Number.isFinite(x0)) return [0, 0, 0, 0];
  return [x0, y0, x1, y1];
}

function normalizeItemNo(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function inferPhilominaCategory(fileName: string, pageText: string): ProductCategory {
  const blob = `${fileName} ${pageText}`.toLowerCase();
  if (/chandelier|hanging|flush|pendant/i.test(blob)) return "chandelier";
  if (/floor/i.test(blob)) return "floor";
  if (/table|desk/i.test(blob)) return "table";
  if (/ceiling/i.test(blob)) return "ceiling";
  return "unknown";
}

export function parsePhilominaSpecBlocks(lines: RawTextLine[], pageText: string): SpecBlock[] {
  const sorted = [...lines].sort((a, b) => lineSortKey(a) - lineSortKey(b));
  const blocks: SpecBlock[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const text = sorted[i].text.trim();
    if (!CODE_LINE_RE.test(text)) continue;

    const specLines: RawTextLine[] = [sorted[i]];
    let finish: string | undefined;
    let dimensions: string | undefined;
    let listPrice: string | undefined;

    for (let j = i - 1; j >= 0; j -= 1) {
      const prev = sorted[j].text.trim();
      if (SKIP_LINE_RE.test(prev) || PRICE_RE.test(prev) || CODE_LINE_RE.test(prev)) continue;
      if (prev.length > 0 && prev.length < 48) {
        finish = prev;
        specLines.push(sorted[j]);
        break;
      }
    }

    for (let j = i + 1; j < sorted.length && j <= i + 4; j += 1) {
      const next = sorted[j].text.trim();
      if (CODE_LINE_RE.test(next)) break;
      if (DIMENSION_RE.test(next)) {
        dimensions = next.replace(/\s+/g, " ");
        specLines.push(sorted[j]);
      } else if (PRICE_RE.test(next) || /^`?\d[\d,]*$/.test(next)) {
        listPrice = next.replace(/[^\d]/g, "");
        specLines.push(sorted[j]);
      }
    }

    blocks.push({
      itemNo: normalizeItemNo(text),
      finish,
      dimensions,
      listPrice,
      extras: [],
      bbox: unionBbox(specLines),
      productCodes: [normalizeItemNo(text)],
    });
  }

  return blocks;
}