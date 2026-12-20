import { expect, test } from "vitest";
import { productName } from "./product.ts";

test("the product is named hubnx plus its word (brand rule)", () => {
  expect(productName).toBe("hubnx PDF");
});
