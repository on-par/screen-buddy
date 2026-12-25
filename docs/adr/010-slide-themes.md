# ADR-010: Designed slides and themes

Status: accepted

## Context

A volunteer wants a sermon title, a verse or an announcement to look right without placing every item by hand, and to use that look again next week with other words and another photo (issue 18). Editing must never change what the audience sees by surprise.

## Decision

- **One idea: a theme.** A theme is a layout (text, pictures, shapes) with an optional background. There are no separate templates, layouts and masters to tell apart.
- **Themes are copied, not linked.** Using a theme copies it onto the slide, which can then be changed freely. Saving a changed theme offers to update the slides that still look the way it made them. Slides changed by hand and the slide on screen are left alone. The alternative, slides that follow their theme live, would let one edit change a slide on air or a service saved months ago.
- **The slide's words stay the slide's words.** One text field shows `content.lines`, so Edit text, Stage screens, search and MCP work as before. Other fields hold their own text or picture, are matched by name when the theme changes, and are never drawn while empty. A field marked "Same on every slide" belongs to the theme.
- **One 16:9 area on every screen.** Positions and sizes are percentages of a 16:9 area, centred on the output. On a 4:3 screen the design keeps its placement and cropping, and the background fills the rest. The editor, the previews and the outputs share one compositor.
- **Live slides change only when told.** `set_slide_design` and `apply_theme` refuse the slide on a live screen unless the caller passes `updateScreen`. MCP never passes it.
- **Where it is kept.** Designs are in the service file with ordinary media references. Themes are in `workspace.json`, for every service on this Mac.

## Consequences

- A theme's pictures are referenced on this Mac, and themes do not travel to another Mac by themselves. The slides made from them do, with the service file.
- Text shrinks to 60% of its size and is then cut off, as on other slides. The designer, the slide editor, the slide's tile in Show and Check service say so. Check service does not look at the spelling of a design's other fields; they are underlined while typing.
- A Stream screen shows the design only with full words on the room background. With small words, or over green or black, it shows the plain words: see-through shapes and soft edges would mix with the key color.
- No animation, no videos inside a design (a video can be the background) and no editing by several people at once.
