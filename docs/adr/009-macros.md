# ADR-009: Macros run through the action layer, one at a time

Date: 2026-12-25. Status: accepted. Issue 20.

## Context

A volunteer needs one press to do several things in order, and some of those should happen by themselves when a video or countdown ends. This must never surprise the operator in the middle of a service.

## Decision

- **A macro is a list of built-in steps.** Each step becomes ordinary show actions, so a macro can do nothing the operator can't. There is no step for Go Live or End show.
- **Macros live in the service file**, because their steps name its items. A template brings them along. Steps name items by id and Stage screens by name, and a new item never takes an id that a macro still names. Lower thirds are kept as words, since saved ones belong to one Mac.
- **Targets are checked before the first step.** If one is missing, nothing runs. If a later step still fails, the macro stops there, keeps what already ran and says both.
- **One macro runs at a time, and the operator wins.** Pressing another macro, taking a slide, clearing everything or ending the show drops the steps of a macro that is waiting. An automatic macro never interrupts one that is waiting: it is skipped and listed in the history.
- **Automatic macros need arming**, once for each opened service. Disarming also drops whatever is waiting.
- **One event runs at most one macro, once.** At the end of a video, the macro takes the place of the At end setting. If it can't run, At end happens as usual. When both a media end and the item it brings on have macros, the media end goes first.
- **No runaway chains.** A macro's own steps never count as "item shown". Media and countdowns remember which macros set them going, and none of those can start again from their end. Loops never end, so they trigger nothing.
- **Preview runs the same code on a copy of the show**, with waits skipped.

## Consequences

- A scheduler (issue 21) can call the same runner.
- History and arming are kept in memory only.
- Undo works on what the steps did, one at a time, not on the macro as a whole.
- A step type added later makes a service unreadable to older versions of the app, which say so instead of dropping the macro.
