import type { ProductCategory } from "@/lib/ingest/core/types";

/** Beluga Ceiling / Hanging Lights. The older "BELUGA BLACK TABLE LAMP" stays on visual-catalog. */
export const BELUGA_2026_FILE_PATTERN = /beluga\s+(ceiling|hanging)\s+lights/i;

export function belugaCategory(fileName: string): ProductCategory {
  // Hanging pendants are grouped with chandeliers, as in the Philomina price list.
  return /ceiling/i.test(fileName) ? "ceiling" : "chandelier";
}

/** "BL 8015 A" / "cd4672/1a amber" → "BL8015A" / "CD4672/1A AMBER" (collapse spacing, upper-case). */
export function normalizeBelugaCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/^MODEL\s*NO\.?\s*:?\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/^([A-Z]+)\s+(?=\d)/, "$1")
    .trim();
}

/** "₹ 13300" / "Rs. 13,300" → "₹13300"; leaves multi-size strings ("₹1600 / ₹2100") intact. */
export function normalizeBelugaPrice(price: string | undefined): string | undefined {
  const value = price?.replace(/\bRs\.?\s*/gi, "₹").replace(/₹\s+/g, "₹").replace(/,/g, "").trim();
  return value || undefined;
}

/** flash-lite drops price/power on the hanging pages; 3.6-flash reads them reliably. */
export const BELUGA_VISION_MODEL = "gemini-3.6-flash";

export const BELUGA_PROMPT = `This image is one page of the Beluga lighting catalog.
Each product page shows ONE lamp: a "MODEL NO." caption with specs (finish, size, source/lamp, power, colour temperature, price),
a studio photo of the lamp on a plain background, and usually an interior/room photo showing the same lamp.
products: one entry per MODEL NO. on the page. Copy code exactly as printed (e.g. "7954-1", "CD4672/1A AMBER", "BL8015A").
colour = the FINISH / BODY FINISH text. size = SIZE text (if several sizes, join them with " | ").
lamp = SOURCE text (e.g. "E27*1", "LED"). power = POWER / LED POWER (join multiple with " | ").
price = PRICE exactly as printed with ₹ (join multiple with " | "); on hanging-light pages it is the large "₹ 40000" figure in the coloured block under the studio photo, so never leave it out.
Always fill lamp and power when SOURCE / POWER rows exist. material = LED COLOUR / COLOUR TEMP if present.
box_2d must tightly cover the studio photo of the lamp only (not the room photo, not the text).
rooms: the interior/room photograph. box_2d covers the whole room photo. Set code to the model number of the lamp it shows.
Cover and terms & conditions pages: return empty arrays.
box_2d is [ymin, xmin, ymax, xmax] on a 0-1000 scale.`;
