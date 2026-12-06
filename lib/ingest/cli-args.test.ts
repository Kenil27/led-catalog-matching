import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseIngestCliArgs } from "@/lib/ingest/cli-args";

describe("parseIngestCliArgs", () => {
  it("parses --pdf with filename in catalog dir", () => {
    const opts = parseIngestCliArgs(["--pdf", "Ceiling Lights 2026.pdf"]);
    expect(opts.pdfPath).toBe(
      path.join(path.resolve("./data/catalogs"), "Ceiling Lights 2026.pdf"),
    );
  });

  it("parses --pdf=/absolute/path.pdf", () => {
    const opts = parseIngestCliArgs(["--pdf=/tmp/sample.pdf"]);
    expect(opts.pdfPath).toBe("/tmp/sample.pdf");
  });
});
