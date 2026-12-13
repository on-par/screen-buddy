# ADR-003: Show state in main, snapshots to outputs, one action layer

- **Status:** Accepted, Dec 13 2026 (first Show view).

## Decision

1. **The main process owns the show.** Service, layers, screens, on-air flag and display status live in one immutable `ShowState` in main. Pages hold no show state of their own.
2. **One action layer.** `apply(state, action)` in `src/main/show.ts` is a pure function from state and an action (spec 10.6 names: `add_screen`, `go_live`, `next`, `clear_layer`, ...) to a new state or an error message. `syncWorld` takes in display changes the same way. IPC from the control window is one door; a later MCP or API door calls the same actions.
3. **Snapshots to outputs.** After every change, `runShow` keeps one output window per live screen on its display and sends each the full snapshot of what it should draw (visible layers, transition, timestamp). A reopened output is correct at once.
4. **One compositor.** Outputs and control-window previews draw with the same raw WebGL2 module; the control window receives a ready-made view model (`buildView`) and only renders it.

## Consequences

- Show logic is plain TypeScript, tested through `runShow` with fake displays and fake windows, and mutation-tested.
- Adapters (window creation, IPC, preloads, React, WebGL) stay thin and are covered by the e2e stage.
