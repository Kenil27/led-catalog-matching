import { describe, expect, it } from "vitest";
import { parsePhilominaSpecBlocks } from "@/lib/ingest/templates/philomina-2026/parser";
import type { RawTextLine } from "@/lib/ingest/core/types";

function line(text: string, y: number): RawTextLine {
  return { text, bbox: [0, y, 100, y + 10] };
}

describe("parsePhilominaSpecBlocks", () => {
  it("parses grid-style product codes", () => {
    const lines = [
      line("Gold+Clear", 40),
      line("7-089-12xE14", 50),
      line("Ø 800 x 260", 60),
      line("`42500", 70),
    ];
    const blocks = parsePhilominaSpecBlocks(lines, lines.map((l) => l.text).join("\n"));
    expect(blocks).toHaveLength(1);
    expect(blocks[0].itemNo).toBe("7-089-12xE14");
    expect(blocks[0].finish).toBe("Gold+Clear");
    expect(blocks[0].dimensions).toContain("800");
  });
});