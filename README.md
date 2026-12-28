# Screen Buddy

Screen Buddy puts lyrics, Bible verses, slides, pictures and video on the screens at church. It runs on a Mac. One person builds the service during the week and steps through it on Sunday. The room, the people on stage and the livestream can each see their own version.

It is free and open source. This is a public beta: rehearse with it before you rely on it.

- [What you need](#what-you-need)
- [Install](#install)
- [Your first service in five minutes](#your-first-service-in-five-minutes)
- [Build a service](#build-a-service)
- [Macros](#macros) and [Schedule](#schedule)
- [Check spelling and the service](#check-spelling-and-the-service)
- [Run media and timers](#run-media-and-timers)
- [Stage screens](#stage-screens), [Livestream output](#livestream-output) and [Watch from a phone or laptop](#watch-from-a-phone-or-laptop)
- [Assistant](#assistant) and [MCP control](#mcp-control)
- [Before Sunday](#before-sunday)
- [If something goes wrong](#if-something-goes-wrong)
- [Development](#development)

## What you need

- A Mac with Apple Silicon (M1 or later). Intel Macs are not supported.
- macOS 13 or later.
- A display or projector for the room. You can try everything without one, in a window.

You do not need an account. The internet is only used to look for updates and for the assistant, if you turn it on.

## Install

1. Open the [latest release](https://github.com/on-par/screen-buddy/releases/latest) and download the file that ends in `.dmg`. If the page shows no release, the first one is not out yet.
2. Open the file and drag Screen Buddy to Applications.
3. Open Screen Buddy from Applications.

## Your first service in five minutes

The first launch opens a sample Sunday service: a countdown, a welcome slide, a hymn and announcements. Try it first. To get it back later, choose **File → Open Sample Service**.

1. In **Show**, choose **Use a window** at the bottom. A window stands in for the big screen.
2. Press **Go Live**. Press **Space** for the next slide and **←** to go back.
3. Choose **LIVE**, then **End show**.

Now make your own:

1. Choose **File → New Service**.
2. Open **Build**. Type a song title, paste the lyrics and choose **Add to service**. A blank line starts a new part. Labels such as Verse 1 and Chorus are read too.
3. Open **Show**. Choose **Add item → Scripture**, type `Psalm 23` and choose **Add to service**.
4. Choose **Add item → Text** for a welcome or the announcements.
5. Press ⌘S and give the service a name.
6. Connect the projector and choose **+ Add screen**. Choose **Full** for the room, then the display.
7. Click the first slide, press **Go Live** and use **Space**.

Press **B** at any time to cover the audience screens with black, and **B** again to come back. Press **?** to see every shortcut.

A screen can be one of three kinds. **Full** is for the audience. **Stage** shows the people on stage the words now, the words next and a clock. **Stream** is for a livestream. **Show** lists each screen and its state along the bottom. The **Screens** tab shows what each one is displaying, and lets you move, rename or remove them. A display that was unplugged comes back on the current slide when Screen Buddy can tell it is the same one.

## Build a service

Drag images, videos or audio from Finder onto the control window. Screen Buddy checks each file and appends playable cues in drop order, unless you drop on a slide or the media bin. Supported formats include PNG, JPEG, WebP, GIF, MP4, MOV, M4V, WebM, MP3, WAV, M4A, AAC, FLAC, OGG and Opus. Playback depends on the codec.

Right-click a slide in Show to edit its text, add a slide after it, duplicate it or delete it. **Edit slides** opens every slide of the song or text item: change words, add, duplicate, split at the cursor or delete, then save them together. Both work during a service. Typing never reaches the audience. When the slide on screen has changes, the button turns red and reads **Update screen** or **Save and update screen**, and the audience sees them when you press it. Use **Back** and **Next** at the top of the editor to keep the service moving. The slide on screen can't be deleted until you take another. Edits stay in this service unless you tick **Also update the song library**.

### Slide themes

Choose **Themes** above the slides to give them a ready-made look: **Sermon title**, **Scripture** or **Announcement**. Tick the slides, choose a theme and apply it. To add a new one, choose **Add item → Slide from a theme** and type its words. Then fill in the rest, such as the speaker's name or a photo. Empty fields never show on screen.

Right-click a slide and choose **Design slide…** to change how it looks. Add text, pictures, boxes and circles, drag to move or resize them, and use the arrow keys for small steps. Items snap to the middle, to each other and to the dashed safe margin. Choose **4:3** to see the slide on a squarer screen. Text that is too long, a missing picture and a missing font are listed under the slide. Nothing reaches the audience until you save. For the slide on screen, the button is red and reads **Save and update screen**.

**Save as a theme…** keeps the look for other slides and other weeks, without this slide's words. **Themes → Change theme…** changes a theme, and can also update the slides that still look like it. Slides you changed by hand stay as they are, and so does the one on screen. Tick **Same on every slide** for a church name or logo that belongs to the theme. Themes stay on this Mac.

### Song words

To paste a new version of a song's words or change its lines per slide (one to four), choose **Edit slides → Lyrics and order… → Edit lyrics**. Review the new slide breaks before saving to this service or updating the library song. This rebuilds every slide, so take another cue first if the song is on air.

To bring songs over, choose **Import songs** in Build, or **Song library → Import songs…** in Show, and pick one or more files:

- **ProPresenter**: export songs as text (`.txt`). Group labels such as Verse 1 become sections, and blank lines stay slide breaks, up to four lines a slide. A `Title:` line starts a song, so one file can hold many. Without one, the file name is the title. Native `.pro` files, backgrounds and formatting do not import.
- **SongSelect**: download the lyrics as `.txt` or `.usr`. Authors, copyright and the CCLI song number are saved with the song.

Review the songs before adding them. Importing never overwrites a library song: identical songs are skipped, and one with the same CCLI number, title or words is left out unless you tick it.

In Show, choose **Add item → Scripture** and type a reference such as `John 3:16-18`, `1 cor 13` or `Psalm 23`. **Preview** shows the passage as slides, each with its verses and translation. **Add to service** puts them after the selected item without changing what is live. The text is the [Berean Standard Bible](apps/screen-buddy/resources/bible/README.md), which is in the public domain and works offline.

### Save, open and move a service

**File → Save** (⌘S) and **Save As** (⇧⌘S) write a `.screenbuddy` file with the service order, songs, text, countdowns, styles, transitions, macros and schedule. Pictures, videos and sound stay where they are on this Mac, and the file points at them. Finish applying edits before saving. If a save fails, your work stays open. Choose **Try again**, or **Save As…** to put it somewhere else.

To take a service to another Mac, choose **File → Export Portable Presentation…**. It writes one `.screenbuddypack` file with the media inside. Fonts are not inside, so install them on the other Mac too.

Use **File → Open** (⌘O) or **New Service** (⌘N) while off air. Opening keeps this Mac’s screen assignments. Live cues, temporary graphics and playback positions reset. When Screen Buddy starts, it opens the last service file again. If it did not quit normally, it offers to bring back the work you had not saved. If you say no and the saved file turns out to be damaged or missing, **Open last autosave** still brings that work back.

### Organize the service in sections

In Show, choose **Add item → Section** and name it, such as Worship or Sermon. The first heading goes above the selected item and takes what follows it. Later ones start empty at the end, unless you choose otherwise under **Where**. Select a section to see all its slides, and what you add next goes into it.

- Drag items and sections to move them, or use **↑** and **↓**. With the list focused, the arrow keys walk through it and ⌥↑ and ⌥↓ move the row. Moving, renaming and collapsing never change what is on screen.
- **Next** runs on into the next section, and its preview names that section first. It skips headings and empty slots.
- **Ungroup** takes a heading away and keeps its items.
- **Add item → Empty slot** keeps a place for something that changes each week, such as Opening song. Select it and add a song, text, scripture or media to fill it.

Type in **Find a slide** (⌘F) to search every slide in the service by its words, its item or its part, such as `grace chorus`. Searching changes nothing on screen until you click a slide. **Back to live** returns to the item on screen.

### Reuse a service as a template

In Show, choose **Templates** in the Service panel. Name the current service, such as Sunday worship or Youth, and choose **Save template**. Choose a template from the same list while off air to start a new service with its order, sections, empty slots, styles, backgrounds, timers and transitions.

The new service is a separate copy. **Save** asks where to put it, and editing it never changes the template. To update a template, save a service under the template's name and confirm **Replace**. **Rename** and **Delete…** are beside each template in the list. Deleting asks first and can't be undone. Templates stay on this Mac and refer to media where it is now, so keep those files in place.

## Macros

A macro runs several actions in order with one press, such as fading the music, clearing the countdown and showing the first song.

1. In Show, choose **Macros** in the Service panel. Name the macro and add steps: show an item, go to the next slide, start a timer, fade or stop the music, change the Stage view, show a lower third, clear or bring back a layer, or wait.
2. Choose **Preview** to see what each step would do now and how the screens would look at the end. Nothing changes for real.
3. Choose **Save macro**, then press its button under the service order, or its number key (1 to 9).

- A macro checks every step first. If an item or Stage screen it needs is gone, nothing runs and it says which step to fix. Its button shows **!** ahead of time.
- While a macro waits, **Stop macro** drops the steps that are left. So does taking another slide, clearing the screens or ending the show: your own choice always wins.
- A macro can also start when an item is shown, when a video or audio cue ends, or when a countdown reaches zero. That happens only while **Auto** is on. Auto is off each time a service opens, and turning it off stops everything.
- At the end of a video, a macro takes the place of the video's **At end** setting, so the show moves only once.
- **Edit → Recent runs** shows what ran, what was skipped and why.
- Macros are saved in the service file, so a template brings its macros along. They can't start or end the show.

## Schedule

Set up a Sunday once: announcements at 8:30, a countdown at 8:55, the welcome slide ready at 9:00.

1. In Show, choose **Schedule** at the bottom. Choose what to do (show an item, get an item ready, start a timer or run a macro), a time, and the days it repeats or one date.
2. Choose **Rehearse** to go through a day now, step by step. It runs on a copy: the live screens never change.
3. On the day, open the service, press **Go Live** and turn **Auto** on. Auto is off each time a service opens.

- The bottom line shows the next action and how long until it runs. **Skip** leaves it out this one time; the action's page in **Schedule** can put it back. Turning **Auto** off stops everything at once, a waiting macro included.
- **Get an item ready** opens its slides without changing the screens. Click one to show it. Space still goes to the slide after the live one, so nothing jumps in the middle of a song.
- The schedule can't start or end the show, and it needs no internet. Screen Buddy has to be open, with the Mac awake. While Auto is on and something is coming up, Screen Buddy keeps the Mac from falling asleep by itself. While the show is live, it keeps the displays on too.
- Something missed, because the Mac slept or the service was closed, is reported and never made up for later. Nothing runs twice, even after a restart or when the clock goes back.
- Two actions at the same time run in the order listed. While a macro waits, a scheduled action is skipped, and the list warns about it ahead of time.
- When clocks change: a time that comes twice runs the first time, and a time that is jumped over runs that much later (2:30 becomes 3:30).
- **More options** has a last day, dates to skip, and a time zone. Without one, times follow the Mac's own clock.
- **History** shows what ran, what was skipped, missed or failed, and why. It stays on this Mac. The schedule itself is saved in the service, so templates bring it along.

## Check spelling and the service

- Words on slides, titles, lower thirds, messages and pasted notes are checked as you type. Right-click an underlined word for suggestions, **Ignore**, **Ignore in this service** or **Add to dictionary**. ⌘; goes to the next one. Spelling is checked on this Mac only, and nothing changes by itself.
- Open **Settings** (⌘,) to turn underlines off, pick English (US) or English (UK), leave out church words, or edit your personal dictionary.
- Open **Check service** (⇧⌘K) before you go live. It lists misspelled words, missing media, fonts that are not on this Mac, text that is too long, empty slides and screens with no display, each with a way to fix it. The number on the button follows the service.
- Lyrics an assistant added or changed over MCP are marked **Unverified** in Build and listed in Check service until you choose **Mark reviewed**.
- **Go Live** reminds you once per show when something needs a fix or is misspelled.

## Run media and timers

- In Show, choose **Media** (⇧⌘M, or **View → Media Bin**) to open the media bin under the slides. **Add media…** or a drop from Finder puts files in the bin without adding cues.
- Drag an image or video from the bin, or from Finder, onto a slide to play it behind that slide’s words. The next song slide goes back to the song’s background. On a text item it stays up until another slide brings its own. The live slide asks first. Choose × on the slide to take it off.
- Drag media from the bin into the service order to add it as a cue. You can also select a file in the bin and use its buttons: **Put on slide**, **Behind this song**, **Behind all songs**, **Add to service** or **Remove**.
- Select a song and choose **Background… → This song** in the bin to pick an image or muted looping video from disk. **Use default** removes that song’s override. **All songs** changes the default for songs without an override.
- Preview **Dim** from 0% to 80% for **This song** or **All songs**, then choose **Apply dim**. To remove dimming, choose **No dim** and apply it.
- Open **Layers → Opacity** to adjust Background, Slide, Lower third and Overlay independently. Changes appear immediately on live screens. Click a percentage to restore that layer to 100%.
- Choose **Lower third** in the Layers dock to prepare names ahead of time. **Save for later** keeps one on this Mac for every service without showing it. Choose a saved name to show it, or replace the one on screen. Set **Hide after** to take it down by itself after that many seconds, counted from when it shows and again from **Go Live**. Restoring it starts the time again.
- While off air, choose a sound output and start with the master volume low. In **Check service** or **Settings** (⌘,), choose **Play test tone** to hear a 440 Hz tone for 1.5 seconds. Going live stops the tone.
- Choose a sound output before playing audio. Taking an audio cue replaces the slide and keeps the background and overlays. Audio waits off air at the queued position until **Go Live**. Use **Unqueue** to prevent that start. Taking another cue stops the previous track. Clearing the Slide layer pauses it.
- Press **B** to cover the audience screens with black, or **L** for your logo. Press the same key again to bring the current slide back. Nothing underneath changes: you can move to another slide first, and video, sound and timers keep running. Stage screens keep the words. Choose the logo image in **Settings** (⌘, or the toolbar button). It stays on this Mac. Ending the show lets go.
- For background music, take or select an audio cue and turn on **Keep playing across slides**. The track repeats while you change slides, clear layers or switch views. Use **Fade out** (five seconds) or **Stop** (immediate) in the toolbar. **Keep playing** cancels a fade. Music goes quiet under a video or audio cue with its own sound, even while that cue is paused, and returns when it ends or you take another cue. End show stops the music. To turn the setting off while the music plays under another slide, stop the music first.
- Drag the video or audio timeline to preview the destination time. Release to seek or press Escape to cancel. With the timeline focused, use the left and right arrows for one second or hold Shift for five seconds. K toggles playback or queuing, R restarts and M toggles sound.
- Select a video and set **At end** to **Hold last frame** (the default), **Loop**, **Clear slide** or **Next cue**. The setting applies in rehearsal and live. **Next cue** holds the last frame if the video ends the service.
- Open **Timers** to start a preset or save a duration or local deadline in the service. One timer at a time occupies the overlay on Full and Stage screens, and on Stream screens set to show it. **Hide** keeps it counting. Duration timers can pause and resume. A deadline counts down to the next occurrence of the chosen local time.

## Stage screens

A Stage screen shows the current words large, plus the parts you choose. Open the screen's settings to pick a view.

- **Worship** shows the next slide, the title of the next item, the clock and a running countdown.
- **Sermon** shows the next slide, the item's speaker notes, the clock and a running countdown.
- Turn single parts on or off below the two views. Each Stage screen keeps its own choice on this Mac.

Speaker notes come from **Import sermon** in Build. While there is a Stage screen, **Stage message** on the toolbar sends a private line to one or all of them, until you dismiss it or for a set time. Notes and stage messages never appear on Full or Stream screens.

## Livestream output

A Stream screen sends the livestream its own version of the live slide: small words at the bottom, over a flat color that your video switcher replaces with the camera. The room keeps its full lyrics and background.

1. Connect the Mac to an HDMI input on the switcher or capture device. It appears as a display. Set it to 1920×1080 in macOS Display settings, at the frame rate your switcher uses.
2. In Screen Buddy, choose **Add screen → Stream**, then that display. To rehearse without a switcher, choose **Window on this Mac**. OBS can capture that window.
3. On the switcher, turn on a chroma key for green on that input. If it only has a luma key, open the screen's settings and set **Background** to **Black**.

In the screen's settings, choose how large the words are, and whether the stream gets names, pictures and videos, and the clock, countdown and messages. That last one starts off, so a message meant for the room stays there. While live, each change is confirmed first.

- **Stop** on the Stream screen's card, in **Screens**, closes only that output. The room and Stage screens carry on, and **Start** returns on the current slide. Stopping it, or ending the show, uncovers the Mac's desktop on that display, so turn off the key on the switcher first.
- If the switcher is unplugged, the other screens keep going, and the stream returns by itself on the current slide.
- Over green or black, changes always cut, layer opacity is ignored and words are white with a black edge, so the key color never shows through. Media placed behind a slide's words is a background, so the stream gets it only with **Background** set to **Room**.
- Speaker notes and stage messages never reach a Stream screen, and it has no sound. Send sound to the stream from your sound desk.

## Watch from a phone or laptop

A producer can see what every screen is showing from any device on the same network. Choose **Watch** on the toolbar, then **Turn on**. Scan the QR code with a phone's camera, or open the address shown and enter the 6-digit code. Tap a screen to make it larger.

- Watching can't change the show, and it is off each time Screen Buddy starts. Turning it off disconnects everyone, and turning it on again makes a new code.
- Stage screens stay private unless you tick **Include Stage screens**, because they can show speaker notes and private messages.
- Pictures update about four times a second, without sound. A picture that stops arriving is dimmed and marked.
- The device must be on the same network as the Mac. Guest Wi-Fi is often kept separate. The connection is not encrypted, so use a network you trust.

## Assistant

The assistant can build the service and run it with you. It uses your own account with Claude, ChatGPT or Grok, and your provider bills you.

1. Choose the sparkle button on the toolbar, then **Open settings**. Choose **Add API key** beside a provider and paste a key from its site. A chat subscription is not the same as API access. The key is encrypted on this Mac and only its last four characters are shown.
2. Ask in plain words, such as "Add a five minute countdown before the first song". The provider receives your messages and the parts of the service it reads.
3. Its edits are only a proposal. Read **Proposed changes**, then choose **Apply** or **Discard**. One Undo takes back everything you applied.
4. Live actions wait for you too: read the card, then choose **Allow** or **Deny**. It expires after one minute.
5. Lyrics it wrote are marked **Unverified**. Read them, then edit the slide or choose **Mark lyrics reviewed**.

**Activity** lists what the assistant, MCP clients and you did. Use **Undo** there while a change is still the latest. The assistant can't write or change Bible text, and it can be wrong about that in both directions: check anything it adds, and paste a song yourself if it refuses one.

## MCP control

MCP starts off. Choose **MCP** on the toolbar. For local use, keep **This Mac only** and choose **Enable MCP**. Copy the URL and token into a Streamable HTTP client with the header `Authorization: Bearer <token>`.

### Control from another computer

1. Join both computers to the same trusted private IPv4 subnet. In **MCP → Allow connections**, select the presentation Mac’s LAN address and choose **Enable LAN MCP**. Turn off an existing session first. Allow local network access and incoming connections if macOS asks.
2. Use **Copy URL** for the HTTPS endpoint on port 7412. Use **Copy PEM** to save the session certificate as `screen-buddy.pem` on the client. Compare `openssl x509 -in screen-buddy.pem -noout -fingerprint -sha256` with the fingerprint shown on the Mac. Configure the client to trust this certificate for this endpoint only.
3. Transfer the bearer token privately and set the same Authorization header as above. Start with `get_show` and `list_screens`.

**For clients that launch a command**, use this alternative with Node 24 on the other computer. Copy [screen-buddy-mcp.ts](apps/screen-buddy/src/main/screen-buddy-mcp.ts) there. Choose **Copy private JSON** on the Mac, transfer it securely, and save it in a file readable only by your account outside the repo. It includes the token, URL and certificate. Configure the MCP client with the following command and two absolute paths, replacing the examples.

```json
{
  "mcpServers": {
    "screen-buddy": {
      "command": "node",
      "args": ["/path/to/screen-buddy-mcp.ts", "/private/path/to/connection.json"]
    }
  }
}
```

The adapter trusts the supplied certificate and forwards commands in order. Turning MCP off or quitting revokes access. Each new LAN session needs fresh credentials. Replace the private JSON and restart the adapter, or update the direct client's certificate and token. The certificate expires after seven days. If the Mac's address changes, restart LAN MCP. Keep certificate validation on and keep the port off the public internet.

### Presentation controls

- Look for problems with `check_service`: misspelled words, missing media, text that is too long, empty slides and screens with no display. It changes nothing.
- Inspect the service with `get_show`, then pass an `itemId` to `list_cues` for slide text and zero-based cue indices.
- Use `add_section` and `add_empty_slot` to plan a service, `select_item` to choose where the next item goes, and `move_to_section` to move one. Filling a slot is selecting it, then adding a song or passage. None of these change what is live.
- Use `search_library`, `add_library_song` or `add_song_from_lyrics` to prepare the service. Added songs are saved without going live.
- Use `preview_scripture` with a `reference` such as `John 3:16-18` to read a passage as slides, then `add_scripture` to add it without going live.
- Use `go_to_cue` with `itemId` and `cueIndex`, or step with `next` and `prev`.
- Use `control_media` with a `command` of `play`, `pause` or `restart`. Use `seek_media` with the active `itemId` and whole `seconds`. Read the playhead and timer with `get_show`.
- Use `list_themes`, then `add_slide_from_theme` with a `themeId` and `words`, or `apply_theme` with an `itemId` and `cueIndex`. `set_slide_field` fills in a field such as `Speaker`. `list_cues` shows each slide's `fields`. The slide on a live screen can't be changed this way.
- Use `control_music` with a `command` of `fade_out`, `keep` or `stop` for music that plays across slides. `get_show` reports it as `music`.
- Use `start_service_timer` with a countdown `itemId` or `set_countdown_paused` with a boolean `paused` for a duration timer.
- Use `list_lower_thirds` and pass a `lowerThirdId` to `show_saved_lower_third` to show a name saved in the Layers dock.
- Use `set_lower_third`, `set_message`, `set_clock` or `start_countdown`. The operator can also choose **Lower third** or **Overlay** in the Layers dock.
- Use `set_stage_message` with `text` and `seconds` (0 keeps it up) for a private line on Stage screens, and `clear_stage_message` to remove it.
- Use `list_macros` to see macros, their steps and recent runs, `preview_macro` to try one without changing anything, `run_macro` to run it and `stop_macro` to drop the steps left. Only the operator can turn **Auto** on.
- Use `list_schedule` to see scheduled actions, `preview_schedule` to rehearse the next day that has any, and `skip_scheduled_action` to leave one date out or put it back.
- Use `set_stream_running` with a Stream screen's `screenId` from `list_screens` and a boolean `running` to stop or start only the livestream output.
- Use `clear_layer` and `restore_layer` with a `layer` of `background`, `slide`, `lowerThird` or `overlay`. `clear_all` hides every layer while leaving the show running.

**Cue and graphic commands affect live screens immediately.** Rehearse with a window first. Only the operator can start and end the show.

## Updates

The installed app looks for a new version when it opens. Choose **Screen Buddy → Check for Updates…** to look again. Choose **Download** on the update card and keep working, then **Install & Restart**. If you choose **Later** after the download, the update installs when you quit. Screen Buddy asks before it restarts during a live show or with unsaved work.

## Before Sunday

Do this once with your own Mac, displays and sound, on a day with no service. Do it again after you change any of them.

Set up two audience screens, a Stage screen and your video switcher. Open a real service, with a video background and a song in it, and press **Go Live**.

- [ ] Each screen shows the right picture: words for the room, notes and clock on stage, words over the key color on the switcher.
- [ ] Unplug each display, one at a time. The others carry on. Plug it back in. It returns on the current slide. If it does not, use **Reconnect** or **Pick another display** in the message at the top.
- [ ] Unplug the switcher and plug it back in. The stream returns on the current slide.
- [ ] Put the Mac to sleep from the Apple menu and wake it. Every screen returns.
- [ ] Unplug the sound device while a track plays. Screen Buddy says the sound output is not found. Plug it back in, or choose another in **Settings**, and play the track again.
- [ ] Let a motion background run for 90 minutes and change slides now and then. Slides still change at once and the picture is smooth.
- [ ] Change something and do not save. Force quit Screen Buddy (⌥⌘Esc) and open it again. Choose **Restore** and check that the change is there.
- [ ] Run the whole service once with the person who will run it on Sunday.
- [ ] Open **Check service** (⇧⌘K) and fix what it lists.

On the day, start early, plug in the Mac's power and turn on Do Not Disturb. Leave updates for after the service.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| A screen is black | Check that the button at the top right reads **LIVE**. Press **B** or **L** if one of them is on. Look for a cleared layer in the **Layers** dock. If the screen's card in **Screens** offers **Try again**, choose it. |
| A screen says it lost its display | Check the cable and the projector's power. Then choose **Reconnect**, or **Pick another display**. |
| The Mac's desktop shows on the projector | The show is not live, or that screen was stopped. Press **Go Live**, or **Start** on its card in **Screens**. |
| No sound | If Screen Buddy says **Sound stopped working**, choose **Restart sound**. Otherwise, open **Settings** (⌘,) and check the sound output and the volume. Off air, **Play test tone** tells you whether the output works. |
| A picture or video is missing | It was moved or renamed. Open **Check service** and choose **Find file…**. |
| The words look different on another Mac | The font is not installed there. **Check service** lists it. Install the font, or choose another in **Style**. |
| Space does not change the slide | Click a slide in **Show** first. Space types a space while you are in a text box. |
| The app quit by itself | Open it again and choose **Restore**. |
| A phone can't open the Watch page | Put it on the same network as the Mac, and not on guest Wi-Fi. |

The **Help** menu also has this guide (**User Guide**), the **Keyboard Shortcuts** and the licences of the software inside the app (**Acknowledgements**).

### Send us the log

Screen Buddy keeps a log of what failed. It holds the time, the app's version, and short names and codes. It does not hold your lyrics, notes or keys. It stays on your Mac until you send it.

1. Choose **Help → Show Log File**. It opens the folder in Finder. The file is also at `~/Library/Logs/Screen Buddy/screen-buddy.log`.
2. Choose **Help → Report a Problem**, or [open an issue on GitHub](https://github.com/on-par/screen-buddy/issues/new?template=bug.yml). Say what you did, what you expected and what happened, and at what time.
3. Add the log file. Issues are public, so leave out anything private.

No GitHub account? Write to patrick@onpardev.com.

## Development

```sh
nvm use          # Node 24
npm ci
npm run dev --workspace screen-buddy
```

```sh
scripts/verify   # or: npm run verify
```

This runs typecheck, lint (oxlint), a check of the example files, unit tests with an 80% line-coverage gate and the Electron smoke test. It stops at the first stage that fails. Mutation testing is paused and runs only with `scripts/verify mutation`.

[AGENTS.md](AGENTS.md) describes the code and the rules, and [docs/adr](docs/adr) holds the decisions. Releases are described in [ADR-014](docs/adr/014-macos-updates.md).

## Contributing

Screen Buddy is open source, and fixes and improvements are welcome.

- **Found a bug?** [Open an issue](https://github.com/on-par/screen-buddy/issues/new/choose) and add the log file and the app version.
- **Want to build something?** Look for issues labelled `good first issue` or `help wanted`. For anything larger, open an issue first so we can agree on the approach before you write it.
- **Found a security problem?** Do not open a public issue. Write to patrick@onpardev.com.

To send a change:

1. Fork the repo and make a branch from `main`.
2. Read [AGENTS.md](AGENTS.md). It has the layout and the rules, such as: every change to the show goes through the action layer, and tests describe what a user could see.
3. Add or change tests with the code.
4. Run `scripts/verify` until it passes. Run it on a Mac if you changed how windows behave, because CI runs on Linux.
5. Open a pull request that says what changed and how you checked it. Keep it to one thing.

A change that reaches the audience's screens gets a careful review, because it runs live in a service. Changes are released under the MIT licence.

## Licence

MIT. See [LICENSE](LICENSE). The bundled Berean Standard Bible text is in the public domain. See its [source and licence](apps/screen-buddy/resources/bible/README.md). The licences of everything else in the app are in [THIRD_PARTY_NOTICES.txt](apps/screen-buddy/resources/THIRD_PARTY_NOTICES.txt).
