import test from "node:test";
import assert from "node:assert/strict";
import { buildContextBrief } from "../src/context.js";

const repository = {
  fileCount: 3,
  rawTokens: 300,
  files: [
    { path: "src/cartReducer.ts", content: "export function removeCoupon() { return calculateDiscount(); }", lines: ["export function removeCoupon() { return calculateDiscount(); }"], tokens: 40, isTest: false, symbols: [{ name: "removeCoupon", line: 1 }] },
    { path: "src/price.ts", content: "export function calculateDiscount() {}", lines: ["export function calculateDiscount() {}"], tokens: 30, isTest: false, symbols: [{ name: "calculateDiscount", line: 1 }] },
    { path: "src/cartReducer.test.ts", content: "test('removes coupon', () => {})", lines: ["test('removes coupon', () => {})"], tokens: 30, isTest: true, symbols: [] }
  ]
};

test("buildContextBrief selects task-relevant implementation and test evidence", () => {
  const brief = buildContextBrief({ task: "Fix coupon removal and update tests", repository, budget: 100 });
  assert.ok(brief.selected.some((item) => item.path === "src/cartReducer.ts"));
  assert.ok(brief.selected.some((item) => item.path === "src/cartReducer.test.ts"));
  assert.match(brief.markdown, /Handoff for GPT-5\.6/);
  assert.match(brief.markdown, /Repository-wide symbol check/);
  assert.ok(brief.references.some((reference) => reference.name === "removeCoupon"));
  assert.equal(brief.confidence, "medium");
});
