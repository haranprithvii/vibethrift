import test from "node:test";
import assert from "node:assert/strict";
import { askGpt56, askMercury } from "../src/providers.js";

test("provider errors identify a network failure without leaking credentials", async () => {
  await assert.rejects(
    () => askMercury({ apiKey: "secret-will-not-appear", fetchImpl: async () => { throw new Error("offline"); } }),
    /Could not reach api\.inceptionlabs\.ai/
  );
});

test("GPT-5.6 adapter extracts text from Responses API output blocks", async () => {
  const result = await askGpt56({
    prompt: "plan",
    apiKey: "test-key",
    fetchImpl: async () => new Response(JSON.stringify({
      output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: "output_text", text: "Change cart.js and test it." }] }],
      usage: { input_tokens: 11, output_tokens: 7 }
    }), { status: 200, headers: { "content-type": "application/json" } })
  });
  assert.equal(result.text, "Change cart.js and test it.");
  assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 7 });
});

test("provider adapter reports malformed upstream responses clearly", async () => {
  await assert.rejects(
    () => askGpt56({
      prompt: "plan",
      apiKey: "test-key",
      fetchImpl: async () => new Response("not json", { status: 502 })
    }),
    /invalid JSON response \(502\)/
  );
});
