import type { ProductCategory } from "@/lib/ingest/core/types";

export const TEENBATTI_FILE_PATTERN = /teenbatti/i;
export const TEENBATTI_MODEL = /^T[A-Z]{2}-\d{2}-\d{3}$/;

export type TeenbattiVariant = {
  model: string;
  finish?: string;
  lamp?: string;
  size?: string;
  material?: string;
  batchNo?: string;
};

export type TeenbattiSpecPage = {
  name?: string;
  variants: TeenbattiVariant[];
};

function value(raw: string | undefined): string | undefined {
  const text = raw?.trim();
  return text && text !== "-" ? text : undefined;
}

/**
 * Spec pages print, per variant: MODEL, FINISH, LAMP, SIZE, MATERIAL, BATCH NO
 * (labels are part of the background image, values are text). Any other text
 * on the page is the product name, e.g. "The Flora Bloom Petal Pendant Light".
 */
export function parseTeenbattiSpecPage(pageText: string): TeenbattiSpecPage | undefined {
  const lines = pageText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const variants: TeenbattiVariant[] = [];
  const nameParts: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!TEENBATTI_MODEL.test(lines[index])) {
      nameParts.push(lines[index]);
      continue;
    }
    const [finish, lamp, size, material, batchNo] = lines.slice(index + 1, index + 6);
    variants.push({
      model: lines[index],
      finish: value(finish),
      lamp: value(lamp),
      size: value(size),
      material: value(material),
      batchNo: value(batchNo),
    });
    index += 5;
  }
  if (variants.length === 0) return undefined;
  const name = nameParts.join(" ").replace(/\s+/g, " ").replace(/- /g, "-").trim();
  return { name: name || undefined, variants };
}

/** Unique non-empty values joined, so colour variants read "WHITE / BLACK". */
export function joinVariantValues(values: Array<string | undefined>): string | undefined {
  const unique = [...new Set(values.filter((item): item is string => Boolean(item)))];
  return unique.length ? unique.join(" / ") : undefined;
}

/** Model prefix: THL hanging, TDL linear, TCL ceiling, TCH chandelier, TWL wall, TSL table, TFL floor. */
export function teenbattiCategory(model: string): ProductCategory {
  const prefix = model.slice(0, 3);
  if (prefix === "TFL") return "floor";
  if (prefix === "TSL") return "table";
  if (prefix === "TCL") return "ceiling";
  if (prefix === "TCH") return "chandelier";
  return "unknown";
}
