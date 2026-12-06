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

function visionModel(): string {
  return process.env.CATALOG_VISION_MODEL ?? "gemini-3.8-flash";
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

let client: GoogleGenAI | undefined;

export async function readSpread(image: Buffer): Promise<SpreadReading> {
  client ??= new GoogleGenAI({ apiKey: appConfig.geminiApiKey });
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await client.models.generateContent({
        model: visionModel(),
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: "image/jpeg", data: image.toString("base64") } }, { text: PROMPT }],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: SCHEMA,
          temperature: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      return sanitizeReading(JSON.parse(response.text ?? "{}"));
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!/429|RESOURCE_EXHAUSTED|unavailable|500|503|deadline/i.test(message)) break;
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Cached per spread so re-ingest is free and readings can be hand-corrected. */
export async function readSpreadCached(image: Buffer, cacheFile: string): Promise<SpreadReading> {
  try {
    return sanitizeReading(JSON.parse(await fs.readFile(cacheFile, "utf8")));
  } catch {
    const reading = await readSpread(image);
    await fs.writeFile(cacheFile, JSON.stringify(reading, null, 2));
    return reading;
  }
}
