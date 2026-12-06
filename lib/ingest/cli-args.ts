import path from "node:path";
import { appConfig } from "@/lib/config";

export type IngestCliOptions = {
  /** Absolute path to one PDF, or all PDFs in CATALOG_PDF_DIR when unset. */
  pdfPath?: string;
};

export function parseIngestCliArgs(argv: string[]): IngestCliOptions {
  const options: IngestCliOptions = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--pdf" && argv[i + 1]) {
      options.pdfPath = resolvePdfArg(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--pdf=")) {
      options.pdfPath = resolvePdfArg(arg.slice("--pdf=".length));
    }
  }
  return options;
}

function resolvePdfArg(value: string): string {
  const trimmed = value.trim();
  if (path.isAbsolute(trimmed)) return trimmed;
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    return path.resolve(process.cwd(), trimmed);
  }
  const fileName = trimmed.toLowerCase().endsWith(".pdf") ? trimmed : `${trimmed}.pdf`;
  return path.join(path.resolve(appConfig.catalogPdfDir), fileName);
}
