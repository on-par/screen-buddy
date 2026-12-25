# ADR-011: Service sections and empty slots

Status: accepted

## Context

A service has parts: Pre-service, Worship, Sermon, Response. A volunteer should find a slide by its part, move things between parts, and start each week from a plan with gaps to fill. None of that may put a wrong slide on screen. Issue 14 asks for one ordered service, without nested playlists.

## Decision

- **Order stays one flat list.** `service.items` is always in play order. `service.groups` lists the sections, and each item names the one it is in (`groupId`). Cues, Next, Prev, Stage screens and the network API needed no new rules. The alternative, headings as items in the list, would have made every reader of `items` skip them.
- **"Group" in code, "section" in the app.** A song's verses are already `sections` in the code.
- **Items in no section come first.** The first item under no heading has nowhere else to be. Moving an item in the window never takes it out of the sections once every item is in one.
- **One place decides where new items go** (`placeAdded` in `src/main/groups.ts`), whichever way they were added: into the selected empty slot, else beside the selected item in its section, else at the end of the selected section.
- **An empty slot is an item without cues** (`kind: 'slot'`), so Next passes it by as it does a countdown. Adding a song, text, passage or media while it is selected replaces it. Timers never fill a slot.
- **Next runs on into the next section.** It does not stop at a boundary, not even before a sermon: a press that does nothing, or needs a second press, is harder to explain under pressure than one that always goes on. The Next preview names the section when the next slide is in another one.
- **Removing a heading keeps its items**, at the end of the section above, so the order never changes.
- **Collapsed is not saved.** It is how one operator looks at the list, not part of the service, and saving it would mark the service as changed.

## Consequences

- The file keeps `schemaVersion` 1. A service without sections or slots is byte for byte what it was. Older builds open a file with sections and ignore them, but refuse one with an empty slot.
- A stop at a section boundary can be added later as a setting on the section.
