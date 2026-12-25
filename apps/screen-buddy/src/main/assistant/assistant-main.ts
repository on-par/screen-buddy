// The Electron side of the assistant: the keychain, the control window's IPC door, and the network check. No decisions here.
import { app, clipboard, ipcMain, net, safeStorage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { AssistantView, CommandResult } from '../../shared/assistant'
import type { Show } from '../outputs'
import { activityLog } from './activity'
import { parseCommand } from './command'
import { providerBrain } from './providers'
import { recorder, YOU } from './recorder'
import { scriptBrain, scriptCrypt } from './script-brain'
import { assistantSession } from './session'
import { keyVault, type Crypt } from './vault'

const keychain: Crypt = {
  available: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (bytes) => (await safeStorage.decryptStringAsync(bytes)).result,
}

/** The operator's key moments in the Activity log (spec 11.6). */
const MOMENTS: ReadonlySet<string> = new Set(['go_live', 'end_show', 'clear_all'])
const PUSH_EVERY = 50

/** `script` stands in for the providers and the keychain in e2e runs; null in every other run. */
export function startAssistant(control: BrowserWindow, show: Show, folder: string, script: string | null) {
  const log = activityLog(folder)
  const record = recorder(show, log)
  let timer: ReturnType<typeof setTimeout> | undefined
  // Replies stream word by word: the page gets the newest view a few times a second, not every one.
  const push = () => {
    timer ??= setTimeout(() => {
      timer = undefined
      if (!control.isDestroyed()) control.webContents.send('assistant:view', session.view())
    }, PUSH_EVERY)
  }
  const fake = script === null ? null : scriptBrain(script)
  const session = assistantSession({
    show, log, recorder: record, folder,
    vault: keyVault(folder, fake ? scriptCrypt : keychain),
    brains: { claude: fake ?? providerBrain('claude'), chatgpt: fake ?? providerBrain('chatgpt'), grok: fake ?? providerBrain('grok') },
    online: () => fake !== null || net.isOnline(),
    onChange: push,
  })
  // Undo buttons follow the show's undo history, whoever changed it.
  const offShow = show.onChange(push)
  const offLog = log.onChange(push)

  const isControl = (event: IpcMainInvokeEvent) => event.sender === control.webContents && event.senderFrame === event.sender.mainFrame
  ipcMain.handle('assistant:view', (event): AssistantView | null => (isControl(event) ? session.view() : null))
  ipcMain.handle('assistant:command', (event, input: unknown): Promise<CommandResult> | CommandResult => {
    const command = isControl(event) ? parseCommand(input) : null
    if (command) return session.command(command)
    console.warn('[screen-buddy] assistant-command blocked code=BAD_COMMAND')
    return { ok: false, error: 'That didn\'t work. Try again.' }
  })
  ipcMain.handle('assistant:paste', (event) => (isControl(event) && control.isFocused() ? clipboard.readText() : ''))
  app.on('before-quit', log.flush)

  return {
    clientDoor: record.door({ kind: 'client', name: 'MCP client' }),
    operatorDoor: record.door(YOU, MOMENTS),
    stop(): void {
      clearTimeout(timer)
      offShow()
      offLog()
      session.stop()
      log.flush()
      app.off('before-quit', log.flush)
    },
  }
}
