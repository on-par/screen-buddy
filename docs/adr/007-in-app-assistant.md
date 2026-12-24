# ADR-007: The in-app assistant: your own key, one gate to the show, no Bible text

- **Status:** Proposed, Dec 24 2026 (spec 11, 10.6).

## Decision

1. **Your own key, one provider.** Claude, ChatGPT or Grok, through the Vercel AI SDK in the main process behind one port (`brain.ts`). The key is checked with the provider, encrypted with `safeStorage` and kept in `secrets.json`. If this Mac can't encrypt it, it is refused, never written in the clear. Pages only ever get the last four characters. Connecting another provider forgets the old key.
2. **One gate.** The model can only name an action from the catalog (`catalog.ts`). `gate.ts` checks the input, the scripture guard and the 20 calls a turn, then runs one of the show's own actions through `act`. No tool reaches keys, settings, MCP clients or files.
3. **Ask by effect, not by name.** The gate runs the pure `apply` on a copy of the state and compares what every live screen shows, what is playing, and what follows the playing video by itself. Go Live, End show and live actions on air ask. So does any edit whose copy differs. Only `answer`, sent by the control window's main frame, can approve. A card ends after 60 seconds, or as soon as its sentences stop being true.
4. **What the app holds is data.** Tool results go to the model between random markers it can't forge. The prompt says so too, but the gate is what protects the show.
5. **No Bible text.** `scripture-guard.ts` refuses text that looks like scripture, from signs: a reference beside prose, verse numbers, well-known verses, or prose after the operator asked for a passage. It refuses when unsure.
6. **Activity log.** The assistant, MCP clients and the operator's Go Live, End show and Clear all, in `activity.json`: 500 entries, 30 days, secrets hidden before writing. Undo is offered while that edit is the show's latest.

## Consequences

- The guard has no Bible to compare with. It can refuse an honest song that shares a verse's words, and can miss a little-known verse nobody asked for, or one in another language. When a Bible is bundled, compare with that.
- `assistant-main.ts` is the thin adapter. The rest is tested with a fake provider. In e2e, `SCREEN_BUDDY_ASSISTANT_SCRIPT` names a script of replies and a fixed test cipher replaces the keychain; packaged builds ignore both. No test calls a real provider.
- A new show action is out of the assistant's reach until it is added to the catalog. If it puts words on a slide, its entry needs `writes`, or the guard never sees them.
- Panel tabs are the `TABS` list in `AssistantPanel.tsx`. Check goes there.
