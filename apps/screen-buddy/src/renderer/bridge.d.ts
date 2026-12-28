import type { AssistantBridge } from '../shared/assistant'
import type { CheckView, FitQuestion, FontQuestion } from '../shared/check-service'
import type { SpellingSettings, SpellingView, Word } from '../shared/spelling'
import type { McpCopyField, McpStatus } from '../shared/mcp'
import type { WatchStatus } from '../shared/watch'
import type { AudioDevice, AudioPlan, AudioView } from '../shared/audio'
import type { Action, ActionResult, FrameReport, Snapshot } from '../shared/model'
import type { ControlView, MenuTarget } from '../shared/view'
import type { DeckRead } from '../shared/deck'
import type { NotesDoc } from '../shared/notes'
import type { SongFiles } from '../shared/song-import'
import type { Passage } from '../shared/passage'
import type { MacroInput, MacroRehearsal } from '../shared/macro'
import type { ScheduleRehearsal } from '../shared/schedule'
import type { UpdateEvent } from '../shared/update'

// What the preload scripts expose to the pages.
declare global {
  interface Window {
    /** The in-app assistant (control window). */
    assistant: AssistantBridge
    mcp: {
      copy(field: McpCopyField): Promise<boolean>
      status(): Promise<McpStatus>
      enable(enabled: boolean, address?: string): Promise<McpStatus>
    }
    /** Watching the screens from other devices (watch.ts). */
    watch: {
      status(): Promise<WatchStatus>
      enable(enabled: boolean, address?: string): Promise<WatchStatus>
      shareStage(share: boolean): Promise<WatchStatus>
    }
    buddy: {
      view(): Promise<ControlView>
      act(action: Action): Promise<ActionResult>
      onView(listener: (view: ControlView) => void): void
    }
    menu: {
      onOpen(listener: (what: MenuTarget) => void): void
    }
    /** App updates (control window). Each call answers through `onUpdate`; they do nothing outside the packaged app. */
    updates: {
      checkForUpdates(): Promise<void>
      downloadUpdate(): Promise<void>
      /** Asks first when live or with unsaved work, then installs and reopens the app. */
      installUpdate(): Promise<void>
      /** Returns how to stop listening. */
      onUpdate(listener: (event: UpdateEvent) => void): () => void
    }
    /** Media and sound doors (control window). */
    media: {
      relink(path: string): Promise<ActionResult>
      /** Opens the native picker, checks the file, and adds it as a cue, or to the media bin. */
      add(toBin?: boolean): Promise<ActionResult>
      drop(files: File[], toBin?: boolean): Promise<ActionResult>
      dropOnSlide(file: File, itemId: string, slideId: string, confirmed: boolean): Promise<ActionResult>
      /** Opens the native picker for a song override or the service default. */
      background(itemId: string | undefined, confirmed: boolean, dim: number): Promise<ActionResult>
      /** Opens the native picker for the image the Logo hold shows. */
      logo(): Promise<ActionResult>
      tone(play: boolean): Promise<ActionResult>
      audioView(): Promise<AudioView>
      onAudioView(listener: (view: AudioView) => void): void
      masterVolume(level: number): Promise<ActionResult>
      chooseAudio(deviceId: string): Promise<ActionResult>
      /** Loads the audio window again after it stopped working. */
      restartSound(): Promise<ActionResult>
    }
    /** Spelling (control window): the engine and its dictionaries are in main. */
    spelling: {
      view(): Promise<SpellingView>
      check(text: string): Promise<Word[]>
      suggest(word: string): Promise<string[]>
      set(change: Partial<Omit<SpellingSettings, 'words'>>): Promise<void>
      /** False when it is not one word. */
      add(word: string): Promise<boolean>
      remove(word: string): Promise<void>
      /** Quiet until the service closes. */
      ignore(word: string): Promise<void>
      /** The settings, a dictionary or an ignored word changed: what was underlined may be wrong now. */
      onChange(listener: (view: SpellingView) => void): void
    }
    /** Check service (control window). */
    check: {
      view(): Promise<CheckView>
      run(): Promise<CheckView>
      onView(listener: (view: CheckView) => void): void
      /** Main asks which slides are still too big at the smallest size. */
      onMeasure(listener: (question: FitQuestion) => void): void
      onFonts(listener: (question: FontQuestion) => void): void
      answered(id: number, answers: boolean[]): void
    }
    /** Notes import (control window): main reads the file and hands the notes back for review. */
    notes: {
      /** Opens the native picker; the chosen file's name, or null. */
      pick(): Promise<string | null>
      readPicked(): Promise<{ ok: true; doc: NotesDoc } | { ok: false; error: string }>
      read(name: string, bytes: Uint8Array): Promise<{ ok: true; doc: NotesDoc } | { ok: false; error: string }>
    }
    /** A finished PDF deck (control window): the page draws it, main keeps the pictures. */
    deck: {
      /** The bytes of the PDF chosen with `notes.pick`. */
      readPicked(): Promise<DeckRead>
      /** Starts a new deck, dropping one that was not added. */
      start(): Promise<void>
      page(number: number, picture: Uint8Array): Promise<ActionResult>
      add(title: string, after: string | null): Promise<ActionResult>
    }
    /** Song import (control window): opens the native picker; the songs read from the chosen files, or null. */
    songs: { pick(): Promise<SongFiles | null> }
    /** Scripture (control window): the passage as slides, or why it could not be found. Changes nothing. */
    scripture: { find(reference: string): Promise<Passage | string> }
    /** Macros (control window): what one would do now. Changes nothing. */
    macros: { rehearse(macro: MacroInput): Promise<MacroRehearsal | null> }
    /** The schedule (control window): one day, or the next that has one, run on a copy of the show. Changes nothing. */
    schedule: { rehearse(date: string | null): Promise<ScheduleRehearsal | null> }
    /** The service file (control window): ⌘S, Save as, ⌘O, ⌘N, the sample, and answers to the open question. */
    files: {
      command(command: 'save' | 'saveAs' | 'retrySave' | 'open' | 'create' | 'sample'): Promise<void>
      /** Saves the service as a named template; main asks first if the name is taken. */
      saveTemplate(name: string): Promise<ActionResult>
      /** Starts a new service from a template, with the same questions as ⌘N. */
      renameTemplate(from: string, to: string): Promise<ActionResult>
      /** Main asks first. */
      deleteTemplate(name: string): Promise<void>
      createFromTemplate(name: string): Promise<void>
      answer(askId: number, answer: string): Promise<void>
    }
    audio: {
      onPlan(listener: (plan: AudioPlan) => void): void
      devices(devices: AudioDevice[]): void
      onProbe(listener: (request: { id: number; url: string; kind: 'image' | 'video' | 'audio' }) => void): void
      failed(url: string): void
      probed(id: number, result: unknown): void
    }
    output: {
      onSnapshot(listener: (snapshot: Snapshot) => void): void
      report(frame: FrameReport): void
      /** A watching device wants a picture of what is on screen now. The answer carries the same request number. */
      onCapture(listener: (request: number) => void): void
      captured(request: number, jpeg: ArrayBuffer | null, isPrivate: boolean): void
    }
  }
}
