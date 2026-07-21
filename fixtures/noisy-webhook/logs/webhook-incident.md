# Incident log: webhook delivery failures

2026-07-17T10:01:13Z POST /webhooks/invoice 429 rate_limit_exceeded retry-after=30
2026-07-17T10:01:14Z POST /webhooks/invoice 429 rate_limit_exceeded retry-after=30
2026-07-17T10:01:45Z queue marked both deliveries as permanent failures

## Expected policy

HTTP 429 indicates a temporary capacity constraint. Respect `Retry-After` and
retry it. Authentication failures (401/403) and malformed payloads (422) are
permanent failures.
