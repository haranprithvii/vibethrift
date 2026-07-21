export function classifyDeliveryError(status) {
  if (status >= 400 && status < 500) return "permanent";
  if (status >= 500) return "retryable";
  return "unknown";
}
