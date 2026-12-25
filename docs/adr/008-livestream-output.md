# ADR-008: The livestream gets its own keyed picture over an ordinary display output

- **Status:** Accepted, Dec 24 2026 (issue 25, first slice). Not yet tried on a real switcher.

## Decision

1. **A third layout, Stream.** Beside Full and Stage, a screen can be Stream. Its snapshot is made in main from the Full one, never from Stage, so speaker notes and stage messages have no path to it. Its choices are kept on the Mac with the screen, not in the service file.
2. **The first transport is a display.** The Mac's HDMI output goes into the video switcher or a capture device, and macOS sees it as a display. It uses the existing output windows, placement, lost-display and reconnect behaviour. A window on the Mac is the rehearsal version.
3. **Transparency is a key color.** HDMI carries no alpha, so the background is flat green (`#00FF00`, chroma key) or black (luma key). "Room" sends the room's background and no key.
4. **Nothing is half see-through on a key.** Fades, layer opacity, soft shadows and translucent boxes would mix with the key color. On a key, the output cuts, draws at full strength, uses white words with a black edge, and makes boxes solid.
5. **The stream stops alone.** `set_stream_running` closes and opens one Stream output. It touches no layer, cue or other screen.

## Format

The picture has the resolution and refresh rate macOS gives that display. 1920×1080 is recommended. The app does not set either. Output is muted, like every other output.

## Alternatives considered

- **NDI:** real alpha over the network, no cable. The SDK is royalty-free under its own licence, but it is a native binary to ship and update, with trademark notices and licence terms to accept, and it needs a receiver that takes NDI. The best second transport once we know a church's switcher.
- **SDI:** needs a capture-card vendor's driver and hardware, including two outputs for key and fill.
- **A browser source with alpha, for OBS:** no licence, but it only serves churches that stream from OBS and adds a network listener.

## Consequences

- No new dependency and no new listener.
- Stopping the output, or ending the show, uncovers the desktop on that display, so the operator turns the key off at the switcher first.
- The app does not measure frames delivered or dropped, and a display cannot tell it whether the switcher is receiving. Those, and a rehearsal on real hardware, stay open in issue 25.
