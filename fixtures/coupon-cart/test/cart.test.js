import test from "node:test";
import assert from "node:assert/strict";
import { createCart, removeCoupon } from "../src/cart.js";

test("removing a coupon restores the undiscounted total", () => {
  const cart = createCart([{ price: 100, quantity: 1 }], { code: "SAVE20", percent: 20 });
  const updated = removeCoupon(cart);
  assert.equal(updated.coupon, null);
  assert.equal(updated.discount, 0);
  assert.equal(updated.total, 100);
});
