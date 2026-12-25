# ADR-006: Watching the screens from other devices

Status: accepted

## Context

A producer wants to see what each screen is sending from any phone or laptop on the church's network. A volunteer has to be able to set it up. Stage screens can carry speaker notes and private messages.

## Decision

- **Real pictures, not a second drawing.** Each output window makes a small JPEG (960 px) of the canvas it just drew. The device needs no fonts, media files or codecs, and a stuck or black output looks stuck or black. The alternative, sending snapshots and running the compositor in the phone's browser, would be smoother but could differ from the real screen.
- **Pictures only on demand.** A picture is taken when a device asks, at most four a second per screen, one at a time, and shared by every device. Nobody watching means no work. The GPU does the scaling, so the output does not wait.
- **Its own server.** Port 7413, view-only, with its own keys. It shares only the network checks with MCP. A watching device never holds anything that could control the show.
- **Plain HTTP.** A self-signed certificate makes every phone show a security warning, which stops a volunteer and teaches people to click past warnings. The cost: someone able to capture traffic on the same network could see the pictures or take over a viewer's cookie. That is why it is view-only, limited to the Mac's own subnet, off at every start, and Stage screens are left out by default.
- **Joining.** The QR code carries a 256-bit key in the URL fragment, which browsers do not send with the page request. Typing uses a six-digit code, with ten wrong codes a minute allowed across all devices. Both are new each time watching is turned on.
- **Private is decided by the picture.** Each picture says whether it was drawn with a Stage screen's parts, so a screen changing from Stage to Full can't leak its last private frame.

## Consequences

- About four pictures a second and no sound: enough to follow a service, not to judge video motion.
- Browsers keep the screen awake only for HTTPS pages, so a phone sleeps by its own settings.
- A later mobile app can use the same three requests: `/join`, `/screens` and `/screens/<id>/picture`.
