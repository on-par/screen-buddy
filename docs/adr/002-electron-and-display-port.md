# ADR-002: Electron, electron-vite and the display-provider port

- **Status:** Accepted, Dec 13 2026 (M0).

## Decision

1. **Electron** (pinned 45.7.0), macOS first. Each display gets its own `BrowserWindow`, so outputs are real windows we can place, cover and reopen per display, and Chromium gives WebGL2 and hardware video decoding.
2. **electron-vite** (6.0.0): one config builds main and several renderer entries (control, output), with one dev server. No hand-rolled bundler setup.
3. **Display-provider port.** All display logic depends on `DisplayProvider` (`list`, `displayAt`, `onChange`; ADR-004), never on Electron's `screen`. The real provider wraps `screen` and `powerMonitor`; `FakeDisplays` lets behaviour tests plug, unplug and resize displays without hardware. CI has one display, so this is the only way to test multi-display behaviour there.

## Consequences

- Output placement is plain TypeScript, unit-tested and mutation-tested through the port.
- The real provider and window code stay thin; the hardware check (two displays, sleep/wake, replug) remains manual.
