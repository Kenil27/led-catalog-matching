import {
  ensureCatalogLoaded,
  getCatalogImage,
  getCatalogImagesByContentHash,
  getCatalogProduct,
} from "@/lib/catalog/store";
import { appConfig } from "@/lib/config";
import type { EmbeddingProvider } from "@/lib/embeddings/types";
import { getQdrantClient } from "@/lib/qdrant/collection";
import { payloadFromUnknown } from "@/lib/qdrant/payload";
import { aggregateBestPerProduct } from "@/lib/search/aggregate";
import {
  matchLevelFromScore,
  PROJECTED_SCORE_PROFILE,
  RAW_SCORE_PROFILE,
  type MatchLevel,
} from "@/lib/search/match-level";
import { getSearchProjection, isUsableProjection, projectVector } from "@/lib/search/projection";
import { applyRelevanceGate } from "@/lib/search/relevance-gate";

export type SearchProductResult = {
  productId: string;
  sku?: string;
  itemNo?: string;
  productName?: string;
  lamp?: string;
  dimensions?: string;
  finish?: string;
  material?: string;
  wattage?: string;
  category?: string;
  similarityScore: number;
  matchLevel: MatchLevel;
  matchedImageId: string;
  view?: string;
  imagePath: string;
  catalogFileName: string;
  pageNumber: number;
};

export type SearchResponse = {
  results: SearchProductResult[];
  meta: {
    embeddingModel: string;
    vectorSize: number;
    latencyMs: number;
    imageHitsConsidered: number;
    matchLevelNote: string;
    /** "projected" = shape-focused WCCN space; "raw" = plain Gemini cosine. */
    vectorSpace: "raw" | "projected";
    topSimilarityScore?: number;
    relevanceRejected?: boolean;
    relevanceMessage?: string;
  };
};

export async function searchProducts(input: {
  imageBytes?: Uint8Array;
  mimeType?: string;
  queryVector?: number[];
  embeddingProvider?: EmbeddingProvider;
  limit?: number;
  excludeImageIds?: string[];
  /** When true (default for uploads), hide results if nothing is similar enough. */
  applyRelevanceGate?: boolean;
}): Promise<SearchResponse> {
  await ensureCatalogLoaded();
  const started = Date.now();
  const limit = Math.min(Math.max(input.limit ?? 5, 1), 10);
  const vector =
    input.queryVector ??
    (input.imageBytes && input.embeddingProvider
      ? await input.embeddingProvider.embedImage({
          bytes: input.imageBytes,
          mimeType: input.mimeType ?? "image/jpeg",
        })
      : undefined);
  if (!vector) {
    throw new Error("searchProducts requires queryVector or imageBytes + embeddingProvider.");
  }
  const embeddingModel = input.embeddingProvider?.modelId ?? appConfig.embeddingModel;
  const projection = await getSearchProjection();
  const useProjection = projection && isUsableProjection(projection, vector, embeddingModel);
  const profile = useProjection ? PROJECTED_SCORE_PROFILE : RAW_SCORE_PROFILE;
  const qdrant = getQdrantClient();
  const response = await qdrant.query(useProjection ? projection.collection : appConfig.qdrantCollection, {
    query: useProjection ? projectVector(projection, vector) : vector,
    limit: Math.max(limit * 4, 40),
    with_payload: true,
  });

  const exclude = new Set(input.excludeImageIds ?? []);
  const excludeHashes = new Set(
    [...exclude].flatMap((imageId) => getCatalogImage(imageId)?.image.contentHash ?? []),
  );
  const hits = response.points.flatMap((point) => {
    const payload = payloadFromUnknown(
      (point.payload ?? undefined) as Record<string, unknown> | undefined,
    );
    if (excludeHashes.has(payload.contentHash)) return [];
    const similarityScore = point.score ?? 0;
    // One Qdrant point per image hash, but several products may share that photo.
    const owners = getCatalogImagesByContentHash(payload.contentHash);
    const expanded =
      owners.length > 0
        ? owners.map(({ product, image }) => ({
            ...payload,
            productId: product.productId,
            imageId: image.imageId,
            view: image.view,
            imagePath: image.imagePath,
            similarityScore,
          }))
        : [{ ...payload, similarityScore }];
    return expanded.filter((hit) => !exclude.has(hit.imageId));
  });

  const mapped = aggregateBestPerProduct(hits)
    .slice(0, limit)
    .map((hit) => {
      const record = getCatalogProduct(hit.productId);
      return {
        productId: hit.productId,
        sku: record?.sku ?? hit.sku,
        itemNo: record?.itemNo ?? hit.itemNo,
        productName: record?.productName ?? hit.productName ?? hit.itemNo,
        lamp: record?.lamp ?? hit.lamp,
        dimensions: record?.dimensions ?? hit.dimensions,
        finish: record?.finish ?? hit.finish,
        material: record?.material ?? hit.material,
        wattage: record?.wattage,
        category: record?.category ?? hit.category,
        similarityScore: hit.similarityScore,
        matchLevel: matchLevelFromScore(hit.similarityScore, profile),
        matchedImageId: hit.matchedImageId,
        view: hit.view,
        imagePath: record?.images.find((image) => image.imageId === hit.matchedImageId)?.imagePath ?? hit.imagePath,
        catalogFileName: record?.catalogFileName ?? hit.catalogFileName,
        pageNumber: record?.pageNumber ?? hit.pageNumber,
      };
    });

  const useGate = input.applyRelevanceGate !== false;
  const gated = useGate
    ? applyRelevanceGate(mapped, useProjection ? profile.minScore : appConfig.searchMinSimilarity, profile)
    : { results: mapped, rejected: false, topSimilarityScore: mapped[0]?.similarityScore ?? 0 };

  return {
    results: gated.results,
    meta: {
      embeddingModel,
      vectorSpace: profile.name,
      vectorSize: vector.length,
      latencyMs: Date.now() - started,
      imageHitsConsidered: hits.length,
      matchLevelNote: `matchLevel is an uncalibrated ${profile.name}-space bucket (high>=${profile.high}, possible>=${profile.possible}, else low), not a probability.`,
      topSimilarityScore: gated.topSimilarityScore,
      relevanceRejected: gated.rejected,
      relevanceMessage: gated.rejected
        ? `No catalog light matched this photo (best similarity ${(gated.topSimilarityScore * 100).toFixed(0)}%). Try a clearer, well-lit light photo or a catalog example.`
        : undefined,
    },
  };
}
