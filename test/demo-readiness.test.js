import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { analyzeWorkspace } from "../src/dashboard-server.js";
import { initializeDemo } from "../src/demos.js";

const task = "Fix coupon removal so totals recalculate and update the regression test";

test("the large-context demo proves a positive forecast while the small control does not", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vibethrift-demo-readiness-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const maze = path.join(root, "context-maze");
  await initializeDemo({ name: "context-maze", destination: maze });
  const large = await analyzeWorkspace({ root: maze, task, budget: 1_000, persist: false });
  assert.ok(large.repository.rawTokens > 50_000, "the maze should create a genuinely large context");
  assert.ok(large.brief.usedTokens <= 1_000, "the focused brief must respect the configured budget");
  assert.ok(large.comparison.savings.dollars > 0, "the hybrid forecast should include Mercury and still save on the large demo");

  const small = await analyzeWorkspace({ root: path.join(process.cwd(), "fixtures", "coupon-cart"), task, budget: 1_000, persist: false });
  assert.ok(small.comparison.savings.dollars <= 0, "the small control should not pretend the hybrid path is cheaper");
});
