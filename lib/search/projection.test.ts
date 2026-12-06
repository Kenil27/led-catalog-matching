import { describe, expect, it } from "vitest";
import { isUsableProjection, projectVector, type SearchProjection } from "@/lib/search/projection";

const projection: SearchProjection = {
  method: "wccn-pca",
  embeddingModel: "gemini-embedding-2",
  collection: "catalog_products_proj_test",
  inputDims: 3,
  dims: 2,
  createdAt: "2026-12-06T00:00:00.000Z",
  mean: [0, 0, 0],
  // Drops the third axis (e.g. a "colour" direction) entirely.
  matrix: [
    [1, 0],
    [0, 1],
    [0, 0],
  ],
};

describe("search projection", () => {
  it("projects to unit length in the reduced space", () => {
    const out = projectVector(projection, [3, 4, 0]);
    expect(out).toHaveLength(2);
    expect(out[0]).toBeCloseTo(0.6);
    expect(out[1]).toBeCloseTo(0.8);
  });

  it("ignores variation along dropped directions", () => {
    const a = projectVector(projection, [1, 2, 0]);
    const b = projectVector(projection, [1, 2, 5]);
    expect(b[0]).toBeCloseTo(a[0]);
    expect(b[1]).toBeCloseTo(a[1]);
  });

  it("centres on the catalog mean after L2-normalising the input", () => {
    const shifted = { ...projection, mean: [0.6, 0, 0] };
    const out = projectVector(shifted, [3, 4, 0]); // normalised → [0.6, 0.8, 0]
    expect(out[0]).toBeCloseTo(0);
    expect(out[1]).toBeCloseTo(1);
  });

  it("rejects vectors from a different model or size", () => {
    expect(() => projectVector(projection, [1, 2])).toThrow(/3-d/);
    expect(isUsableProjection(projection, [1, 2, 3], "gemini-embedding-2")).toBe(true);
    expect(isUsableProjection(projection, [1, 2, 3], "other-model")).toBe(false);
    expect(isUsableProjection(undefined, [1, 2, 3], "gemini-embedding-2")).toBe(false);
  });
});
