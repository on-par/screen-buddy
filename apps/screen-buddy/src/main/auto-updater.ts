// App updates (ADR-012): one check at launch, "Check for Updates…", the download and the restart. electron-updater reads
// the GitHub release feed and checks its sha512; Squirrel.Mac then checks the signature and swaps the app. Both are
// passed in, so index.ts is the only file that touches the real ones.
import { noteLines, type UpdateEvent, type UpdateInfo } from '../shared/update'
import { warn } from '../shared/warn'

const RELEASES = 'https://github.com/on-par/screen-buddy/releases/tag/'

/** The part of electron-updater's `autoUpdater` used here. */
export interface UpdaterPort {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  /** Its default logger prints whole errors, response bodies included. */
  logger: unknown
  on(event: 'update-available', listener: (info: { version: string; releaseNotes?: unknown }) => void): unknown
  on(event: 'update-not-available', listener: () => void): unknown
  on(event: 'download-progress', listener: (progress: { transferred: number; total: number; percent: number }) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void
}

/** The part of Electron's own `autoUpdater` (Squirrel.Mac) used here. */
export interface SquirrelPort {
  on(event: 'update-downloaded', listener: () => void): unknown
}

export interface UpdateDeps {
  updater: UpdaterPort
  squirrel: SquirrelPort
  currentVersion: string
  /** To the control window. */
  send: (event: UpdateEvent) => void
  /** The install failed after the restart began: quit if no window is left. */
  installFailed: () => void
}

export interface Updates {
  /** Silent (at launch) says something only when there is an update. */
  checkForUpdates(silent: boolean): Promise<void>
  downloadUpdate(): Promise<void>
  /** Quits, installs and reopens the app. Ask about unsaved work and a live show first. */
  installUpdate: () => void
  ready(): boolean
  /** The restart has begun: the updater quits the app, and nothing else should. */
  installing(): boolean
}

/** Only the packaged app updates itself. Dev builds have no app-update.yml, and test runs must stay off the network. */
export const mayUpdate = (env: Record<string, string | undefined>, isPackaged: boolean): boolean =>
  isPackaged && env['SCREEN_BUDDY_E2E'] !== '1' && env['SCREEN_BUDDY_HEADLESS'] !== '1'

export function autoUpdates({ updater, squirrel, currentVersion, send, installFailed }: UpdateDeps): Updates {
  let phase: 'idle' | 'downloading' | 'ready' | 'installing' = 'idle'
  let found: UpdateInfo | null = null
  let checking = false
  let silent = true
  let lastError: unknown

  updater.logger = null
  // Download is the operator's choice; once downloaded, the update also installs on the next quit.
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = true

  // electron-updater both emits an error and rejects with it: one failure is one warn line and one message.
  const fail = (error: unknown) => {
    if (error === lastError) return
    lastError = error
    if (phase === 'downloading' || phase === 'installing') {
      const wasInstalling = phase === 'installing'
      phase = 'idle'
      warn(wasInstalling ? 'update-install' : 'update-download', error)
      send({ type: 'download-failed' })
      if (wasInstalling) installFailed()
      return
    }
    warn('update-check', error)
    if (checking && !silent) send({ type: 'check-failed' })
  }

  updater.on('update-available', ({ version, releaseNotes }) => {
    found = { version, url: `${RELEASES}v${version}`, notes: noteLines(releaseNotes) }
    send({ type: 'available', info: found })
  })
  updater.on('update-not-available', () => {
    if (!silent) send({ type: 'up-to-date', version: currentVersion })
  })
  updater.on('download-progress', ({ transferred, total, percent }) => {
    if (phase === 'downloading') send({ type: 'downloading', receivedBytes: transferred, totalBytes: total, percent })
  })
  updater.on('error', fail)
  // Not electron-updater's own `update-downloaded`: that comes before Squirrel has checked the signature.
  squirrel.on('update-downloaded', () => {
    if (phase !== 'downloading') return
    phase = 'ready'
    send({ type: 'ready' })
  })

  return {
    async checkForUpdates(quietly) {
      if (phase !== 'idle' && found) {
        // Already on its way: bring the card back.
        send({ type: 'available', info: found })
        return
      }
      // A manual check that joins the one at launch still gets its answer.
      silent = quietly && (silent || !checking)
      checking = true
      try {
        await updater.checkForUpdates()
      } catch (error) {
        fail(error)
      } finally {
        checking = false
      }
    },
    async downloadUpdate() {
      if (phase !== 'idle' || !found) return
      phase = 'downloading'
      send({ type: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0 })
      try {
        await updater.downloadUpdate()
      } catch (error) {
        fail(error)
      }
    },
    installUpdate: () => {
      if (phase !== 'ready') return
      phase = 'installing'
      updater.quitAndInstall(false, true)
    },
    ready: () => phase === 'ready',
    installing: () => phase === 'installing',
  }
}
