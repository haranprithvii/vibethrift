import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadLocalEnv } from "../src/env.js";

test("local .env fills missing keys without replacing shell values", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vibethrift-env-"));
  await fs.writeFile(path.join(root, ".env"), "OPENAI_API_KEY=demo-openai\nINCEPTION_API_KEY='demo-inception'\n");
  delete process.env.OPENAI_API_KEY;
  delete process.env.INCEPTION_API_KEY;
  assert.equal(await loadLocalEnv(root), true);
  assert.equal(process.env.OPENAI_API_KEY, "demo-openai");
  assert.equal(process.env.INCEPTION_API_KEY, "demo-inception");
  process.env.OPENAI_API_KEY = "shell-wins";
  await loadLocalEnv(root);
  assert.equal(process.env.OPENAI_API_KEY, "shell-wins");
  delete process.env.OPENAI_API_KEY;
  delete process.env.INCEPTION_API_KEY;
});
