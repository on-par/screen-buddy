import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateEvent } from '../shared/update'
import { autoUpdates, mayUpdate, type UpdaterPort } from './auto-updater'

const offline = () => Object.assign(new Error('GET https://example.test token=secret'), { code: 'ERR_OFFLINE' })
const INFO = { version: '0.2.0', url: 'https://github.com/on-par/screen-buddy/releases/tag/v0.2.0', notes: ['Faster slides'] }

/** electron-updater as the app sees it: a call waits until the test ends it, and a failure is both emitted and thrown. */
class FakeUpdater extends EventEmitter implements UpdaterPort {
  autoDownload = true
  autoInstallOnAppQuit = false
  logger: unknown = console
  installs: boolean[][] = []
  downloads = 0
  private end: PromiseWithResolvers<unknown> | null = null
  private wait() {
    this.end ??= Promise.withResolvers()
    return this.end.promise
  }
  checkForUpdates = () => this.wait()
  downloadUpdate = () => {
    this.downloads++
    return this.wait()
  }
  quitAndInstall = (...how: boolean[]) => void this.installs.push(how)
  succeed() {
    this.end?.resolve(null)
    this.end = null
  }
  fail(error: unknown, emitted = true) {
    if (emitted) this.emit('error', error)
    this.end?.reject(error)
    this.end = null
  }
}

const warned = vi.fn<(line: string) => void>()
beforeEach(() => {
  warned.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(warned)
})
afterEach(() => vi.restoreAllMocks())

function setUp() {
  const updater = new FakeUpdater()
  const squirrel = new EventEmitter()
  const sent: UpdateEvent[] = []
  const installFailed = vi.fn<() => void>()
  const updates = autoUpdates({ updater, squirrel, currentVersion: '0.1.0', send: (event) => sent.push(event), installFailed })
  /** The events since the last look. */
  const news = () => sent.splice(0)
  const find = async () => {
    const checked = updates.checkForUpdates(true)
    updater.emit('update-available', { version: '0.2.0', releaseNotes: '<p>Faster slides</p>' })
    updater.succeed()
    await checked
  }
  const download = async () => {
    await find()
    const downloaded = updates.downloadUpdate()
    updater.succeed()
    await downloaded
    squirrel.emit('update-downloaded')
    news()
  }
  return { updater, squirrel, updates, news, find, download, installFailed }
}

describe('where updates run', () => {
  it.each([
    [{}, true, true],
    [{}, false, false],
    [{ SCREEN_BUDDY_E2E: '1' }, true, false],
    [{ SCREEN_BUDDY_HEADLESS: '1' }, true, false],
    [{ SCREEN_BUDDY_E2E: '0', SCREEN_BUDDY_HEADLESS: '0' }, true, true],
  ])('with %j and packaged %s: %s', (env, packaged, expected) => expect(mayUpdate(env, packaged)).toBe(expected))
})

describe('checking', () => {
  it('downloads only when asked, installs on quit, and keeps response bodies out of the log', () => {
    const { updater } = setUp()
    expect(updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: true, logger: null })
  })

  it('at launch, offers a new version with its release page and notes', async () => {
    const { find, news, updater } = setUp()
    await find()
    expect(news()).toEqual([{ type: 'available', info: INFO }])
    expect(updater.downloads).toBe(0)
  })

  it('at launch, says nothing when up to date or offline, and logs the failure once', async () => {
    const { updates, updater, news } = setUp()
    const first = updates.checkForUpdates(true)
    updater.emit('update-not-available')
    updater.succeed()
    await first
    expect(warned).not.toHaveBeenCalled()
    const second = updates.checkForUpdates(true)
    updater.fail(offline())
    await second
    expect(news()).toEqual([])
    expect(warned.mock.calls).toEqual([['[screen-buddy] update-check failed code=ERR_OFFLINE']])
  })

  it('from the menu, answers when up to date and when the check fails', async () => {
    const { updates, updater, news } = setUp()
    const first = updates.checkForUpdates(false)
    updater.emit('update-not-available')
    updater.succeed()
    await first
    expect(news()).toEqual([{ type: 'up-to-date', version: '0.1.0' }])
    const second = updates.checkForUpdates(false)
    updater.fail(offline())
    await second
    expect(news()).toEqual([{ type: 'check-failed' }])
    expect(warned).toHaveBeenCalledOnce()
  })

  it('reports a failure that was only thrown', async () => {
    const { updates, updater, news } = setUp()
    const check = updates.checkForUpdates(false)
    updater.fail(offline(), false)
    await check
    expect(news()).toEqual([{ type: 'check-failed' }])
  })

  it.each([[true, false], [false, true]])('answers a menu check that meets the one at launch (silent: %s, then %s)', async (one, two) => {
    const { updates, updater, news } = setUp()
    const both = [updates.checkForUpdates(one), updates.checkForUpdates(two)]
    updater.emit('update-not-available')
    updater.succeed()
    await Promise.all(both)
    expect(news()).toEqual([{ type: 'up-to-date', version: '0.1.0' }])
  })

  it('a silent check after a menu check is silent again', async () => {
    const { updates, updater, news } = setUp()
    const menu = updates.checkForUpdates(false)
    updater.succeed()
    await menu
    const quiet = updates.checkForUpdates(true)
    updater.emit('update-not-available')
    updater.succeed()
    await quiet
    expect(news()).toEqual([])
  })

  it('answers again when a second check fails with the very same error', async () => {
    const { updates, updater, news } = setUp()
    const error = offline()
    for (const silent of [true, false]) {
      const check = updates.checkForUpdates(silent)
      updater.fail(error)
      await check
    }
    expect(news()).toEqual([{ type: 'check-failed' }])
  })

  it('an error outside any check is logged, not shown', async () => {
    const { updates, updater, news } = setUp()
    const menu = updates.checkForUpdates(false)
    updater.succeed()
    await menu
    updater.emit('error', offline())
    expect(news()).toEqual([])
    expect(warned).toHaveBeenCalledOnce()
  })
})

describe('downloading', () => {
  it('shows progress, and is ready only once macOS has accepted the update', async () => {
    const { find, updates, updater, squirrel, news } = setUp()
    await find()
    news()
    const downloaded = updates.downloadUpdate()
    updater.emit('download-progress', { transferred: 5, total: 10, percent: 50 })
    updater.succeed()
    await downloaded
    expect(news()).toEqual([
      { type: 'downloading', receivedBytes: 0, totalBytes: 0, percent: 0 },
      { type: 'downloading', receivedBytes: 5, totalBytes: 10, percent: 50 },
    ])
    expect(updates.ready()).toBe(false)
    squirrel.emit('update-downloaded')
    expect(updates.ready()).toBe(true)
    // Nothing goes back from ready.
    squirrel.emit('update-downloaded')
    updater.emit('download-progress', { transferred: 10, total: 10, percent: 100 })
    expect(news()).toEqual([{ type: 'ready' }])
  })

  it('does nothing before an update is found, and starts once however often it is asked', async () => {
    const { find, updates, updater, news } = setUp()
    await updates.downloadUpdate()
    expect([news(), updater.downloads]).toEqual([[], 0])
    await find()
    const first = updates.downloadUpdate()
    await updates.downloadUpdate()
    updater.succeed()
    await first
    expect(updater.downloads).toBe(1)
  })

  it.each([[true], [false]])('a failed download is told and logged once, and can be tried again (emitted: %s)', async (emitted) => {
    const { find, updates, updater, news } = setUp()
    await find()
    const first = updates.downloadUpdate()
    news()
    updater.fail(offline(), emitted)
    await first
    expect(news()).toEqual([{ type: 'download-failed' }])
    expect(warned.mock.calls).toEqual([['[screen-buddy] update-download failed code=ERR_OFFLINE']])
    void updates.downloadUpdate()
    expect(updater.downloads).toBe(2)
  })

  it.each([[true], [false]])('a check that fails after Download was chosen does not stop the download (emitted: %s)', async (emitted) => {
    const { find, updates, updater, squirrel, news } = setUp()
    await find()
    news()
    const check = updates.checkForUpdates(false)
    const downloads = [updates.downloadUpdate(), updates.downloadUpdate()]
    updater.fail(offline(), emitted)
    await check
    await vi.waitFor(() => expect(updater.downloads).toBe(1))
    updater.succeed()
    await Promise.all(downloads)
    squirrel.emit('update-downloaded')
    const events = news().map(({ type }) => type)
    expect(events.filter((type) => type !== 'downloading')).toEqual(['check-failed', 'ready'])
    // The card shows the start at once, and again after the check's own answer.
    expect([events[0], events.at(-2)]).toEqual(['downloading', 'downloading'])
    expect(updates.ready()).toBe(true)
  })

  it('is ready when macOS accepts the update before the download call returns', async () => {
    const { find, updates, updater, squirrel } = setUp()
    await find()
    const downloaded = updates.downloadUpdate()
    squirrel.emit('update-downloaded')
    updater.succeed()
    await downloaded
    expect(updates.ready()).toBe(true)
  })

  it('a signature macOS refuses after the download is a failed install', async () => {
    const { find, updates, updater, squirrel, news, installFailed } = setUp()
    await find()
    const downloaded = updates.downloadUpdate()
    updater.succeed()
    await downloaded
    news()
    updater.emit('error', offline())
    squirrel.emit('update-downloaded')
    expect(news()).toEqual([{ type: 'install-failed' }])
    expect(warned.mock.calls).toEqual([['[screen-buddy] update-install failed code=ERR_OFFLINE']])
    expect(updates.ready()).toBe(false)
    expect(installFailed).not.toHaveBeenCalled()
  })

  it('checking again meanwhile brings the card back without another check', async () => {
    const { download, updates, updater, news } = setUp()
    await download()
    const check = vi.spyOn(updater, 'checkForUpdates')
    await updates.checkForUpdates(false)
    expect(news()).toEqual([{ type: 'available', info: INFO }])
    expect(check).not.toHaveBeenCalled()
    expect(updates.ready()).toBe(true)
  })
})

describe('installing', () => {
  it('waits until the update is ready, then restarts into it once', async () => {
    const { updates, updater, download } = setUp()
    updates.installUpdate()
    expect([updater.installs, updates.installing()]).toEqual([[], false])
    await download()
    updates.installUpdate()
    updates.installUpdate()
    // Not silent, and reopen afterwards.
    expect([updater.installs, updates.installing(), updates.ready()]).toEqual([[[false, true]], true, false])
  })

  it('a failed install is told, and lets the app quit again', async () => {
    const { updates, updater, download, news, installFailed } = setUp()
    await download()
    updates.installUpdate()
    updater.emit('error', offline())
    expect(news()).toEqual([{ type: 'install-failed' }])
    expect(warned.mock.calls).toEqual([['[screen-buddy] update-install failed code=ERR_OFFLINE']])
    expect(installFailed).toHaveBeenCalledOnce()
    expect(updates.installing()).toBe(false)
  })
})
