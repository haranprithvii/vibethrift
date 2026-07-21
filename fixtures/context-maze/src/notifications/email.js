const templates = {
  shipped: "Your order has left our warehouse.",
  delivered: "Your parcel has been delivered.",
  welcome: "Thanks for creating an account."
};

export function renderEmail(template, values = {}) {
  const body = templates[template] ?? "";
  return Object.entries(values).reduce((rendered, [key, value]) => rendered.replaceAll(`{{${key}}}`, String(value)), body);
}

export function deliveryAddress(profile) {
  return [profile.name, profile.street, `${profile.city}, ${profile.region} ${profile.postalCode}`].filter(Boolean).join("\n");
}
