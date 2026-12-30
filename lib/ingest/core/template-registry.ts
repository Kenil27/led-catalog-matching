import { beluga2026Template } from "@/lib/ingest/templates/beluga-2026";
import { geoLitingTemplate } from "@/lib/ingest/templates/geo-liting";
import { glitteron2026Template } from "@/lib/ingest/templates/glitteron-2026";
import { philomina2026Template } from "@/lib/ingest/templates/philomina-2026";
import { radiantLaShineTemplate } from "@/lib/ingest/templates/radiant-la-shine";
import { teenbatti2026Template } from "@/lib/ingest/templates/teenbatti-2026";
import { visualCatalogTemplate } from "@/lib/ingest/templates/visual-catalog";
import type { CatalogTemplate } from "@/lib/ingest/core/types";

const TEMPLATES: CatalogTemplate[] = [
  beluga2026Template,
  geoLitingTemplate,
  glitteron2026Template,
  philomina2026Template,
  radiantLaShineTemplate,
  teenbatti2026Template,
  visualCatalogTemplate,
];

export function resolveCatalogTemplate(fileName: string): CatalogTemplate {
  const match = TEMPLATES.find((template) => template.matches(fileName));
  if (!match) {
    throw new Error(
      `No ingest template registered for "${fileName}". Supported: Beluga Ceiling/Hanging, Geo Liting, GlitterOn 2026, Philomina price list, Radiant La Shine / De Retro, Sambhav Lights, Teenbatti, visual/image-only (e.g. Beluga).`,
    );
  }
  return match;
}
