export function calculateDiscount(subtotal, coupon) {
  if (!coupon) return 0;
  return Math.round(subtotal * coupon.percent / 100);
}

export function calculateTotal(subtotal, discount) {
  return subtotal - discount;
}
