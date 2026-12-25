# ADR-012: One LAN control server for MCP and the iPad and iPhone app

- **Status:** Accepted as the frozen contract, API 1.1, Dec 25 2026 (Lane 5, Wave 0). Nothing here listens yet. Wave 0 adds the shapes, golden files, action catalog and `dispatch`. Wave 1 adds pairing, the Mac's identity and Bonjour as modules (`src/main/control/`), and sends the control window and MCP through `dispatch`. Wave 2 builds the server. Changed in Wave 1: starting and stopping the livestream is not for devices, `go_to_cue` takes a `slideId`, and the pairing codes and QR code.

## Context

A volunteer wants to run the show from an iPad: take cues, clear layers, hold on Black, message the stage. Later, Patrick wants to fix a typo on a slide from it during a service. MCP already controls the show on port 7412 and Watch shows it on 7413. A third control port would mean a third firewall prompt and certificate, and a second copy of the rules about who may do what.

## Decision

1. **One control server on port 7412** (`control-server.ts`, Wave 2): one listener, one TLS certificate, one Bonjour advertisement, one firewall port. The path decides who answers.
   - `POST /mcp` goes to `mcp.ts` with its own Bearer token and the replies it gives today. On this Mac only, its address is still `MCP_URL`.
   - `/api/v1/*` is for paired devices.
2. **Port 7413 stays Watch's alone** (ADR-006). It is view-only and has its own keys. No control path is ever served there, and no Watch path here.
3. **One catalog, one seam.** `dispatch` (`src/main/dispatch.ts`) checks the door and scope in `src/shared/catalog.ts` and then calls the show's own `act`. The control window and MCP go through it, and the LAN will from Wave 2. The in-app assistant is not a door: it keeps its own catalog and gate (ADR-007).
4. **A paired device runs the show; it does not start or end it, and it does not edit the service.** `go_live` and `end_show` stay at the Mac, so nobody can take the screens off air from an iPad. `set_stream_running` is not for devices either: only the Mac, or an MCP client, starts and stops the livestream. The one exception to editing, `update_slide_text`, is reserved below and off until the operator allows it for that device.

The wire shapes are `src/shared/control-api.ts`. The golden files in `src/shared/control-fixtures/` are the same contract for Swift, copied byte for byte to `apps/screen-buddy-ios/Packages/ScreenBuddyCore/Tests/ScreenBuddyCoreTests/Fixtures/`.

## Network

- **Off at every start**, like MCP and Watch. MCP and remote control have separate switches. The listener runs while either is on, and the path of one that is off answers 404.
- **Two modes, as MCP has today.** "This Mac only" is HTTP on `127.0.0.1` and serves only `/mcp`. A LAN address is HTTPS on that one address and serves both paths. There is never a listener on all addresses, and never plain HTTP on the LAN. Turning remote control on moves a local MCP client to the HTTPS address, as LAN MCP does today.
- **Who may connect:** only devices in the private subnet of the chosen address (`subnetFor`). `Host` must be exactly the endpoint's. An `Origin`, if sent, must be the endpoint's own. Anything else gets 403 without a body, before any token is read.
- **No CORS headers.** The version header also makes browsers ask first, and they get no permission.
- **Bonjour:** `_screenbuddy._tcp`, only in LAN mode with remote control on. TXT: `v=1`, `id=<host id>`, `path=/api/v1`. It carries no code, token or service name. The Buddy link's `_buddy._tcp` (ADR-001) is something else.

### TLS and pinning

The Mac keeps one private key, encrypted with `safeStorage` in a file only its user can read, and makes a certificate from it for the address in use. If the key can't be read, remote control says so and does not make another by itself. "Reset identity" does: it makes a new host id, key and certificate, and unpairs every device just before they replace the old ones. A device pins the SHA-256 of the public key (SPKI, DER), written as 64 hex digits, not the certificate, so a new address or an expired certificate does not break its pairing. It accepts that key only and never falls back to the system's trust. MCP clients get the certificate and its fingerprint as today.

- **By QR code,** the pin comes from the Mac's screen, so the first connection is already checked.
- **By typing the six digits,** the device trusts the key it first sees. It shows the first 24 digits of the pin in groups of four, the Mac shows the same, and the person compares them before the code is sent. Fewer would not do: the key never changes, so someone on the network could take weeks to make another key that starts the same way.

## Versions

- Every `/api/v1` request sends `X-ScreenBuddy-Api: 1`. Every response says `X-ScreenBuddy-Api: 1.1`. A missing or different major gets 400 `unsupported_version`. `/mcp` has its own version header.
- Within major 1, fields, codes, capabilities, scopes and frames are only added. A client ignores what it does not know. Anything else needs `/api/v2`.

## Pairing and access

- **The operator opens pairing** at the Mac and chooses what the new device may do. The Mac shows six digits and a QR code: `screenbuddy://pair?v=1&host=<address>&port=7412&id=<host id>&name=<Mac's name>&fp=<pin>&key=<key>`. `fp` is the SPKI pin above. Values are percent-encoded; a space is `%20`, never `+`. `key` is 32 random bytes in base64url, so the QR code never shows the digits. Digits and key last two minutes, and using either replaces both, so each pairs one device. New ones show until the operator closes pairing. **Open for Wave 2:** `PairRequest` has only `code`, six digits, and needs an added way to send `key`.
- **Scopes:** `read` (state, service, pictures, events), `live` (run the show) and `edit` (change a slide's words). Every paired device has `read`. `live` starts on. **`edit` starts off, and only the operator can turn it on, at the Mac.**
- `POST /api/v1/pair` may name `scopes`. The device gets those the operator also allowed, never more. Without `scopes` it gets all the operator allowed. A scope this Mac does not know is ignored, so a newer app can still pair.
- **The token** is 32 random bytes, sent once. The Mac keeps its SHA-256 hash with the device's name, scopes and dates, and compares in constant time. The device keeps it in the Keychain. It goes in `Authorization: Bearer`, never in a URL.
- **Scopes are looked up for every request**, so a change at the Mac counts from the next one. The device hears it in an `access` frame.
- **Removing a device** at the Mac, or `DELETE /api/v1/session` from the device, deletes the hash and closes its sockets with 4401. Pairings outlast a restart.
- **MCP stays separate.** Its token is new each session, is never accepted on `/api/v1`, and a device token is never accepted on `/mcp`. An MCP caller has every scope, and `mcp-tools.ts` still decides which tools exist.
- A paired device can read the lyrics and the private Stage message. The pairing sheet says so. It never gets a picture of a Stage screen.

## Requests

JSON, except pictures. All but `hello` and `pair` need the token.

| Request | Scope | Answer |
|---|---|---|
| `GET /api/v1/hello` | none | `HelloResponse`: host, version, capabilities, whether pairing is open. Nothing about the show. |
| `POST /api/v1/pair` | none | `PairRequest` → `PairResponse` |
| `DELETE /api/v1/session` | any | 204. This device is unpaired. |
| `GET /api/v1/state` | `read` | `ControlState` |
| `GET /api/v1/service` | `read` | `ServiceOutline` |
| `POST /api/v1/actions/{type}` | the action's | `ActionRequest` → `ActionResponse` |
| `GET /api/v1/screens/{screenId}/snapshot` | `read` | `image/jpeg` with its number in `X-Picture`. `?have=<number>` gets 204 when it is the same picture. 404 when the screen is private, not live or not there. |
| `GET /api/v1/events` | `read` | WebSocket |

- **Actions.** The show gets `{ ...args, type }`, with `type` from the path, so `args` can't name another action.
- **Pictures** are the ones Watch shows: both servers share one `watchPictures` in the main process, so more devices never mean more captures. Nothing goes through port 7413.
- **Stage pictures are never served on this port.** They show speaker notes. `preview` in `ControlScreen` says what a device can ask for: `live`, `off`, or `private` for every Stage screen, live or not. The server looks at the screen's layout before it asks for a picture, and at the picture's own `isPrivate` before it answers, also before a 204: one taken just before a Stage screen became Full is still private. Both answer 404 `not_found`, like a screen that is not there. Watch's switch for sharing Stage screens changes nothing here. 503 `no_picture` is only for a live screen with no private picture and none fresh enough yet.
- **Never sent:** Stage pictures, speaker notes, file paths, media URLs, keys, the operator's display, `detail` of an error.

### Limits

| What | Limit |
|---|---|
| Wrong pairing codes | 10 a minute from all devices together, then 429 |
| Actions | 20 a second per device, bursts of 40 |
| New pictures | 4 a second per screen, shared |
| Bodies | 1 KiB for `pair`, 128 KiB for others |
| Paired devices; sockets per device | 32; 2 |

A 429 carries `Retry-After`.

### Errors

`{ ok: false, code, error }`. `error` is a sentence to show, and the show's own sentence when the show refused. Devices decide by `code`.

| HTTP | Codes |
|---|---|
| 400 | `bad_request`, `unsupported_version` |
| 401 | `unauthorized`, `wrong_code` (also an expired or used one) |
| 403 | `pairing_closed`, `missing_scope`, `action_not_allowed` (this action is never for devices) |
| 404 | `not_found`, `unknown_action` (this version does not have it yet) |
| 405, 413, 415 | `method_not_allowed`, `too_large`, `unsupported_media_type` |
| 409 | `stale_command` (with `revision`), `stale_slide` (with `revision` and `current`) |
| 422 | `refused`: the show said no |
| 429, 500, 503 | `rate_limited`, `internal`, `no_picture` |

The server logs one line for each failure it catches: the client id and code, never a body, token or pairing code.

## Revisions and stale commands

`revision` goes up whenever `ControlState` or `ServiceOutline` changes, except for `now`. It starts at the time the app started, in milliseconds, so it also goes up across restarts.

- `liveRevision`: the last change of what Next, Prev and the video controls act on: the open service, on air, the live cue, which video or audio cue is active, and the cues Next and Prev would take. Those also change when the operator moves items, or selects another one with nothing live.
- `serviceRevision`: the last change of anything in `ServiceOutline`.

A tap can arrive twice, late, or after someone else acted. Three checks, in this order:

1. **Once.** The Mac remembers each device's last 256 `commandId`s and their replies for ten minutes. A repeat gets the first reply and does nothing.
2. **From this show.** A `baseRevision` above the Mac's `revision` gets 409 `stale_command`.
3. **Still about the same thing.** The action's `guard` says what must not have changed since `baseRevision`. `live`: `liveRevision`. `service`: `serviceRevision`. `none`: nothing. Otherwise 409 `stale_command`.

So a Next sent just as a video moved on by itself does not skip a slide. A device sends guarded commands one at a time, using the `revision` of the last reply as the next `baseRevision`. After `stale_command` it shows the new state and waits for the person. It never sends the command again by itself.

## Events

`GET /api/v1/events` upgrades with the same headers. A bad token or version is refused before the upgrade, over HTTP. Only the Mac sends messages: `{ v: 1, type, revision, ts, data }`.

| Frame | When | `data` |
|---|---|---|
| `hello` | first | `{ api, clientId, scopes, capabilities, state }` |
| `state` | the state changed | the whole `ControlState` |
| `service.changed` | the outline changed | `{ serviceRevision, documentId }`. The device asks for `/service` again. |
| `access` | the operator changed what it may do | `{ scopes }` |
| `revoked` | just before 4401 | `{ reason: 'host' \| 'device' }` |

- `state` is whole, never a patch, at most 20 a second, and only the newest waits for a slow device.
- Clocks are the Mac's: a device works out positions from `now` and `ts`, not its own clock.

| Close code | Meaning | The device |
|---|---|---|
| 1001 | remote control was turned off, or the app quit | looks for the Mac again |
| 4400 | it sent something this version does not take | does not retry |
| 4401 | it was removed or ended its session | forgets the token |
| 4408 | no answer to two pings (every 15 s), or over 1 MiB waiting | connects again |

## Actions and capabilities

A capability is true once the show has every action it needs (`computeCapabilities`). A device hides what is false. These are the actions of `show.ts` a device may send, all with scope `live` unless marked.

| Capability | Actions | Guard | State it shows |
|---|---|---|---|
| `cues` | `next`, `prev` | live | `live`, `onScreen`, `next` |
| | `go_to_cue` `{ itemId, cueIndex, slideId? }` | service | |
| `layers` | `clear_layer`, `restore_layer` `{ layer }`, `clear_all` | none | `layers[]`: `background`, `slide`, `lowerThird`, `overlay` |
| `hold` | `set_hold` `{ hold: 'black' \| 'logo' \| null }` | none | `hold`, `hasLogo` |
| `graphics` | `set_layer_content` `{ layer: 'lowerThird' \| 'overlay', content }` | service | `layers[].content`, `lowerThirds` in the outline |
| `countdownPause` | `set_countdown_paused` `{ paused }` | none | `pausedAt` in the overlay |
| `video` | `play_video`, `pause_video`, `restart_video`, `seek_video` `{ seconds, itemId, slideId }` | live | `video` |
| `music` | `fade_out_music`, `keep_music`, `stop_music` | none | `music`, `fadeAt` |
| `stageMessage` | `set_stage_message` `{ text, screenId, seconds? }`, `clear_stage_message` | none | `stageMessage` |
| `stream` | none: always false | | `screens[]` with layout `stream`: a device still shows the livestream's status |
| `macros` | `run_macro` `{ macroId }` | service | `macros` in the outline |
| | `stop_macro` | none | `macroRun` |
| `slideText` | `update_slide_text`, scope `edit`, **reserved** | none | `cues[].edit` in the outline |

- **`go_live` and `end_show`** are in the catalog for the control window only. A device gets 403 `action_not_allowed`, whatever its scopes. It still sees `onAir` and `screens[].status`.
- **`set_stream_running`** is for the control window and MCP. A device gets the same 403.
- **`go_to_cue`** with a `slideId` is `refused` when that place has another slide by now. A device should send it.
- **An action not in the catalog** is an edit for the control window and MCP, never the LAN. A new show action is therefore out of a device's reach until someone lists it.
- `undo` is not for devices: it would take back whatever the operator did last.
- `dispatch` only refuses. The control window's own rule about file paths (`pageMayAct`) and the MCP tool list stay in front of it.
- MCP acts as `'assistant'`, so its lyrics stay unverified (ADR-007). A paired device is a person and acts as the operator.

## Reserved: fixing a slide's words from a device

The shapes, scope and rules are frozen now so the iPad app can be built against them. `slideText` is false, and the action answers `unknown_action`, until `show.ts` has it.

- **One action.** `update_slide_text` is the only LAN action with scope `edit`, and a test keeps it so. It changes the words of one existing slide of a song or text item in this service. It never touches the library, sections, order, look or notes, and it adds or deletes no slide.
- **What it starts from.** Each song and text cue in the outline has `edit: { lines, stateRevision }`. `stateRevision` is opaque. The Mac works it out from the open service, the item, the slide and its words, so it differs whenever the words do and nothing else changes it. A section sung twice shows one slide in two cues, with the same `edit`.
- **Request:** `POST /api/v1/actions/update_slide_text` with `{ commandId, baseRevision, args: { itemId, slideId, lines, stateRevision } }`. `baseRevision` is accepted and ignored: an edit elsewhere must not block this one. A repeated `commandId` still gets the first reply.
- **200:** `{ ok: true, revision, liveRevision, serviceRevision, slide, onScreen }`. `slide` is the slide as kept, with its new `stateRevision`. `onScreen` is true when the show is on air and the slide is on the Slide layer, not cleared or held.
- **409 `stale_slide`:** the slide's `stateRevision` is not the one sent. Nothing changed. `{ ok: false, code, error, revision, current }` has the words now, and the person chooses: theirs again from the new `stateRevision`, or the new ones.
- **Otherwise** the rules of `update_slide`: lines are trimmed, blank ones dropped, and at least one must be left. The same words again succeed, change nothing and add no undo step. A slide that is gone is `refused`. On a live slide the new words show at once, like an edit in the control window.
- **Undo at the Mac.** The edit adds one entry, `{ slideText: { itemId, slide, by } }`: the slide as it was, and the client id. ⌘Z puts back that slide only, also on air, and Redo returns the edit. Other items, the selection, the live cue, the video clock and the library stay as they are. It must not use the ordinary checkpoint, which restores every item and the selection, and refuses while the item is on screen.

## Consequences

- Wave 2 needs a WebSocket server, which is not a dependency today. Bonjour is the system's own `dns-sd`, run as a child process.
- `mcp.ts` gives up its listener and certificate to `control-server.ts`. Its 16-connection limit has to grow for sockets.
- An unsigned build may ask for the Keychain again, and losing the key unpairs every device.
- Two people can now run one show. The stale checks stop accidents between them, not disagreements.
- A fix made on an iPad is in the service only. The library keeps the old words until someone changes them at the Mac.

## Alternatives considered

- **A port of its own for MCP or for this API:** more to allow in a firewall and explain to a volunteer, for two doors to the same show.
- **The iPad as an MCP client:** no live events, one shared token, and tools written for a model.
- **Adding control to Watch:** Watch is safe to share because nothing in it can control the show.
- **State patches:** smaller, but a missed one leaves a wrong picture of a live show.
