// Runs the Check service pass (spec 12.5). It changes nothing. A change to the service runs a quick pass a moment later,
// so the counts stay right, and off air tries to play files not tried yet; Check again, opening the panel and the `check_service` action run a full one, which also
// looks at every media file again.
import type { CheckView, FitQuestion, MediaCheck } from '../shared/check-service'
import { warn } from '../shared/warn'
import { isBibleText } from './bible'
import { findingsOf, type Learned, type Misspelling } from './check-rules'
import { referencedPaths } from './media/media-show'
import type { Show } from './outputs'
import type { ShowState } from './show'
import type { Spelling } from './spelling'
import { serviceTexts } from './spelling-texts'
import { styleOf } from './styling'

/** How long after a change the counts are worked out again. */
export const CHECK_DELAY_MS = 300

export interface CheckPorts {
  /** The service's media files; `decode` also tries to play each one. */
  media(decode: boolean): Promise<MediaCheck[]>
  /** For each slide, whether its text is still too big at the smallest size. The control window measures. */
  tooLong(slides: FitQuestion['slides']): Promise<boolean[]>
}

export interface ServiceCheck {
  view(): CheckView
  /** A full pass; resolves with what it found. */
  run(): Promise<CheckView>
  onChange(listener: () => void): () => void
  stop(): void
}

/** The parts of the show the rules read, to compare by identity: taking a cue changes none of them. */
const checked = ({ service, appStyle, screens, missing, lostSince, documentId }: ShowState): unknown[] => [
  documentId, service.items, service.defaultBackground, service.style, service.ignoredWords, appStyle, screens,
  missing.join(), Object.keys(lostSince).join(),
  ...service.layers.map((l) => (l.kind === 'slide' ? l.content === null : l.content)),
]

/** Whether some file is there but nobody has tried to play it yet. */
const untried = (rows: MediaCheck[]) => rows.some((row) => row.status === 'available')

export function serviceCheck(show: Show, spelling: Spelling, ports: CheckPorts, now: () => number = Date.now): ServiceCheck {
  let view: CheckView = { checking: false, at: null, findings: [], spellingUnavailable: null }
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let pass = 0
  let running = 0
  let media: { rows: MediaCheck[]; key: string } | null = null
  let looking: { key: string; decode: boolean; rows: Promise<MediaCheck[]> } | null = null
  const fits = new Map<string, boolean>()

  const publish = (next: Partial<CheckView>) => {
    view = { ...view, ...next }
    for (const listener of listeners) listener()
  }

  /** The files are looked at again on a full pass, or when the service uses other files than last time. */
  const learnMedia = async (full: boolean): Promise<MediaCheck[]> => {
    const { documentId, service, onAir } = show.state()
    const key = `${documentId}:${[...referencedPaths(service)].toSorted().join('\n')}`
    if (!full && media?.key === key) return media.rows
    // Decoding is for off air: it must not compete with the show.
    const decode = full && !onAir
    // Two passes at once share one look at the files.
    if (looking?.key !== key || (decode && !looking.decode)) looking = { key, decode, rows: ports.media(decode) }
    const mine = looking
    const found = await mine.rows.finally(() => {
      if (looking === mine) looking = null
    })
    const known = new Map(media?.rows.map((r) => [r.file.path, r.status]))
    const rows = found.map((row) => {
      const was = known.get(row.file.path)
      return row.status === 'available' && (was === 'unsupported' || was === 'ready') ? { ...row, status: was } : row
    })
    media = { rows, key }
    return rows
  }
  /** Whether a file plays takes a while to learn, so a quick pass answers first and counts it when it is known (AC 81). */
  const tryMedia = async () => {
    try {
      if (!untried(await learnMedia(true))) later()
    } catch (error) {
      warn('check-media', error)
    }
  }

  const learnSpelling = async (): Promise<Misspelling[]> => {
    const found: Misspelling[] = []
    for (const where of serviceTexts(show.state().service)) {
      const words = await spelling.misspellings(where.text)
      // Scripture stays as it is: a fix must never reword the bundled Bible text.
      if (words.length && where.reference && isBibleText(where.reference, where.text)) continue
      for (const { text: word, start } of words) {
        found.push({ where, word, start, suggestions: await spelling.suggest(word) })
        // A word with no near match takes the dictionary tens of ms: let the show run in between.
        await new Promise((resolve) => { setImmediate(resolve) })
      }
    }
    return found
  }

  const learnFit = async (): Promise<Set<string>> => {
    const state = show.state()
    const slides = state.service.items.flatMap((item) => {
      if (item.kind !== 'song' && item.kind !== 'text') return []
      const style = styleOf(item, state)
      return item.sections.flatMap((s) => s.slides.map(({ id, content: { lines } }) => ({ id, lines, style, key: JSON.stringify([lines, style]) })))
    })
    const unknown = [...new Map(slides.filter((s) => !fits.has(s.key)).map((s) => [s.key, s])).values()]
    if (unknown.length) {
      try {
        const answers = await ports.tooLong(unknown.map(({ lines, style }) => ({ lines, style })))
        for (const [n, { key }] of unknown.entries()) if (answers[n] !== undefined) fits.set(key, answers[n])
      } catch (error) {
        warn('check-fit', error) // unanswered slides are asked about again on the next pass
      }
    }
    return new Set(slides.filter((s) => fits.get(s.key)).map((s) => s.id))
  }

  const check = async (full: boolean): Promise<CheckView> => {
    clearTimeout(timer)
    timer = undefined
    const mine = ++pass
    const [rows, misspellings, tooLong] = await Promise.all([learnMedia(full), learnSpelling(), learnFit()])
    const learned: Learned = { media: rows, misspellings, tooLong }
    const found: CheckView = { checking: running > (full ? 1 : 0), at: now(), findings: findingsOf(show.state(), learned), spellingUnavailable: spelling.view().unavailable }
    // A newer pass has newer news; this one still answers whoever asked for it.
    if (mine === pass) publish(found)
    else if (full) later() // what it learned about the media is not in the newer pass
    if (!full && !show.state().onAir && untried(rows)) void tryMedia()
    return { ...found, checking: false }
  }

  const later = () => {
    timer ??= setTimeout(() => void check(false).catch((error: unknown) => warn('check-service', error)), CHECK_DELAY_MS)
  }
  let last = checked(show.state())
  const offShow = show.onChange(() => {
    const next = checked(show.state())
    if (next.some((value, n) => value !== last[n])) later()
    last = next
  })
  const offSpelling = spelling.onChange(later)
  later()

  return {
    view: () => view,
    async run() {
      running++
      publish({ checking: true })
      try {
        return await check(true)
      } finally {
        running--
        publish({ checking: running > 0 })
      }
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop() {
      clearTimeout(timer)
      offShow()
      offSpelling()
    },
  }
}
