import { afterEach, describe, expect, it, vi } from 'vitest'
import { helpMenu, openLink, type HelpPorts } from './help-menu'

const files = { log: '/logs/screen-buddy.log', notices: '/app/THIRD_PARTY_NOTICES.txt' }

/** Chooses an item of the Help menu. What happened is in `did`. */
function setUp(change: Partial<HelpPorts> = {}) {
  const did: string[] = []
  const menu = helpMenu({
    openExternal: async (url) => void did.push(`browser ${url}`),
    reveal: (path) => did.push(`finder ${path}`),
    openFile: async (path) => {
      did.push(`open ${path}`)
      return ''
    },
    exists: () => true,
    shortcuts: () => did.push('shortcuts'),
    notice: (text) => did.push(`notice ${text}`),
    ...change,
  }, files)
  const items = Array.isArray(menu.submenu) ? menu.submenu : []
  const choose = async (label: string) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own click handlers take no arguments
    ;(items.find((i) => i.label === label)?.click as (() => void) | undefined)?.()
    await new Promise((resolve) => { setImmediate(resolve) })
    return did.splice(0)
  }
  return { choose }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Help menu', () => {
  it('opens the guide and the problem form in the browser, the notices, the shortcuts, and shows the log in Finder', async () => {
    const { choose } = setUp()
    expect(await choose('User Guide')).toEqual(['browser https://github.com/on-par/screen-buddy#readme'])
    expect(await choose('Report a Problem')).toEqual(['browser https://github.com/on-par/screen-buddy/issues/new?template=bug.yml'])
    expect(await choose('Keyboard Shortcuts')).toEqual(['shortcuts'])
    expect(await choose('Show Log File')).toEqual(['finder /logs/screen-buddy.log'])
    expect(await choose('Acknowledgements')).toEqual(['open /app/THIRD_PARTY_NOTICES.txt'])
  })

  it('says so when there is no log yet, or when something does not open', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { choose } = setUp({
      exists: () => false,
      openExternal: () => Promise.reject(new Error('no browser')),
      openFile: () => Promise.resolve('No application knows how to open this.'),
    })
    expect(await choose('Show Log File')).toEqual(['notice There is no log file yet. Nothing has been logged.'])
    expect(await choose('User Guide')).toEqual(["notice Couldn't open the browser."])
    expect(await choose('Acknowledgements')).toEqual(["notice Couldn't open the acknowledgements."])
    expect(log).toHaveBeenCalledTimes(2)
  })

  it('sends no other address to the browser', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const open = vi.fn<HelpPorts['openExternal']>()
    for (const url of ['https://example.com', 'file:///etc/passwd', 'https://github.com/on-par/screen-buddy', 'https://github.com/on-par/screen-buddy/issues/new?x']) await openLink(url, open)
    expect(open).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('[screen-buddy] open-link blocked code=LINK_DENIED')
  })
})
