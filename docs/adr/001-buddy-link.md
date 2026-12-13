# ADR-001: Buddy link (cross-app messages between Buddy apps)

- **Status:** Draft, reviewed by Beckett Dec 13. Not in the MVP.
- **Decision owner:** Beckett. Drafted by Pixel from Beckett's decision, Dec 13 2026.
- **Repo:** on-par/screen-buddy, saved at `docs/adr/001-buddy-link.md`. Schema lives in `packages/buddy-link` (`@buddy/link`).
- **Scope:** Screen Buddy and Sound Buddy first, any Buddy app later.

**How to read this:** items marked **Decided** come from Beckett (the original decision, and his review on Dec 13). Items marked **Open** wait for the bridge ADR.

## Context

Patrick wants the Buddy apps to talk to each other on the same network. First use: when a song goes live in Screen Buddy, Sound Buddy recalls that song's mix scene. Both apps run on separate machines on one local network, and both must keep working with no internet and no link.

## Decision

1. **Transport. Decided.** JSON messages over WebSocket, on the local network.
2. **Discovery. Decided.** Bonjour/mDNS, service type `_buddy._tcp`. Each app advertises itself and browses for others.
3. **Versioned schema. Decided.** Every message has a schema version. The schemas live in `packages/buddy-link` as JSON Schema, with generated TypeScript types, a validator and example messages. They are the contract; both apps import them.
4. **OSC. Decided.** OSC support comes later, as a second transport carrying the same messages. Not designed here.
5. **MVP. Decided.** The bridge (sockets, discovery, pairing) is **not in the MVP**. The MVP ships only the schema package and its contract tests. The Buddy link is not in the MVP. **By default** the app opens no listeners and makes no outbound connections. The control server (MCP and network API) and the AI assistant follow the network posture in the Screen Buddy spec (T7), are separate from the link, and have their own switch (the control server's switch is in Settings, spec §10). Nothing in this ADR turns them on.

## Details (Decided on Dec 13 unless marked Open)

### mDNS advertisement
- Service type: `_buddy._tcp`. Instance name: the app's display name ("Screen Buddy on Studio Mac").
- TXT records: `v` (highest message major version supported, e.g. `1`), `app` (`screen-buddy` or `sound-buddy`), `id` (stable instance UUID), `name` (display name).
- Port: any free port, advertised through mDNS (no fixed port). This is separate from the control server's port 7412.

### Envelope (every message)
```json
{
  "v": 1,
  "type": "cue.live",
  "id": "5f0c8a1e-2d3b-4d57-9a2e-0e5b6c8f1a11",
  "ts": "2026-12-13T10:42:07.120-07:00",
  "src": { "app": "screen-buddy", "instance": "b7c1…" },
  "payload": { }
}
```
- `v`: schema **major** version, integer.
- `type`: dotted name, lowercase.
- `id`: UUID, unique per message. Receivers may use it to drop duplicates.
- `ts`: sender time, ISO 8601 with offset. Informational only. Receivers never order messages by it.
- `src`: who sent it.

### Message set for v1
| type | direction | payload | meaning |
|---|---|---|---|
| `hello` | both, first message on connect | `{ app, name, versions: [1], capabilities: [] }` | Introduce yourself and the major versions you speak. |
| `hello.ack` | reply | `{ version: 1 }` | Agreed major version. If none in common, send `error` with code `unsupported_version` and close. |
| `ping` / `pong` | both | `{}` | Keepalive every 5 s. 3 missed means the peer is gone. |
| `show.state` | Screen Buddy to others | `{ onAir: boolean }` | The show went on air or off air. |
| `cue.live` | Screen Buddy to others | `{ song: string, section: string, itemId: string, slide: number, slides: number }` | A cue went live. Example: `{ "song": "Amazing Grace", "section": "Verse 2", "itemId": "…", "slide": 3, "slides": 8 }`. Sent only when on air. |
| `cue.clear` | Screen Buddy to others | `{}` | The Slide layer was cleared. Receivers must not change anything because of it (it does not mean "song ended"). |
| `sound.scene` | Screen Buddy to Sound Buddy | `{ song: string, scene: string, itemId: string }` | A song that has a Sound Buddy scene went live. Sent only when on air. Without it Sound Buddy would have to map song titles to scenes itself. |
| `error` | both | `{ code: string, message: string, ref?: string }` | Something was refused. `ref` is the `id` of the message it answers. |
Later, not v1: Sound Buddy to Screen Buddy messages (e.g. scene recalled, so Screen Buddy can show a confirmation), remote Next and Prev.

### Rules
- **Unknown `type`:** ignore it. **Unknown fields:** ignore them. Both keep old apps working with newer ones.
- **Major version change** = breaking. Minor additions never need a bump. Apps list the majors they speak in `hello` and use the highest common one.
- **Never block the show.** A sender never waits for an answer before doing its own work. A receiver that is slow or gone does not delay the sender's screens or audio.
- **Reconnect:** exponential backoff from 1 s to a 15 s cap. Discovery decides who to reconnect to.
- **Idempotent:** replaying a `cue.live` must be safe.
- **Off by default in the UI:** one switch turns the link off. Off means no advertising, no browsing and no sockets.

### Pairing and security
- The link is for the local network only. Binding to local interfaces does not by itself reject routed traffic, so **listeners accept connections only from local-network addresses** (loopback, private, link-local, IPv6 unique-local) and refuse the rest. No relay, no cloud. **Decided.**
- First connection needs **pairing**: **both apps show the same 6-digit code and each side confirms "codes match"** (this is the user-facing text in the Screen Buddy spec, §18). The result is a shared secret per pair of instances. **Decided.**
- The secret is stored with Electron **`safeStorage`** (async API: `encryptStringAsync` / `decryptStringAsync`), which keeps its key in the macOS Keychain, in a file in userData. There is no custom Keychain module. `safeStorage` needs a stable code signature on macOS to avoid repeated Keychain prompts, so this ties to signing (deferred). **Decided.**
- After pairing, every connection proves it holds the secret (challenge and response in `hello`). Unpaired peers can be seen in discovery but receive no show data. The proof itself is a placeholder. **Open:** plain `ws://` on the LAN plus this proof, or `wss://` with per-instance certificates. This is decided in the bridge ADR, before any socket code is written. The schema does not depend on it.
- **Local Network permission.** From **macOS 15**, macOS asks for Local Network access the first time an app does a local network operation such as browsing Bonjour. The bridge release adds `NSLocalNetworkUsageDescription` and `NSBonjourServices` (listing `_buddy._tcp`) to Info.plist, and the app explains why before the user turns the link on. The MVP needs neither for the link, because it does no discovery. (The MVP's control server has its own `NSLocalNetworkUsageDescription`, spec §1.1.) **Decided.**

## Package contents (`packages/buddy-link`)
- `schema/envelope.schema.json` and one JSON Schema per message type.
- Generated TypeScript types and a validator function (`validate(message)` returns either a typed message or a list of problems).
- `examples/valid/*.json` and `examples/invalid/*.json` (invalid ones carry a note on why).
- Contract tests (behavior only): every valid example validates; every invalid one is rejected; an unknown field is ignored; an unsupported major is refused.
- No sockets, no mDNS, no Electron imports.

## Consequences
- Both apps can build against the schema before any network code exists.
- The bridge becomes a later change with one clear contract, and OSC can reuse the same messages.
- Staying local-only and pairing-first keeps the paid Sound Buddy safe from stray traffic, at the cost of one pairing step.

## Alternatives considered
- **OSC first:** common in audio and lighting tools, but it has no built-in versioning or discovery for this use. Kept as the later transport.
- **HTTP webhooks:** one-way, needs fixed addresses.
- **Typed IP address entry instead of mDNS:** works, but church volunteers should not need to find an IP.
- **MIDI:** too narrow for song and section names.

## Open
- `ws://` plus pairing proof versus `wss://` (bridge ADR).
- Whether the first release of the bridge needs the "Sound Buddy to Screen Buddy" direction.
- Who owns the schema when the Buddy monorepo exists (merge ADR, later).
