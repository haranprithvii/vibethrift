import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { initializeDemo, listDemos } from "../src/demos.js";

test("demo initializer copies a self-contained sample repository", async () => {
  const destination = await fs.mkdtemp(path.join(os.tmpdir(), "vibethrift-demo-"));
  await fs.rm(destination, { recursive: true });
  await initializeDemo({ name: "coupon-cart", destination });
  const cart = await fs.readFile(path.join(destination, "src", "cart.js"), "utf8");
  assert.match(cart, /removeCoupon/);
  assert.equal(listDemos().length, 4);
});

test("context maze initializer creates unrelated legacy modules for a large-context benchmark", async () => {
  const destination = await fs.mkdtemp(path.join(os.tmpdir(), "vibethrift-maze-"));
  await fs.rm(destination, { recursive: true });
  await initializeDemo({ name: "context-maze", destination });
  const files = await fs.readdir(path.join(destination, "src", "legacy-domains"));
  assert.equal(files.length, 48);
});
