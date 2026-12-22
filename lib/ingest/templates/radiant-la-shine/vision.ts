import fs from "node:fs/promises";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { appConfig } from "@/lib/config";

/** [ymin, xmin, ymax, xmax] on a 0–1000 scale, as Gemini returns it. */
export type Box2d = [number, number, number, number];

export type SpreadProduct = {
  code: string;
  material?: string;
  colour?: string;
  size?: string;
  price?: string;
  lamp?: string;
  power?: string;
  box_2d: Box2d;
};

export type SpreadRoom = {
  box_2d: Box2d;
  /** Code of the lamp shown in the room, if it is captioned on this spread. */
  code?: string;
};

export type SpreadReading = {
  products: SpreadProduct[];
  rooms: SpreadRoom[];
};

function visionModel(fallback = "gemini-3.5-flash-lite"): string {
  return process.env.CATALOG_VISION_MODEL ?? fallback;
}

const box = { type: Type.ARRAY, items: { type: Type.INTEGER } };
const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    products: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING },
          material: { type: Type.STRING },
          colour: { type: Type.STRING },
          size: { type: Type.STRING },
          price: { type: Type.STRING },
          lamp: { type: Type.STRING },
          power: { type: Type.STRING },
          box_2d: box,
        },
        required: ["code", "box_2d"],
      },
    },
    rooms: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { box_2d: box, code: { type: Type.STRING } },
        required: ["box_2d"],
      },
    },
  },
  required: ["products", "rooms"],
};

const PROMPT = `This image is a two-page spread from a lighting catalog (left page + right page).
products: every lamp photo that has a printed caption. Codes look like "6-445-16xG9" or "3-217-2xE14".
Copy code, Material, Colour and Size exactly as printed. box_2d must tightly cover the lamp photo only, not its caption.
rooms: every interior/room photograph (usually filling one half). box_2d covers the whole room photo.
If the main lamp in the room is one of the captioned products on this spread, set code to that product's code; otherwise omit code.
Cover, index and contact pages: return empty arrays.
box_2d is [ymin, xmin, ymax, xmax] on a 0-1000 scale.`;

function validBox(value: unknown): value is Box2d {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((n) => typeof n === "number" && n >= 0 && n <= 1000) &&
    value[2] > value[0] &&
    value[3] > value[1]
  );
}

export function sanitizeReading(raw: unknown): SpreadReading {
  const data = (raw ?? {}) as { products?: unknown[]; rooms?: unknown[] };
  const products = (data.products ?? []).flatMap((item) => {
    const p = item as Partial<SpreadProduct>;
    const code = p.code?.replace(/\s+/g, "").trim();
    return code && validBox(p.box_2d) ? [{ ...p, code, box_2d: p.box_2d } as SpreadProduct] : [];
  });
  const rooms = (data.rooms ?? []).flatMap((item) => {
    const r = item as Partial<SpreadRoom>;
    const code = r.code?.replace(/\s+/g, "").trim() || undefined;
    return validBox(r.box_2d) ? [{ box_2d: r.box_2d, ...(code ? { code } : {}) }] : [];
  });
  return { products, rooms };
}

const MAX_FIELD_LENGTH = 100;
/** Leaked reasoning tends to switch script mid-string (e.g. "17 INCH塑造 shape standard…"). */
const FOREIGN_SCRIPT = /[\u0400-\u04ff\u0600-\u06ff\u3000-\u9fff\uac00-\ud7af]/;

function textFields(reading: SpreadReading): string[] {
  return [
    ...reading.products.flatMap((p) => [p.code, p.material, p.colour, p.size, p.price, p.lamp, p.power]),
    ...reading.rooms.map((r) => r.code),
  ].filter((value): value is string => typeof value === "string");
}

/** Gemini occasionally loops or leaks its reasoning into a field; such readings are re-read. */
export function isCorruptReading(reading: SpreadReading): boolean {
  return textFields(reading).some((value) => value.length > MAX_FIELD_LENGTH || FOREIGN_SCRIPT.test(value));
}

function clip(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const cut = value.search(FOREIGN_SCRIPT);
  return (cut >= 0 ? value.slice(0, cut) : value).slice(0, MAX_FIELD_LENGTH).trim() || undefined;
}

/** Last resort after repeated corrupt reads: keep the leading, sane part of each field. */
export function clipReading(reading: SpreadReading): SpreadReading {
  return {
    products: reading.products.flatMap((p) => {
      const code = clip(p.code);
      return code
        ? [{ ...p, code, material: clip(p.material), colour: clip(p.colour), size: clip(p.size), price: clip(p.price), lamp: clip(p.lamp), power: clip(p.power) }]
        : [];
    }),
    rooms: reading.rooms.map((r) => ({ box_2d: r.box_2d, ...(clip(r.code) ? { code: clip(r.code) } : {}) })),
  };
}

let client: GoogleGenAI | undefined;

/** Daily Gemini caps (e.g. free tier) cannot be fixed by short retries — fail fast instead. */
export function isDailyVisionQuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /per day|PerDay|GenerateRequestsPerDay/i.test(message);
}

function isRetryableVisionError(message: string): boolean {
  if (isDailyVisionQuotaError(message)) return false;
  return /429|RESOURCE_EXHAUSTED|unavailable|500|503|deadline|timeout|abort|fetch failed/i.test(message);
}

export async function readSpread(image: Buffer, prompt = PROMPT, model?: string): Promise<SpreadReading> {
  client ??= new GoogleGenAI({ apiKey: appConfig.geminiApiKey });
  let lastError: unknown;
  let corrupt: SpreadReading | undefined;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const response = await client.models.generateContent({
        model: visionModel(model),
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: "image/jpeg", data: image.toString("base64") } }, { text: prompt }],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: SCHEMA,
          temperature: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          httpOptions: { timeout: 120_000 },
        },
      });
      let reading: SpreadReading;
      try {
        reading = sanitizeReading(JSON.parse(response.text ?? "{}"));
      } catch {
        continue; // truncated / runaway JSON: ask again
      }
      if (!isCorruptReading(reading)) return reading;
      corrupt = reading;
      if (attempt >= 2) break;
      continue;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!isRetryableVisionError(message)) break;
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
    }
  }
  if (corrupt) {
    console.warn("vision reading still corrupt after retries; keeping the clipped fields");
    return clipReading(corrupt);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? "vision read failed"));
}

/** Cached per spread so re-ingest is free and readings can be hand-corrected. */
export async function readSpreadCached(
  image: Buffer,
  cacheFile: string,
  prompt = PROMPT,
  model?: string,
): Promise<SpreadReading> {
  try {
    const cached = sanitizeReading(JSON.parse(await fs.readFile(cacheFile, "utf8")));
    if (!isCorruptReading(cached)) return cached;
  } catch {
    // not cached yet
  }
  const reading = await readSpread(image, prompt, model);
  await fs.writeFile(cacheFile, JSON.stringify(reading, null, 2));
  return reading;
}
