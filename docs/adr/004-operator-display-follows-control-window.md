# ADR-004: The operator display is the one the control window is on

- **Status:** Accepted, Dec 13 2026 (Beckett's ruling; replaces "the macOS primary display").

## Decision

1. **Operator display = the control window's display.** `runShow` asks the port `displayAt(controlWindow.getBounds())` (Electron's `screen.getDisplayMatching`) on every display change and every move. The window opens on the primary display, so that is the default.
2. **A drag onto a live output snaps back.** When the control window settles after `moved` (on macOS it fires all through a drag), if its new display carries a live output, the window goes back to its last good bounds, the output keeps running and the toast says "Main is live on that display." (the screen's name). Every allowed move updates the last good bounds.
3. **The OS moving it does not snap back.** When the display the window was on is gone (unplug, lid close), macOS moves the window; if it lands on a live output's display, that output goes lost (spec 14.2.7).
4. An output still never opens on the operator display, nor on a display another screen uses.

## Consequences

- The port takes bounds, not Electron types. `FakeDisplays` matches by the window's centre; the e2e file names the operator display (`operatorId`).
