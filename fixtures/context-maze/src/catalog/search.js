const records = [
  { id: "a1", title: "Canvas tote", tags: ["bag", "cotton", "travel"] },
  { id: "b4", title: "Steel bottle", tags: ["kitchen", "insulated", "outdoor"] },
  { id: "c9", title: "Desk lamp", tags: ["office", "led", "lighting"] }
];

export function searchCatalog(query, options = {}) {
  const normalized = query.trim().toLowerCase();
  const limit = options.limit ?? 20;
  return records
    .filter((record) => `${record.title} ${record.tags.join(" ")}`.toLowerCase().includes(normalized))
    .slice(0, limit)
    .map((record) => ({ ...record, score: normalized.length / Math.max(1, record.title.length) }));
}

export function facets(results) {
  return results.reduce((all, result) => {
    for (const tag of result.tags) all[tag] = (all[tag] ?? 0) + 1;
    return all;
  }, {});
}
