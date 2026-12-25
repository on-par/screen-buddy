import { describe, expect, it } from 'vitest'
import { cardView, checkAnswer, nextCard, noteLines, type UpdateCard, type UpdateEvent } from './update'

const info = { version: '0.2.0', url: 'https://example.test/v0.2.0', notes: [] }
const available: UpdateEvent = { type: 'available', info }
const half: UpdateEvent = { type: 'downloading', receivedBytes: 61_440_000, totalBytes: 122_880_000, percent: 49.6 }
const play = (...events: UpdateEvent[]) => events.reduce<UpdateCard | null>(nextCard, null)
const put = (card: UpdateCard | null) => card && { ...card, open: false }

describe('the update card', () => {
  it('opens for a new version and offers the download', () => {
    const card = play(available)
    expect(card).toEqual({ info, progress: null, open: true })
    expect(card && cardView(card)).toEqual({
      title: 'Screen Buddy 0.2.0 is available',
      text: 'You can keep working while it downloads.',
      action: { label: 'Download', does: 'download' },
      bar: null,
    })
  })

  it('shows how much has been downloaded, once the size is known', () => {
    const starting = play(available, { type: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0 })
    expect(starting && cardView(starting)).toEqual({ title: 'Downloading Screen Buddy 0.2.0', text: 'Starting the download…', action: null, bar: 'unknown' })
    const card = play(available, half)
    expect(card && cardView(card)).toMatchObject({ text: '61.4 MB of 122.9 MB', action: null, bar: 50 })
  })

  it('offers the restart when ready', () => {
    const card = play(available, half, { type: 'ready' })
    expect(card && cardView(card)).toEqual({
      title: 'Screen Buddy 0.2.0 is ready',
      text: 'Restart to install it now. Otherwise it installs when you quit.',
      action: { label: 'Install & Restart', does: 'install' },
      bar: null,
    })
  })

  it('offers another try after a failed download', () => {
    const card = play(available, half, { type: 'download-failed' })
    expect(card && cardView(card)).toEqual({
      title: 'Screen Buddy 0.2.0 is available',
      text: "Couldn't download the update. Check your connection and try again.",
      action: { label: 'Try again', does: 'download' },
      bar: null,
    })
  })

  it('offers another try, and the release page, after a failed install', () => {
    const card = play(available, half, { type: 'install-failed' })
    expect(card && cardView(card)).toEqual({
      title: 'Screen Buddy 0.2.0 is available',
      text: "Couldn't install the update. Try again, or download it from https://example.test/v0.2.0.",
      action: { label: 'Try again', does: 'download' },
      bar: null,
    })
  })

  it('put away with Later, stays away during the download and comes back at the end', () => {
    const away = put(play(available, half))
    expect(nextCard(away, half)?.open).toBe(false)
    expect(nextCard(away, { type: 'ready' })?.open).toBe(true)
    expect(nextCard(away, { type: 'download-failed' })?.open).toBe(true)
    expect(nextCard(away, { type: 'install-failed' })?.open).toBe(true)
  })

  it('found again, comes back as it was; a newer version starts over', () => {
    const ready = put(play(available, { type: 'ready' }))
    expect(nextCard(ready, available)).toEqual({ info, progress: { type: 'ready' }, open: true })
    const newer = { ...info, version: '0.3.0' }
    expect(nextCard(ready, { type: 'available', info: newer })).toEqual({ info: newer, progress: null, open: true })
  })

  it('needs an update to show, and other answers leave it alone', () => {
    const upToDate: UpdateEvent = { type: 'up-to-date', version: '0.1.0' }
    expect([half, upToDate, { type: 'ready' } as const, { type: 'check-failed' } as const].map((event) => play(event))).toEqual([null, null, null, null])
    const card = play(available)
    expect(nextCard(card, upToDate)).toBe(card)
    expect(nextCard(card, { type: 'check-failed' })).toBe(card)
  })
})

describe('the answer to a check', () => {
  it('says so when up to date or when it failed', () => {
    expect(checkAnswer({ type: 'up-to-date', version: '0.1.0' })).toBe('Screen Buddy 0.1.0 is up to date.')
    expect(checkAnswer({ type: 'check-failed' })).toBe("Couldn't check for updates. Check your connection and try again.")
    expect(checkAnswer(available)).toBeNull()
  })
})

describe('release notes', () => {
  it('reads the HTML GitHub sends as plain lines', () => {
    expect(noteLines('<!-- a\nb --><h2 dir="auto">New</h2>\n<ul>\n<li><a href="https://x.test">Faster</a> <strong>slides</strong></li><li>Tom &amp; Ann&#39;s fix</li></ul>One<br/>Two'))
      .toEqual(['New', 'Faster slides', "Tom & Ann's fix", 'One', 'Two'])
  })

  it('reads Markdown too, and keeps marks that are only text', () => {
    expect(noteLines('## New\n\n- **Bold** `code`\n* Star\n-1 dB\n#1 fix\nA - b # c')).toEqual(['New', 'Bold code', 'Star', '-1 dB', '#1 fix', 'A - b # c'])
  })

  it('keeps escaped tags and unknown entities as words', () => {
    expect(noteLines('Use &lt;b&gt; &amp;lt; &quot;x&quot; &apos;y&apos; a&nbsp;b &copy; &toString; 1 < 2')).toEqual(['Use <b> &lt; "x" \'y\' a b &copy; &toString; 1 < 2'])
  })

  it('has no lines when there are no notes', () => {
    expect([noteLines(null), noteLines([{ version: '1', note: 'x' }]), noteLines('<p> </p>')]).toEqual([[], [], []])
  })
})
