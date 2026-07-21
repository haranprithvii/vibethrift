export function discountFor(subtotal, coupon) {
  return coupon ? Math.round(subtotal * coupon.percent / 100) : 0;
}

export function totalFor(subtotal, discount) {
  return subtotal - discount;
}
