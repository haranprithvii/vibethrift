# Contributing to VibeThrift

## Development principles

- Keep repository selection deterministic and source-cited.
- Treat cost estimates as forecasts, never billing data.
- Include every provider call in a route comparison.
- Do not send excluded or obvious credential-bearing files to providers.
- Preserve the review gate: no workspace edit without an inspectable native
  diff and explicit developer approval.
- Keep the CLI plan-only. Editor changes belong in the extension workflow.

## Before opening a pull request

```bash
npm run test:all
```

If you change the extension interaction flow, also run the manual checklist in
[extension/TESTING.md](extension/TESTING.md).

## Areas that need care

- **Scanner and context selector:** update or add deterministic tests. Changes
  here can affect privacy, evidence quality, and the savings comparison.
- **Cost model:** update assumptions and tests together. Do not present a
  forecast as actual billed cost.
- **Provider adapters:** preserve clear, credential-safe error handling and
  test payload changes with mocked `fetch`.
- **Extension apply flow:** do not bypass exact-match validation, diff review,
  or explicit user approval.

## Local files

Never commit `.env`, `.vibethrift/`, generated demo copies, VSIX files, or
provider keys. `.env.example` is the only environment template that belongs in
the repository.
