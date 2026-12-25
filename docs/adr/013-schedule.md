# ADR-013: A schedule runs macros by the clock, never twice and never late

Date: 2026-12-25. Status: accepted. Issue 21.

## Context

A volunteer sets up Sunday once: announcements at 8:30, a countdown at 8:55, the welcome slide ready at 9:00. It must not surprise anyone: not after a restart, a nap, a clock change or in the wrong service.

## Decision

- **A scheduled action is a macro or a single macro step.** It goes through the macro runner (ADR-009), so it can't start or end the show. Off air it runs, but says that nobody sees it.
- **The schedule lives in the service file**, so a template brings it along. Its items and macros are named by id, and a new one never takes an id the schedule still names.
- **One switch.** Auto arms macros and the schedule together, is off each time a service opens, and turning it off stops everything. There is no separate pause.
- **Each occurrence has a name**: the action's id, its local date, time and zone. What happened to it is written to `workspace.json` in the same turn, and a name that is there never runs again. Ids are made from the moment of creation, because every service file has the same service id.
- **On time or not at all.** An action may be 30 seconds late. Older ones are reported as missed, and of several that came due together only the newest runs. The clock is looked at every 5 seconds at least, because it can jump and timers stop during sleep.
- **Opening a saved service reports what it missed in the last 2 hours**, once. New services and ones from a template missed nothing.
- **Local times follow the Mac's clock** unless a zone is chosen. In a repeated hour the first one counts. A time that is jumped over moves on by the jump, as calendars do.
- **At the same time, the list's order counts.** A scheduled action never interrupts a macro that is waiting; it is skipped. Both are shown ahead of time.
- **Getting an item ready only selects it.** Next still follows the live slide, so a timed action never changes what Space does in the middle of a song.
- **Skipping is a date on the action**, saved with the service, so it can be planned and taken back.
- **A rehearsal runs a whole day on a copy of the show** through the same code, with a clock of its own, from empty screens.

## Consequences

- Nothing runs while the app is closed. Calendar sync and starting the app in the background are left for later.
- The wrong service is only noticed when it has nothing scheduled today: only the open service's schedule is known.
- If `workspace.json` can't be written, an action could run again after a restart in the same 30 seconds.
- Over MCP the schedule can be read, rehearsed and skipped, but not changed or armed.
