export function conversionRate(events) {
  const views = events.filter((event) => event.type === "view").length;
  const completions = events.filter((event) => event.type === "complete").length;
  return views ? completions / views : 0;
}

export function sessionsBySource(events) {
  return events.reduce((groups, event) => {
    const source = event.source ?? "direct";
    groups[source] = (groups[source] ?? 0) + 1;
    return groups;
  }, {});
}

export function dailyBuckets(events) {
  return events.reduce((buckets, event) => {
    const day = event.at.slice(0, 10);
    (buckets[day] ??= []).push(event);
    return buckets;
  }, {});
}
