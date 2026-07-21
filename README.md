# VibeThrift

**Context, sifted.**

VibeThrift is a local-first context-routing tool for AI-assisted coding. It
maps a repository, selects task-relevant evidence, and compares two routes for
the same coding task:

- **Direct:** GPT-5.6 receives broad repository context.
- **Focused:** Mercury 2 investigates bounded broad context; GPT-5.6 receives
  the focused evidence and investigator memo.

The goal is not to promise savings on every task. It is to make the trade-off
visible: VibeThrift includes the Mercury call in its forecast, shows context
limits and omitted files, and asks the developer to review every change before
it is applied.

> **Project status:** hackathon MVP. The CLI creates inspectable briefs and
> plans. The VS Code/Cursor extension is the editor-native workflow for
> reviewable edits and optional test execution.

## Built with Codex and GPT-5.6

Codex and GPT-5.6 were used to plan, implement, test, debug, refine,
document, and demo VibeThrift. In the product, GPT-5.6 is the final
coding-reasoning model: it receives a focused evidence brief to produce the
implementation-ready result. Mercury 2 is the diffusion-language-model
investigator that analyzes bounded broad context before that focused handoff.

## What happens in a run

1. VibeThrift scans supported text and source files in a local repository.
2. Its deterministic selector ranks files and excerpts from the task wording.
3. It forecasts direct GPT-5.6 versus Mercury 2 + focused GPT-5.6, including
   both model calls in the focused route.
4. In agent mode, Mercury produces a compact investigator memo and GPT-5.6
   produces an implementation-ready plan.
5. In the extension, proposed replacements are validated, shown in native
   diffs, and applied only after the developer explicitly approves them.

## Quick start

### Requirements

- Node.js 20 or later
- An OpenAI API key for GPT-5.6 agent runs
- An Inception API key for Mercury 2 hybrid runs

No packages need to be installed for the CLI or its tests.

```bash
git clone <your-repository-url>
cd vibethrift
npm run test:all
```

Create a context brief for the current directory:

```bash
node bin/vibethrift.js brief "Fix coupon removal and update the regression test"
```

The command prints a cited Markdown brief and saves inspectable artifacts in
`<target-repository>/.vibethrift/runs/`. That directory is ignored by Git.

## CLI

```text
vibethrift brief <task> [--path <repository>] [--budget <tokens>]
vibethrift estimate <task> [--path <repository>] [--budget <tokens>]
vibethrift agent <task> [--path <repository>] [--budget <tokens>]
vibethrift dashboard [--path <repository>] [--port <port>]
vibethrift demo list
vibethrift demo init <name> --path <empty-directory>
```

| Command | What it does | Makes provider calls? |
| --- | --- | --- |
| `brief` | Scans a repository and writes a cited evidence brief. | No |
| `estimate` | Shows a list-price forecast for direct and focused routes. | No |
| `agent` | Runs Mercury 2, then GPT-5.6, and prints a plan. | Yes |
| `dashboard` | Starts the local Mission Control interface. | Only when its live agent action is chosen |
| `demo` | Lists or creates safe sample repositories. | No |

`--budget` controls the focused evidence budget and must be between 500 and
30,000 estimated tokens. Token estimates use a simple `characters / 4`
heuristic; they are not provider tokenizer measurements.

## Configure live agent mode

Copy the example file and set keys locally. Never commit real keys.

```bash
cp .env.example .env
```

```dotenv
OPENAI_API_KEY=...
INCEPTION_API_KEY=...
```

Then run:

```bash
node bin/vibethrift.js agent \
  "Fix coupon removal so totals recalculate and update the regression test" \
  --path /path/to/repository \
  --budget 1200
```

The CLI loads `.env` from the directory where the command is run—not from the
repository being analyzed. Agent mode is **plan-only**: it does not modify the
target repository or run tests.

## VS Code and Cursor extension

The extension provides the full editor workflow: chat, context forecast,
provider-key management through VS Code SecretStorage, persistent chats,
native multi-file diffs, explicit apply, and optional safe test execution.

```bash
npm run check --prefix extension
npm run package --prefix extension
```

Install `extension/vibethrift.vsix` using **Extensions: Install from VSIX…**,
then open the **VibeThrift** activity-bar icon. For development, open the
`extension` directory in VS Code or Cursor and press `F5`.

See [extension/README.md](extension/README.md) for installation, safety
boundaries, context modes, and the full editor workflow.

## Safe demo repositories

VibeThrift includes deliberately broken fixtures for testing. They are copied
to a new, empty directory so the source fixtures remain unchanged.

```bash
node bin/vibethrift.js demo list

DEMO_DIR="$(mktemp -d)/vibethrift-context-maze"
node bin/vibethrift.js demo init context-maze --path "$DEMO_DIR"
node bin/vibethrift.js estimate \
  "Fix coupon removal so totals recalculate and update the regression test" \
  --path "$DEMO_DIR" \
  --budget 1000
```

`context-maze` is the large-context demonstration: it contains a real
cross-file checkout bug surrounded by unrelated modules. `coupon-cart` is the
small control, where the focused route may not be cheaper. Both outcomes are
intentional; VibeThrift should recommend the route with the better forecast,
not always recommend itself.

For a concise end-to-end recording or judge walkthrough, see
[docs/DEMO.md](docs/DEMO.md).

## Privacy, safety, and limits

- Repository scanning happens locally.
- The extension stores provider keys in VS Code SecretStorage, not workspace
  settings or source files.
- The scanner excludes common dependency/build directories and obvious
  credential-bearing filenames before provider calls.
- Broad investigator context is bounded. If files do not fit, VibeThrift
  discloses the omitted count and estimate rather than claiming full coverage.
- Forecasts are list-price estimates, not billing receipts. They exclude
  caching, provider discounts, retries, and network overhead.
- Provider usage shown after a live run is provider-reported where available.
- The extension requires opening native diffs before edits can be applied and
  revalidates exact replacements before writing to the workspace.
- Suggested tests are opt-in and limited to a small allowlist. Other commands
  must be reviewed and run manually.

Do not use the MVP as the sole review mechanism for production changes.

## Architecture

```text
Task + local repository
        │
        ▼
Deterministic scanner and evidence selector
        │
        ├── Direct route: GPT-5.6 with broad context
        │
        └── Focused route: Mercury 2 investigation
                              │
                              ▼
                   focused evidence + investigator memo
                              │
                              ▼
                           GPT-5.6 plan
                              │
                              ▼
                   native diff review and explicit apply
```

Key modules:

| Module | Responsibility |
| --- | --- |
| `src/repo.js` | Deterministic scanning, filtering, symbol extraction, and token estimation. |
| `src/context.js` | Evidence ranking, excerpts, and cited Markdown brief generation. |
| `src/costs.js` | Transparent direct-versus-focused list-price comparison. |
| `src/agent.js` | Bounded Mercury investigation and GPT-5.6 planning handoff. |
| `src/providers.js` | OpenAI and Inception API adapters. |
| `extension/` | Editor-native chat, review, apply, usage, and test workflow. |

## Development

```bash
npm run check       # JavaScript syntax and generated-webview check
npm test            # unit and demo-readiness tests
npm run test:all    # both checks
```

The repository has no production npm dependencies. CI runs the same checks on
Node.js 20 and 22. See [CONTRIBUTING.md](CONTRIBUTING.md) before changing the
scanner, cost model, provider payloads, or extension workflow.

## License

VibeThrift is available under the [MIT License](LICENSE).
