# Changelog

## 0.1.11

- Redesign the initial setup message as a compact, readable readiness panel.
- Show separate provider status, active context mode, and active chat at a glance.

## 0.1.10

- Add a confirmed key-removal workflow in the gear menu and Command Palette.
- Keep API keys in VS Code/Cursor SecretStorage, never localStorage or workspace settings.

## 0.1.9

- Add descriptive hover hints and accessible labels to every chat control.
- Label the gear explicitly as **Configure provider keys** on hover.

## 0.1.8

- Add Cheap, Balanced, and Thorough context modes in the chat and settings.
- Add a custom broad-context cap and custom focused-evidence budget settings.
- Prioritize task-relevant files and tests before filling broad provider context.

## 0.1.7

- Disclose broad-context truncation and the omitted file/token estimate before any provider call.
- Require opening native diffs before a patch can be applied.
- Run only allowlisted, shell-free test commands and show their pass/fail result in chat.
- Exclude common lockfiles and obvious credential-bearing filenames from provider context.

## 0.1.6

- Make saved chats discoverable with a labeled Recent chats picker.
- Replace the oversized key-configuration action with a compact gear in the composer.

## 0.1.5 — Persistent chats and honest context accounting

- Adds persistent workspace chat threads, an active-chat picker, and New Chat.
- Carries only bounded prior task/outcome memory into related follow-up tasks.
- Shows provider-reported GPT input/output tokens alongside the focused-context
  forecast.
- Includes both the deterministic evidence sent to Mercury and the Mercury memo
  passed to GPT in the forecast calculation.

## 0.1.3 — Review and context transparency

- Shows real local mapping time, scanned files, raw context, and focused evidence
  count instead of simulating latency.
- Opens one pinned native diff tab per changed file so multi-file plans can be
  reviewed completely.

## 0.1.2 — Sidebar script fix

- Fixes escaped line breaks in the generated chat script that prevented the
  VibeThrift sidebar from loading or handling button clicks.
- Adds a build-time generated-webview syntax check.

## 0.1.1 — Chat reliability fix

- Waits for the sidebar webview to signal readiness before delivering chat state.
- Retains and resends the latest state when the VibeThrift panel is reopened.

## 0.1.0 — Hackathon release candidate

- Adds a local workspace scanner, focused evidence brief, and direct-GPT versus
  Mercury-plus-GPT preflight.
- Records provider-reported token usage and list-price estimates per run.
- Opens exact native diffs and requires approval before applying model edits.
