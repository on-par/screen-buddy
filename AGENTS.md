# AGENTS.md

How to work in this repo, for coding agents and people.

## Layout

- `apps/screen-buddy`: the Electron app. `src/main` (main process: show state, action layer, outputs), `src/shared` (types and pure functions used by main and the pages), `src/preload` (one preload per window), `src/renderer/control` (React), `src/renderer/output` (plain TS + WebGL2, no framework), `src/renderer/compositor.ts` (shared by outputs and previews).
- Lyrics and styling are pure modules: `src/shared/lyrics.ts` (spec 8 split), `src/shared/style.ts` (lyric style shape, validation, resolution, layout), `src/main/songs.ts` (songs from lyrics, the empty service) and `src/main/styling.ts` (style actions). `src/main/amazing-grace.fixture.ts` is the Amazing Grace test fixture. `src/main/sample-service.ts` is the sample Sunday (first launch, Open sample service).
- Song import: `src/shared/song-import.ts` turns ProPresenter text and SongSelect `.txt`/`.usr` into labelled lyrics plus credits; `src/main/song-files.ts` reads the picked files and matches them to the library. The review (`SongImport.tsx`) sends `import_songs`, which only adds to the library.
- `src/shared/hold.ts` is the Black and Logo hold: outputs draw it in front of the snapshot, so it never touches the service. The logo image is kept in `workspace.json`.
- `src/shared/shortcuts.ts` lists the shortcuts for the `?` help and the tooltips. Keys are handled in `src/shared/keys.ts`, `App.tsx`, `SlideGrid.tsx` (⌘F), `ServiceList.tsx` (⌥↑, ⌥↓), `AssistantDock.tsx` (⌘J) and `ShortcutsHelp.tsx` (`?`): change the list and the handler together (`shortcuts.spec.ts` checks the Show keys).
- Saving: the service is a `.screenbuddy` file (`src/main/service-file.ts`: format, relative media paths, checks). `src/main/service-session.ts` does ⌘S, the recovery file (`recovery/session.json`, 2 s after a change, gone after a clean quit), "Restore last session?" and the quit questions. The data folder keeps `songs.json` (library) and `workspace.json` (screens, all-songs style, recent services, the logo, saved lower thirds, themes, how scheduled actions went) (`src/main/saved.ts`). Service templates are the same files in the data folder's `templates/`, named by file name; `open_service` with `template: true` starts an unsaved copy. At start the app reopens the last service file. e2e runs pass `--user-data-dir` so they never touch the real one, and stub the native Save and Open dialogs (`pickNext` in `e2e/app.ts`).
- Spelling (spec 12): one engine in main (`src/main/spelling.ts`: nspell plus the bundled dictionaries, church words and `spelling.json`), used by the live underlines, the word menu and Check service. Text that ends up on a screen uses `SpellInput` or `SpellTextarea` (`src/renderer/control/spelling/`); a plain field stays unchecked. Check service's rules are pure (`src/main/check-rules.ts`); `src/main/check-service.ts` runs the passes, asking the control window which slides are too long and which fonts are missing, and `src/main/spelling-main.ts` is the IPC.
- Unverified lyrics are lyric slides the assistant created or edited and nobody has reviewed (`src/main/unverified.ts`). An assistant's door calls `show.act(action, 'assistant')`; `apply` marks the slides, Check service lists them, and only the operator's `mark_lyrics_reviewed` clears them.
- Service sections (ADR-011): `src/shared/groups.ts` and `src/main/groups.ts` call them groups, because a song's verses are `sections`. `service.items` stays flat and in play order. New items get their place in `placeAdded`, so an action that adds one needs no section code. An empty slot is an item with no cues.
- Scripture: `src/shared/passage.ts` turns a typed reference into slides, `src/main/bible.ts` reads the text in `resources/bible/` (source, licence and checksum in its README; never edit the text). `add_scripture` is the action.
- Designed slides and themes (issue 18, ADR-010): `src/shared/design.ts` (what a design is, placement, filling in), `src/shared/design-edit.ts` (the designer's draft: moving, snapping, undo) and `src/main/designs.ts` (checks and actions). A theme is copied onto a slide, never linked. `DesignEditor.tsx` designs a slide or a theme, `ThemePicker.tsx` applies one, and `compositor.ts` draws a design in one piece.
- Stage screens: `src/main/stage.ts` (what each screen shows, the private message) and `src/shared/stage.ts` (views and where the parts go).
- Macros (issue 20, ADR-009): `src/shared/macro.ts` (steps and checks) and `src/main/macros.ts` (runs them through the action layer, one at a time). They are saved in the service. `outputs.ts` only keeps time: it reports `MacroDue`, `MediaEnded` and `TimerFinished`. New item ids must pass `isFreeId`, so a macro never points at the wrong item.
- Schedule (issue 21, ADR-013): `src/shared/schedule.ts` (shapes, checks, time zones and dates) and `src/main/schedule.ts` (what is due, skips, missed ones, the rehearsal). It runs actions through the macro runner, only while Auto is on. The schedule is saved in the service; which occurrences are done is in `workspace.json` (`scheduleLog`), so none runs twice.
- Stream screens: `src/main/stream.ts` (the livestream's picture, made only from the Full one) and `src/shared/stream.ts` (choices, key colors, where small words go). ADR-008.
- `examples/`: example `.screenbuddy` files, checked by the `schema` stage.
- `src/main/media/`: media cues, the default background, the `sb-media` door, the audio window and the sound output port (ADR-005). `src/renderer/audio/` is the hidden audio window; `src/renderer/media-pool.ts` holds each page's muted media elements.
- `src/main/assistant/`: the in-app assistant (ADR-007). `catalog.ts` is all it can do, `gate.ts` proposes edits, asks for the rest, `scripture-guard.ts` refuses Bible text, `session.ts` is the chat, `vault.ts` the keys, `activity.ts` the log. A catalog entry that edits items needs `staged`, and one that puts words on a slide needs `writes`. Lyrics it wrote carry `unverified` on the slide until the operator rewrites or reviews them. The panel is `src/renderer/control/assistant/`. e2e scripts the provider with `SCREEN_BUDDY_ASSISTANT_SCRIPT`; no test calls a real one.
- Show's main area is `SlideGrid.tsx` (one `SlideTile` per cue), with `MediaBin.tsx` under it; pictures of the screens are on the Screens tab only. A slide's own `background` wins over its song's; `service.mediaBin` keeps files nothing uses yet.
- Finished PDF decks (issue 15): `src/shared/deck.ts` (page review, limits, messages), `src/renderer/control/deck-pdf.ts` (pdf.js draws pages, loaded only when a deck opens; its fonts, character maps and decoders ship in the build) and `src/main/media/deck-import.ts` (keeps page pictures in the data folder's `deck-pages/`, adds them in one `add_deck`). Notes PDFs are read as text by `src/main/notes-read.ts`.
- Watching from other devices (ADR-006): `src/main/watch.ts` is the view-only web server (off by default, own port and keys, never the MCP ones), `src/main/watch-pictures.ts` asks the output windows for JPEGs only while someone watches, and `src/renderer/watch/` is the page it serves, bundled into main as text. Stage pictures say they are private, and are withheld unless the operator shares them.
- LAN control (ADR-012): the contract for the iPad and iPhone app, with no server yet. `src/shared/control-api.ts` has the frozen wire shapes, `src/shared/catalog.ts` which action may come in by which door, and `src/main/dispatch.ts` checks that before `show.act`. A new action stays off the LAN until it is in `CATALOG`. The golden files in `src/shared/control-fixtures/` must equal those under `apps/screen-buddy-ios/`: change `control-api.fixture.ts` and rewrite both (its header says how). Never add a `package.json` under `apps/screen-buddy-ios/`.
- Updates (ADR-014): `src/main/auto-updater.ts` (check, download, install; only the packaged app gets a real updater), `src/shared/update.ts` (messages and what the card shows) and `UpdateCard.tsx`. `src/release/` holds the release checks used by `build/afterAllArtifactBuild.cjs`, `scripts/release.mjs`, `scripts/verify-update-feed.mjs` and `scripts/ci-signing.mjs`; Node runs it directly, so use only type syntax it can strip.
- Keeping the show up: `src/main/stay-awake.ts` (the Mac stays awake while live, or while the schedule waits), `src/main/retry.ts` (brings a crashed page back, a few tries only: outputs, whose dead window stays up as a black cover, the control window, the audio window) and `src/main/log-file.ts` (keeps the warn lines on disk).
- `src/main/help-menu.ts` is the Help menu, and lists the only web addresses the app opens in the browser.
- Third-party licences: `resources/THIRD_PARTY_NOTICES.txt` ships in the app. After a dependency changes, run `node scripts/third-party-notices.mjs` (`notices.spec.ts` fails when the file is out of date).
- `site/`: the landing page, plain HTML and CSS with no build step. It stays `noindex` until launch.
- `packages/`: shared packages (`@buddy/*`), pure data and functions only. Empty in M0.
- `docs/adr/`: decisions.

## Verify

`scripts/verify` (or `npm run verify`) is the one gate. Stages, in order: typecheck, lint (oxlint, type-aware), schema (every `examples/*.screenbuddy` opens and saves back byte for byte; a format change must update the examples on purpose), test (Vitest with coverage, fails under 80% lines), e2e (build + Playwright `_electron` smoke, headless). It stops at the first failure and names the stage. Run it before every push. Name stages to run only those (`scripts/verify lint test`). Two stages run only when named: `mutation` (Stryker, break at 80%, paused for now) and `package` (the macOS build, then `smoke`: `e2e/packaged.smoke.ts` launches the built `.app` with a temporary data folder; Mac only, and its windows show for a few seconds because the packaged app ignores the test seam). `scripts/verify smoke` tests the `.app` already in `dist/`, signed or not.

e2e runs headless by default (`SCREEN_BUDDY_HEADLESS=1`: windows open and draw but never show or take focus). `E2E_HEADED=1` shows them.

The pre-commit hook (`.githooks/pre-commit`) runs `oxlint --fix` on staged TypeScript and stages the fixes. `npm install` turns it on (root `prepare` sets `core.hooksPath`).

CI runs on Linux, in two required checks: `verify-linux` (`scripts/verify typecheck lint schema test`) and `e2e-linux` (the e2e tests under `xvfb-run`, split over several runners). Both must pass before merging. CI checks no macOS window behaviour and builds no package: run `scripts/verify e2e` on a Mac before merging window changes.

`npm run package -w screen-buddy` builds an unsigned arm64 `Screen Buddy.app`, `.zip`, `.dmg` and `latest-mac.yml` into `apps/screen-buddy/dist` (electron-builder, with Electron at the version in `package.json`, no signing). Only `electron-updater` ships as a package; Vite bundles the rest into `out/`, so a new dependency is also excluded under `build.files`. `node scripts/verify-update-feed.mjs` then checks the update feed against the files.

## Release

`scripts/release patch` puts a new version on a branch for a pull request. On an up-to-date `main`, `scripts/release` tags that version and waits for the release workflow, which signs, notarizes and publishes. Try either with `--dry-run`. ADR-014 has the steps, the one-time setup and the secret names. The workflow file is not in the repository yet, and `scripts/release` refuses to tag without it. Never tag a release by hand.

## Rules

- Display logic goes through the `DisplayProvider` port (`src/main/displays.ts`), never Electron's `screen` directly. Sound outputs go through the `AudioOutputPort` (`src/main/media/audio-output.ts`); unit tests use `FakeAudioOutputs`. Unit tests use `FakeDisplays`; e2e tests use the JSON-file provider (`SCREEN_BUDDY_E2E=1` plus `SCREEN_BUDDY_FAKE_DISPLAYS`, ignored when packaged).
- Every change to the show goes through the action layer (`apply` in `src/main/show.ts`, spec 10.6 names). IPC is one door to it; new doors call the same actions.
- The files excluded from coverage (`index.ts`, `electron-displays.ts`, `output-window.ts`, `pages.ts`, `media/media-main.ts`, `assistant/assistant-main.ts`, `spelling-main.ts`, `src/preload/**`, `src/renderer/**`) stay thin adapters with no business logic: they render state and send actions.
- Tests describe behaviour a user could observe (which window opens on which display). No tests of private functions, internal state or call counts.
- No silent error swallowing: every catch or fallback logs one warn line with the identifier and the error code, never a body or a token.
- Renderers keep `contextIsolation`, `sandbox` and no Node integration. Permissions go through one rule (`mayUse` in `src/main/index.ts`): `local-fonts` for the control window only (Beckett Q-U); `media` and `speaker-selection` for the audio window only. Media loads only through the `sb-media` scheme; outputs are always muted.
- The look is shared with Sound Buddy and Booth Buddy. `src/renderer/control/buddy-tokens.css` is generated in `on-par/sound-buddy` (`packages/design-tokens`): change it there and copy the file here, never edit it. Stylesheets take colors from `tokens.css` only (`src/main/design.spec.ts` checks both).
- Pinned versions only, `package-lock.json` committed. Use the repo's binaries (`npm run`, `npx --no-install`); install nothing globally.
- Never commit with `--no-verify` or otherwise skip hooks. Never force-push or push to `main`.
- Docs are only this file, `docs/adr/` and `README.md`.
- Keep it simple: subtract before you add, no speculative abstractions.

## Deferred

- A separate `build` stage in verify (today the e2e stage builds).
- Looks and the routing UI (dragging layers, wires).
- Stream screens: NDI or SDI, frame-rate and dropped-frame readings.
- Stage screens: freeform layout, typing speaker notes, and a view that changes by itself at a section (today a macro on an item does it).
- Screens view: dragging, resizing, panning and zooming screen cards.
- Build: dragging a song's sections (service sections do drag). Undo for style, transition and macro edits.
- `list_fonts` as a catalog action (the control window lists fonts itself).
- The Lyric style panel's Background tab (A2). Its bright-background hint does not look at the background: it shows whenever shadow and outline are both off.
- Service file: the "Not saved" chip, Looks in the file (kept as an unknown field today), `createdAt`/`modifiedAt`.
- Service templates: moving them between Macs, File menu entries.
- Show: navigation shortcuts the operator can change, and a view with editing tucked away (issue 14).
- Check service's "Look sends nothing to any screen" waits for Looks; today it says when there are no screens.
- Assistant: the Check tab, Looks, routing, themes, adding and deleting single slides, and comparing with a real Bible in the scripture guard.
- The network API (ADR-012 has the contract only) and moving themes between Macs.
