import { describe, expect, it } from "vitest";
import { joinObjectKey } from "@/lib/storage/r2";

describe("joinObjectKey", () => {
  it("joins prefix and relative path", () => {
    expect(joinObjectKey("led-catalog", "catalog.json")).toBe("led-catalog/catalog.json");
    expect(joinObjectKey("led-catalog", "products/foo/studio.jpg")).toBe(
      "led-catalog/products/foo/studio.jpg",
    );
  });
});
