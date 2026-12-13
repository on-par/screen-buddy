# Screen Buddy

Lyrics and slides for worship, church and events. An Electron app for macOS that puts content on any number of screens.

Status: first Show view. Add screens on detected displays or as windows, click cues from a sample song, Go Live to open one output per screen. A screen whose display is unplugged goes lost and comes back when the same display returns.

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
