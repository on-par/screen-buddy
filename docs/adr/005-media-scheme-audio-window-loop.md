# ADR-005: Media through one scheme, sound through one hidden window, loops by swapping two videos

- **Status:** Accepted, Dec 13 2026 (demo media: slices 4 to 7, addenda A2 to A4, Beckett G7, G8, G10, G11, Q-W to Q-Y).

## Decision

1. **Media door.** Renderers load files only through the privileged `sb-media://file/<path>` scheme (standard, secure, stream, CORS so WebGL can read frames). Main serves a path only while the service references it (its media bin included), while it is the logo chosen in Settings, or while the import probe checks it; byte ranges for seeking. New paths enter only through main's open dialog or a file drop: the page's `show:act` door may not send `add_media`, `add_to_bin` or an unreferenced file.
2. **One audio window.** A hidden, sandboxed BrowserWindow owns all sound; outputs and previews are always muted. It reports the Mac's outputs (without `default` and `communications`) and plays to the saved device with `setSinkId`. The saved choice (id plus label, per Mac in `preferences.json`) resolves by id, then label; when it is missing, or never chosen, sound is muted, never the system default. Only this window may check or request `media` and `speaker-selection`. It also runs the import probe (metadata plus first frame).
3. **One clock.** The live video's clock is in show state (`startAt` about 150 ms ahead, or a paused position). Every window follows it with the same `syncStep`: rate nudge past 40 ms, seek past 250 ms. All windows share the Mac's wall clock, so no window is the master; end comes from the clock and the probed duration.
4. **Seamless loop.** Each page keeps two muted elements per background clip; on A's last frame (`requestVideoFrameCallback`) B, parked at 0, becomes the texture source and A is parked. A missing clip draws plain dark.
5. **Music bed (issue 16).** An audio cue marked `music` moves from the live cue's clock to its own (`music` in show state), so taking cues never restarts it. The audio window plays it on a second element, on the same device. Overlap: the bed is silent under any cue with sound, paused or playing, and comes back when that sound ends; it is not mixed under it. One bed at a time; it repeats until faded, stopped or the show ends.

## Consequences

- Decisions (sync, loop swap, 3 s load wait, device resolve, ranges, allow-list) are pure and tested; `media-main.ts`, the audio page and the media pool are thin adapters.
- Not done yet: Fade, the end modes other than "Stop on last frame", scrubbing, test tone, Check service rows, relative paths.
