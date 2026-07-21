import { calculateDiscount, calculateTotal } from "./price.js";

export function createCart(items, coupon = null) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discount = calculateDiscount(subtotal, coupon);
  return { items, coupon, subtotal, discount, total: calculateTotal(subtotal, discount) };
}

export function removeCoupon(cart) {
  // BUG: coupon is removed but discount and total remain from the old coupon.
  return { ...cart, coupon: null };
}
