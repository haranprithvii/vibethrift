import test from "node:test";
import assert from "node:assert/strict";
import { buildBroadRepositoryContext, buildDiffusionPrompt, buildGptPrompt, runHybridAgent } from "../src/agent.js";

const brief = { markdown: "# VibeThrift context brief\n\nEvidence: `src/cart.ts:1-10`" };
const repository = { files: [{ path: "src/cart.ts", content: "export function removeCoupon() {}", tokens: 10 }] };

test("hybrid agent sends the diffusion memo into GPT-5.6's final prompt", async () => {
  const diffusionPrompt = buildDiffusionPrompt(brief, repository);
  assert.match(diffusionPrompt, /fast repository investigator/);
  assert.match(diffusionPrompt, /FILE: src\/cart\.ts/);
  const result = await runHybridAgent({
    brief,
    repository,
    askDiffusion: async () => ({ text: "The reducer misses a total recalculation.", usage: { inputTokens: 10, outputTokens: 8 } }),
    askFinal: async ({ prompt }) => ({ text: prompt, usage: { inputTokens: 20, outputTokens: 12 } })
  });
  assert.match(result.final.text, /reducer misses a total recalculation/);
  const prompt = buildGptPrompt(brief, "memo");
  assert.match(prompt, /Diffusion investigator memo/);
  assert.match(prompt, /symbol check as exhaustive/);
});

test("bounded investigator context discloses omitted files", () => {
  const context = buildBroadRepositoryContext({
    files: [
      { path: "src/included.js", content: "a", tokens: 10 },
      { path: "src/omitted.js", content: "b", tokens: 20 }
    ]
  }, 10);

  assert.match(context, /included\.js/);
  assert.match(context, /1 file was omitted/);
  assert.match(context, /Do not claim to have inspected omitted files/);
});
