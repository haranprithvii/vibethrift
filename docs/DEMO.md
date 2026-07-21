# Demo VibeThrift in under three minutes

This walkthrough demonstrates the product's central claim without hiding the
trade-offs: a large repository can benefit from focused context, while a small
repository may not.

## Prepare the demo

```bash
npm run test:all

DEMO_DIR="$(mktemp -d)/vibethrift-context-maze"
node bin/vibethrift.js demo init context-maze --path "$DEMO_DIR"
```

Open `$DEMO_DIR` in VS Code or Cursor, launch VibeThrift, and use this task:

```text
Fix coupon removal so totals recalculate and update the regression test
```

Configure valid OpenAI and Inception provider keys only if you will run the
live hybrid plan. Mapping and forecasting do not require keys.

## Suggested recording flow

### 0:00–0:20 — The problem

Show the VibeThrift panel and explain: “Coding agents often receive far more
repository context than a task needs. VibeThrift maps the whole workspace
locally, then routes focused evidence to the final model.”

### 0:20–0:50 — Map context and compare routes

Enter the task and select **Map context & forecast**. Point out the raw
repository size, focused GPT evidence size, selected source spans, and the two
route forecasts. State that the focused total includes both the Mercury and
GPT-5.6 calls.

### 0:50–1:25 — Run the focused route

Select the recommended hybrid route. Explain that Mercury 2 investigates the
bounded broad context, while GPT-5.6 receives the selected evidence and the
Mercury memo. Show provider-reported usage in **VibeThrift Runs** once the run
finishes.

### 1:25–2:05 — Review before writing

Open the native diffs for every proposed file. Highlight that the extension
will not apply changes until every diff has been opened, and that applying an
already-reviewed change makes no additional model call.

Apply the verified patch and run the suggested test. Show the test result in
the chat and the full output in the **VibeThrift Tests** output channel.

### 2:05–2:30 — Show the honest control

Open `fixtures/coupon-cart`, use the same task, and map context again. Explain
that the small repository can make the hybrid route less economical because
Mercury overhead can exceed the saved GPT input cost. VibeThrift exposes that
instead of forcing a hybrid recommendation.

### 2:30–2:45 — Close

Close with: “VibeThrift does not claim that less context is always better. It
helps developers see the cost, coverage, and review trade-off before they run
a coding agent.”

## Fallback if live provider calls are unavailable

The local map and forecast are sufficient to show the deterministic part of
the product. Be explicit that live model calls require valid provider keys and
network access; do not present a forecast as provider-reported usage.
