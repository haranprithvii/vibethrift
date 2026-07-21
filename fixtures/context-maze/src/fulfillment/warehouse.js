const inventory = new Map([
  ["socks", { available: 481, reserved: 17 }],
  ["lamp", { available: 32, reserved: 4 }],
  ["bottle", { available: 89, reserved: 9 }]
]);

export function reserve(sku, quantity) {
  const item = inventory.get(sku);
  if (!item || item.available - item.reserved < quantity) return { ok: false, reason: "unavailable" };
  item.reserved += quantity;
  return { ok: true, remaining: item.available - item.reserved };
}

export function release(sku, quantity) {
  const item = inventory.get(sku);
  if (!item) return false;
  item.reserved = Math.max(0, item.reserved - quantity);
  return true;
}
