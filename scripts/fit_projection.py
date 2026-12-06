"""Fit the search projection (WCCN + PCA) from indexed catalog embeddings.

Input JSON:  {"vectors": [[...], ...], "labels": [["productId", ...], ...]}
Output JSON: {"mean": [...], "matrix": [[...] * dims] * inputDims, ...}

Why: raw Gemini image embeddings are dominated by colour, lighting and
background. Images of the same product (studio vs lifestyle shots) tell us
which directions are "nuisance" variation. WCCN down-weights those directions;
PCA then keeps the `dims` most discriminative axes of what is left.

Run via `npm run index:projection` (scripts/build-search-projection.ts).
"""

import argparse
import json
from collections import defaultdict

import numpy as np


def fit(vectors: np.ndarray, labels: list[list[str]], lam: float, dims: int):
    v = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)
    mean = v.mean(axis=0)

    groups: dict[str, list[int]] = defaultdict(list)
    for index, product_ids in enumerate(labels):
        for product_id in product_ids:
            groups[product_id].append(index)
    multi = [idx for idx in groups.values() if len(idx) > 1]
    if len(multi) < 10:
        raise SystemExit(
            f"Only {len(multi)} products have 2+ images; need at least 10 to learn a projection."
        )

    deltas = np.vstack([v[idx] - v[idx].mean(axis=0) for idx in multi])
    within = deltas.T @ deltas / len(deltas)
    eigvals, eigvecs = np.linalg.eigh(within)
    eigvals = np.clip(eigvals, 0, None)
    whiten = eigvecs @ np.diag(1.0 / np.sqrt(eigvals + lam * eigvals.max())) @ eigvecs.T

    z = (v - mean) @ whiten
    _, _, vt = np.linalg.svd(z, full_matrices=False)
    dims = min(dims, vt.shape[0])
    matrix = whiten @ vt[:dims].T  # inputDims x dims
    return mean, matrix, len(multi), dims


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--lambda", dest="lam", type=float, default=0.01)
    parser.add_argument("--dims", type=int, default=128)
    args = parser.parse_args()

    with open(args.input, encoding="utf8") as handle:
        data = json.load(handle)
    vectors = np.asarray(data["vectors"], dtype=np.float64)
    # numpy + macOS Accelerate emits spurious matmul overflow warnings; check results instead.
    with np.errstate(all="ignore"):
        mean, matrix, trained_products, dims = fit(vectors, data["labels"], args.lam, args.dims)
    if not (np.isfinite(mean).all() and np.isfinite(matrix).all()):
        raise SystemExit("Projection fit produced non-finite values.")

    with open(args.output, "w", encoding="utf8") as handle:
        json.dump(
            {
                "method": "wccn-pca",
                "lambda": args.lam,
                "inputDims": int(vectors.shape[1]),
                "dims": int(dims),
                "trainedProducts": trained_products,
                "trainedVectors": int(vectors.shape[0]),
                "mean": [round(float(x), 7) for x in mean],
                "matrix": [[round(float(x), 6) for x in row] for row in matrix],
            },
            handle,
        )
    print(f"projection fitted: {vectors.shape[1]} -> {dims} dims from {trained_products} products")


if __name__ == "__main__":
    main()
