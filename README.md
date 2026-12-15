# Screen Buddy

Lyrics and slides for worship, church and events. An Electron app for macOS that puts content on any number of screens.

First launch previews Amazing Grace. Choose Use a window to rehearse, or add a detected display. Choose Full for the audience or Stage for current and upcoming words and a clock. Click Lower third or Overlay in Layers to put up a name, a clock, a message or a countdown; a Countdown item has Start in its card. F3 and F4 clear them. Go Live opens the outputs. Screens lets you move or rename them. A disconnected display automatically rejoins the current cue when it can be identified safely.

## Run

```sh
nvm use          # Node 24
npm ci
npm run dev --workspace screen-buddy
```

## Verify

```sh
scripts/verify   # or: npm run verify
```

Runs typecheck, lint (oxlint), unit tests with an 80% line-coverage gate, the Electron smoke test and mutation testing, and stops at the first failing stage.

## Licence

MIT. See [LICENSE](LICENSE).
