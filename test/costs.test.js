import test from "node:test";
import assert from "node:assert/strict";
import { comparePipelineCosts } from "../src/costs.js";

test("hybrid comparison includes diffusion cost rather than hiding it", () => {
  const comparison = comparePipelineCosts({ rawInputTokens: 100000, optimizedInputTokens: 15000 });
  assert.ok(comparison.hybrid.diffusion.cost > 0);
  assert.ok(comparison.hybrid.totalCost > comparison.hybrid.gpt.cost);
  assert.ok(comparison.savings.percent > 0);
  assert.equal(comparison.hybrid.diffusion.inputTokens, 115000, "Mercury also receives deterministic evidence");
  assert.equal(comparison.hybrid.gpt.inputTokens, 16400, "GPT also receives Mercury's memo");
});
