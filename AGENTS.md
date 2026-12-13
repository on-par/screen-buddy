# AGENTS.md

How to work in this repo, for coding agents and people.

## Layout

- `apps/screen-buddy`: the Electron app. `src/main` (main process), `src/renderer/control` (React), `src/renderer/output` (plain TS + WebGL2, no framework).
- `packages/`: shared packages (`@buddy/*`), pure data and functions only. Empty in M0.
- `docs/adr/`: decisions.

## Verify

`scripts/verify` (or `npm run verify`) is the one gate, and CI runs exactly it. Stages, in order: typecheck, lint (oxlint, type-aware), test (Vitest with coverage, fails under 80% lines), e2e (build + Playwright `_electron` smoke), mutation (Stryker, break at 80%). It stops at the first failure and names the stage. Run it before every push.

## Rules

- Display logic goes through the `DisplayProvider` port (`src/main/displays.ts`), never Electron's `screen` directly. Tests use `FakeDisplays`.
- The files excluded from coverage (`index.ts`, `electron-displays.ts`, `output-window.ts`, `pages.ts`, `src/renderer/**`) stay thin adapters with no business logic.
- Tests describe behaviour a user could observe (which window opens on which display). No tests of private functions, internal state or call counts.
- No silent error swallowing: every catch or fallback logs one warn line with the identifier and the error code, never a body or a token.
- Renderers keep `contextIsolation`, `sandbox` and no Node integration.
- Pinned versions only, `package-lock.json` committed. Use the repo's binaries (`npm run`, `npx --no-install`); install nothing globally.
- Never commit with `--no-verify` or otherwise skip hooks. Never force-push or push to `main`.
- Docs are only this file, `docs/adr/` and `README.md`.
- Keep it simple: subtract before you add, no speculative abstractions.

## Deferred

- Pre-commit hook (`oxlint --fix`) and the `schema` verify stage: wait for the milestone that adds `.screenbuddy` files.
- `packages/tokens`: waits for Pixel's palette.
- A separate `build` stage in verify (today the e2e stage builds).
- Matching a display by label plus pixel size when its id changes (spec 14.2).
