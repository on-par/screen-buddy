# ADR-007: The in-app assistant: your own key, one gate to the show, no Bible text

- **Status:** Proposed, Dec 24 2026 (spec 11, 10.6).

## Decision

1. **Your own key, one provider.** Claude, ChatGPT or Grok, through the Vercel AI SDK in the main process behind one port (`brain.ts`). The key is checked with the provider, encrypted with `safeStorage` and kept in `secrets.json`. If this Mac can't encrypt it, it is refused, never written in the clear. Pages only ever get the last four characters. Connecting another provider forgets the old key.
2. **One gate.** The model can only name an action from the catalog (`catalog.ts`). `gate.ts` checks the input, the scripture guard and the 20 calls a turn, then proposes it, asks, or runs one of the show's own actions through `act`. No tool reaches keys, settings, MCP clients or files.
3. **Edits are a proposal.** An edit of an item or slide is worked out on a copy of the show and kept in the gate, never made. The proposal is a list of actions replayed on the show as it is now, so an unrelated change does not end it; a change to an item it is about does. The ProposalCard shows what goes, what comes and which live screens change. **Apply** sends `apply_edits`: all of them or none, and one Undo. **Discard** drops them.
4. **Everything else asks.** Live actions on air, and at any time Go Live, End show and what one checkpoint can't undo together (new or opened service, screens, transition, undo, redo), wait on the ConfirmCard. The gate finds what changes by comparing what every live screen shows, what is playing, and what follows the playing video by itself. Only `answer`, sent by the control window's main frame, can approve. A card ends after 60 seconds, or as soon as its sentences stop being true.
5. **What the app holds is data.** Tool results go to the model between random markers it can't forge. The prompt says so too, but the gate is what protects the show.
6. **No Bible text.** `scripture-guard.ts` refuses text that looks like scripture, from signs: a reference beside prose, verse numbers, well-known verses, or prose after the operator asked for a passage. It refuses when unsure.
7. **Unverified lyrics.** A song slide the assistant writes or changes carries `unverified: true` in the service file and the library. The gate and the MCP door both act as `'assistant'`, and `apply` does the marking (`src/main/unverified.ts`), so there is one rule for both. It clears when the operator puts their own words on the slide or marks it reviewed (`mark_lyrics_reviewed`); touching up a line keeps it. Check service lists what is left.
8. **Activity log.** The assistant, MCP clients and the operator's Go Live, End show and Clear all, in `activity.json`: 500 entries, 30 days, secrets hidden before writing. Undo is offered while that edit is the show's latest.

## Consequences

- The guard has no Bible to compare with. It can refuse an honest song that shares a verse's words, and can miss a little-known verse nobody asked for, or one in another language. When a Bible is bundled, compare with that.
- `assistant-main.ts` is the thin adapter. The rest is tested with a fake provider. In e2e, `SCREEN_BUDDY_ASSISTANT_SCRIPT` names a script of replies and a fixed test cipher replaces the keychain; packaged builds ignore both. No test calls a real provider.
- A new show action is out of the assistant's reach until it is added to the catalog. If it edits items, its entry needs `staged` and the action a place in `EDITS` (`show.ts`). If it puts words on a slide, it needs `writes`, or the guard never sees them.
- Panel tabs are the `TABS` list in `AssistantPanel.tsx`. Check goes there.
