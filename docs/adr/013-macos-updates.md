# ADR-013: Updates, signing and notarization on macOS

Status: accepted

## Context

Volunteers will not watch a releases page, so the app has to offer new versions itself. It also runs services: an update must never interrupt a live show, lose unsaved work or cover the slides. Sound Buddy already ships updates with electron-updater, signed with a Developer ID.

## Decision

- **electron-updater reads the public GitHub releases of `on-par/screen-buddy`**, so no token ships in the app. It installs the `.zip`; the `.dmg` is for people. Both have dotted names, because GitHub turns spaces into dots and the feed would then point at nothing.
- **Nothing downloads by itself.** One silent check runs when the control window has loaded, and **Check for Updates…** always answers. Download is a click. A downloaded update installs on Install & Restart, or on the next quit.
- **The offer is a card, not a dialog.** Dialogs stop the show's keys. This one never does.
- **Install & Restart asks the same questions as quitting** (live, unsaved work), before any window closes.
- **"Ready" waits for Squirrel.Mac**, not for electron-updater's own `update-downloaded`. That event comes before macOS has checked the signature, so a refused update would have offered a restart that did nothing.
- **During the restart, only the updater quits the app.** Quitting first would install the update but not reopen the app.
- **Only the packaged app updates**, and never with `SCREEN_BUDDY_E2E=1` or `SCREEN_BUDDY_HEADLESS=1`.
- **Builds are unsigned unless told otherwise.** `package.json` holds the hardened runtime and three entitlements; a release passes `-c.mac.identity="Name (TEAM)"`, `-c.mac.notarize=true` and `-c.forceCodeSigning=true` (without it, electron-builder only warns when it can't sign). electron-builder staples the app before it makes the `.dmg`, so `build/afterAllArtifactBuild.cjs` notarizes and staples the `.dmg` itself, and stops the build when it has no login for that. The `.dmg` is left out of `latest-mac.yml`, since stapling changes its bytes.

## Consequences

- macOS installs an update only over a signed app. An unsigned local build finds updates but can't install them.
- `src/release/` is plain TypeScript that Node 24 runs as it is, so the build hook and `scripts/*.mjs` share tested code without a build step.
- A release must hold the `.zip`, its `.blockmap`, the `.dmg` and `latest-mac.yml`. Run `node scripts/verify-update-feed.mjs` before uploading.
