import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRepository, analyzeWorkspace } from "../src/dashboard-server.js";
import { repositoryFromFiles } from "../src/repo.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const couponCart = path.join(here, "..", "fixtures", "coupon-cart");

test("analyzeWorkspace returns focused evidence and a same-final-model cost comparison", async () => {
  const result = await analyzeWorkspace({
    root: couponCart,
    task: "Fix coupon removal so totals recalculate and update the regression test",
    budget: 1_000,
    persist: false
  });
  assert.equal(result.repository.fileCount > 0, true);
  assert.equal(result.brief.task.includes("coupon removal"), true);
  assert.equal(result.brief.selected.length > 0, true);
  assert.equal(result.comparison.baseline.inputTokens, result.repository.rawTokens);
  assert.equal(result.comparison.hybrid.gpt.inputTokens, result.brief.usedTokens + result.comparison.assumptions.mercuryOutputTokens);
});

test("browser-selected folder contents can use the same analysis path without an OS pathname", async () => {
  const repository = repositoryFromFiles({
    root: "Browser folder: tiny-cart",
    files: [
      { path: "src/cart.js", content: "export function removeCoupon(cart) { return cart; }" },
      { path: "test/cart.test.js", content: "test('coupon', () => {});" }
    ]
  });
  const result = await analyzeRepository({ repository, task: "Fix coupon removal and update tests", budget: 1_000 });
  assert.equal(result.repository.root, "Browser folder: tiny-cart");
  assert.equal(result.brief.selected.length > 0, true);
});

test("browser-selected folders reject parent-directory paths", () => {
  assert.throws(
    () => repositoryFromFiles({
      files: [{ path: "../.env", content: "OPENAI_API_KEY=not-a-real-key" }]
    }),
    /unsafe path/
  );
});
