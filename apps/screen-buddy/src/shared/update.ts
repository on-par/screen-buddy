// App updates (ADR-013): what main tells the control window, and what the update card shows for it.

export interface UpdateInfo {
  version: string
  /** The release's page on GitHub. */
  url: string
  /** The release notes as plain lines. */
  notes: string[]
}

export type UpdateEvent =
  | { type: 'available'; info: UpdateInfo }
  | { type: 'up-to-date'; version: string }
  | { type: 'check-failed' }
  | { type: 'downloading'; receivedBytes: number; totalBytes: number; percent: number }
  | { type: 'ready' }
  | { type: 'download-failed' }
  /** macOS refused the update, or the restart into it failed. */
  | { type: 'install-failed' }

type Progress = Exclude<UpdateEvent, { type: 'available' | 'up-to-date' | 'check-failed' }>

/** The update card. `progress` is null until Download. */
export interface UpdateCard {
  info: UpdateInfo
  progress: Progress | null
  open: boolean
}

/** The card after an event from main. A card put away with Later stays away while the update downloads. */
export function nextCard(card: UpdateCard | null, event: UpdateEvent): UpdateCard | null {
  switch (event.type) {
    case 'available':
      return { info: event.info, progress: card?.info.version === event.info.version ? card.progress : null, open: true }
    case 'downloading':
      return card && { ...card, progress: event }
    case 'ready':
    case 'download-failed':
    case 'install-failed':
      return card && { ...card, progress: event, open: true }
    default:
      return card
  }
}

/** The answer to "Check for Updates…" when there is nothing to install. */
export function checkAnswer(event: UpdateEvent): string | null {
  if (event.type === 'up-to-date') return `Screen Buddy ${event.version} is up to date.`
  if (event.type === 'check-failed') return "Couldn't check for updates. Check your connection and try again."
  return null
}

export interface CardView {
  title: string
  text: string
  /** The main button; none while downloading. */
  action: { label: string; does: 'download' | 'install' } | null
  /** Percent done, 'unknown' before the size is known, or null for no progress bar. */
  bar: number | 'unknown' | null
}

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`

export function cardView({ info, progress }: UpdateCard): CardView {
  const available = `Screen Buddy ${info.version} is available`
  switch (progress?.type) {
    case 'downloading': {
      const known = progress.totalBytes > 0
      return {
        title: `Downloading Screen Buddy ${info.version}`,
        text: known ? `${megabytes(progress.receivedBytes)} of ${megabytes(progress.totalBytes)}` : 'Starting the download…',
        action: null,
        bar: known ? Math.round(progress.percent) : 'unknown',
      }
    }
    case 'ready':
      return {
        title: `Screen Buddy ${info.version} is ready`,
        text: 'Restart to install it now. Otherwise it installs when you quit.',
        action: { label: 'Install & Restart', does: 'install' },
        bar: null,
      }
    case 'download-failed':
      return { title: available, text: "Couldn't download the update. Check your connection and try again.", action: { label: 'Try again', does: 'download' }, bar: null }
    case 'install-failed':
      return { title: available, text: `Couldn't install the update. Try again, or download it from ${info.url}.`, action: { label: 'Try again', does: 'download' }, bar: null }
    default:
      return { title: available, text: 'You can keep working while it downloads.', action: { label: 'Download', does: 'download' }, bar: null }
  }
}

const ENTITIES = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['#39', "'"], ['nbsp', ' ']])

/** Release notes as plain lines. GitHub sends HTML; tags and Markdown marks go, the words stay. */
export function noteLines(notes: unknown): string[] {
  if (typeof notes !== 'string') return []
  return notes
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?(?:p|br|div|ul|ol|li|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    // Entities last and once, so an escaped tag stays text.
    .replace(/&(#39|\w+);/g, (whole, name: string) => ENTITIES.get(name) ?? whole)
    .split('\n')
    .map((line) => line.trim().replace(/^(?:#{1,6}|[-*]) +/, '').replace(/\*\*|`/g, ''))
    .filter((line) => line !== '')
}
