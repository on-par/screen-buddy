# Screen Buddy

Lyrics and slides for worship, church and events. An Electron app for macOS that puts content on any number of screens.

Status: M0 scaffold. The app opens a control window and one output window that clears to a solid colour.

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
