# Manual extension verification

This is a user-visible acceptance check for a packaged VibeThrift build. It is
not a substitute for the automated checks in `npm run test:all`.

## Prepare a safe workspace

From the repository root:

```bash
npm run test:all
npm run package --prefix extension

DEMO_DIR="$(mktemp -d)/vibethrift-context-maze"
node bin/vibethrift.js demo init context-maze --path "$DEMO_DIR"
```

Install `extension/vibethrift.vsix` using **Extensions: Install from VSIX…**.
Open `$DEMO_DIR` in the same VS Code or Cursor window.

## Verify the main flow

1. Open the **VibeThrift** activity-bar icon. Confirm the chat, **Recent
   chats**, **New chat**, task field, and compact key gear render.
2. Configure OpenAI and Inception keys through the gear. Confirm no key is
   written into workspace settings or source files.
3. Enter this task:

   ```text
   Fix coupon removal so totals recalculate and update the regression test
   ```

4. Select **Map context & forecast**. Confirm it shows local scan data,
   direct and hybrid forecasts, selected evidence, and any truncation warning.
5. Run the recommended hybrid route. Confirm Mercury and GPT provider usage
   appears in **VibeThrift Runs**.
6. Confirm Apply is unavailable before diff review. Open the native diff for
   every changed file, then apply the verified patch.
7. Select **Run suggested test**. Confirm the pass/fail result appears in chat
   and full output is available in the **VibeThrift Tests** output channel.
8. Continue the chat with a related task, then create a new chat and confirm it
   starts without previous task memory.

## Verify the honest control

Open `fixtures/coupon-cart` and repeat the same task. Its smaller repository
should not automatically favor the hybrid route when Mercury overhead costs
more than the focused-context savings.
