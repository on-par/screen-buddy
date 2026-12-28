// The Help menu. Web pages open in the browser, and only the ones listed here: the app itself never shows one.
import type { MenuItemConstructorOptions } from 'electron'
import { warn } from '../shared/warn'

export const HELP_LINKS = {
  guide: 'https://github.com/on-par/screen-buddy#readme',
  problem: 'https://github.com/on-par/screen-buddy/issues/new?template=bug.yml',
} as const
const ALLOWED: readonly string[] = Object.values(HELP_LINKS)

export interface HelpPorts {
  openExternal: (url: string) => Promise<void>
  /** Shows a file in Finder. */
  reveal: (path: string) => void
  /** Opens a file in its own app; answers with an error message, or '' when it opened. */
  openFile: (path: string) => Promise<string>
  exists: (path: string) => boolean
  /** The page's own list of shortcuts. */
  shortcuts: () => void
  notice: (text: string) => void
}

/** The one way out to the browser. */
export async function openLink(url: string, open: HelpPorts['openExternal']): Promise<void> {
  if (!ALLOWED.includes(url)) {
    console.warn('[screen-buddy] open-link blocked code=LINK_DENIED')
    return
  }
  await open(url)
}

export function helpMenu(ports: HelpPorts, files: { log: string; notices: string }): MenuItemConstructorOptions {
  const link = (url: string) => () => void openLink(url, ports.openExternal).catch((error: unknown) => {
    warn('open-link', error)
    ports.notice("Couldn't open the browser.")
  })
  const showLog = () => {
    if (ports.exists(files.log)) ports.reveal(files.log)
    else ports.notice('There is no log file yet. Nothing has been logged.')
  }
  const openNotices = () => void ports.openFile(files.notices).then((problem) => {
    if (!problem) return
    console.warn('[screen-buddy] open-notices failed code=OPEN_FAILED')
    ports.notice("Couldn't open the acknowledgements.")
  }, (error: unknown) => warn('open-notices', error))
  return {
    role: 'help',
    submenu: [
      { label: 'User Guide', click: link(HELP_LINKS.guide) },
      { label: 'Keyboard Shortcuts', click: ports.shortcuts },
      { type: 'separator' },
      { label: 'Show Log File', click: showLog },
      { label: 'Report a Problem', click: link(HELP_LINKS.problem) },
      { type: 'separator' },
      { label: 'Acknowledgements', click: openNotices },
    ],
  }
}
