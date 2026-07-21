import { discountFor, totalFor } from "./pricing.js";

export function checkout(items, coupon = null) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const discount = discountFor(subtotal, coupon);
  return { items, coupon, subtotal, discount, total: totalFor(subtotal, discount) };
}

export function removeCoupon(order) {
  // BUG: checkout state says no coupon, but keeps the old money values.
  return { ...order, coupon: null };
}
