import test from "node:test";
import assert from "node:assert/strict";
import { classifyDeliveryError } from "../src/delivery.js";

test("rate limits are retried rather than discarded", () => {
  assert.equal(classifyDeliveryError(429), "retryable");
});
