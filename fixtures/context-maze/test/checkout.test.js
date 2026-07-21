import test from "node:test";
import assert from "node:assert/strict";
import { checkout, removeCoupon } from "../src/checkout/cart.js";

test("removing a coupon recalculates checkout money values", () => {
  const order = checkout([{ sku: "socks", unitPrice: 75, quantity: 2 }], { code: "SUMMER", percent: 10 });
  const updated = removeCoupon(order);
  assert.equal(updated.coupon, null);
  assert.equal(updated.discount, 0);
  assert.equal(updated.total, 150);
});
