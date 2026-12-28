// Electron side of spelling and Check service: the control window's IPC, and asking it to measure slide text.
// A thin adapter: the decisions are in spelling.ts, check-service.ts and check-rules.ts.
import { app, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import type { CheckView, FitQuestion, FontQuestion } from '../shared/check-service'
import { isSpellingLanguage, type SpellingSettings } from '../shared/spelling'
import { serviceCheck, type CheckPorts } from './check-service'
import { bundledDictionary } from './dictionaries'
import type { Show } from './outputs'
import { runSpelling } from './spelling'
import { spellingFile } from './spelling-store'

/** How long the page gets to answer about a service's slides or fonts. */
const MEASURE_MS = 10_000
/** The longest text checked at once: well past the 10,000 words of spec 12.7. */
const MAX_TEXT = 1_000_000

/** The settings a page sent that check out. */
function settingsFrom(value: unknown): Partial<Omit<SpellingSettings, 'words'>> {
  if (typeof value !== 'object' || value === null) return {}
  return {
    ...('enabled' in value && typeof value.enabled === 'boolean' && { enabled: value.enabled }),
    ...('churchWords' in value && typeof value.churchWords === 'boolean' && { churchWords: value.churchWords }),
    ...('language' in value && isSpellingLanguage(value.language) && { language: value.language }),
  }
}

export function startSpelling(control: BrowserWindow, show: Show, media: CheckPorts['media']): { check: () => Promise<CheckView>; stop: () => void } {
  const spelling = runSpelling(bundledDictionary, spellingFile(app.getPath('userData')), app.getPreferredSystemLanguages()[0] ?? app.getLocale(), () => {
    const { documentId, service } = show.state()
    return { documentId, ignoredWords: service.ignoredWords ?? [] }
  })
  const send = (channel: string, value: unknown) => {
    if (!control.isDestroyed()) control.webContents.send(channel, value)
  }

  let lastQuestion = 0
  const waiting = new Map<number, (answers: boolean[]) => void>()
  const loaded = new Promise<void>((resolve) => { control.webContents.once('did-finish-load', () => resolve()) })
  const ask = async (channel: 'check:measure' | 'check:fonts', question: Omit<FitQuestion, 'id'> | Omit<FontQuestion, 'id'>): Promise<boolean[]> => {
    await loaded
    const id = ++lastQuestion
    let timer: ReturnType<typeof setTimeout> | undefined
    return await new Promise<boolean[]>((resolve, reject) => {
      waiting.set(id, resolve)
      timer = setTimeout(() => reject(Object.assign(new Error('The page did not answer.'), { code: 'NO_ANSWER' })), MEASURE_MS)
      send(channel, { id, ...question })
    }).finally(() => {
      clearTimeout(timer)
      waiting.delete(id)
    })
  }
  const check = serviceCheck(show, spelling, {
    media, tooLong: (slides) => ask('check:measure', { slides }), fontsMissing: (families) => ask('check:fonts', { families }),
  })

  const isControl = (event: IpcMainInvokeEvent | IpcMainEvent) =>
    !control.isDestroyed() && event.sender === control.webContents && event.senderFrame === event.sender.mainFrame
  ipcMain.on('check:answered', (event, id: unknown, answers: unknown) => {
    if (isControl(event) && typeof id === 'number' && Array.isArray(answers)) waiting.get(id)?.(answers.map((a) => a === true))
  })
  ipcMain.handle('spelling:view', () => spelling.view())
  ipcMain.handle('spelling:check', (event, text: unknown) => {
    if (!isControl(event) || typeof text !== 'string') return []
    if (text.length <= MAX_TEXT) return spelling.misspellings(text)
    console.warn('[screen-buddy] spelling-check failed code=TOO_LONG')
    return []
  })
  ipcMain.handle('spelling:suggest', (event, word: unknown) => (isControl(event) && typeof word === 'string' ? spelling.suggest(word) : []))
  ipcMain.handle('spelling:set', (event, change: unknown) => {
    if (isControl(event)) spelling.set(settingsFrom(change))
  })
  ipcMain.handle('spelling:add', (event, word: unknown) => isControl(event) && typeof word === 'string' && spelling.add(word))
  ipcMain.handle('spelling:remove', (event, word: unknown) => {
    if (isControl(event) && typeof word === 'string') spelling.remove(word)
  })
  ipcMain.handle('spelling:ignore', (event, word: unknown) => {
    if (isControl(event) && typeof word === 'string') spelling.ignore(word)
  })
  ipcMain.handle('check:view', () => check.view())
  ipcMain.handle('check:run', (event) => (isControl(event) ? check.run() : check.view()))
  const offs = [
    spelling.onChange(() => send('spelling:changed', spelling.view())),
    check.onChange(() => send('check:view', check.view())),
  ]
  // A word ignored in the service changes what is underlined too.
  let ignored = show.state().service.ignoredWords
  let { documentId } = show.state()
  offs.push(show.onChange(() => {
    const now = show.state()
    if (now.service.ignoredWords === ignored && now.documentId === documentId) return
    ignored = now.service.ignoredWords
    documentId = now.documentId
    send('spelling:changed', spelling.view())
  }))
  return {
    check: () => check.run(),
    stop() {
      check.stop()
      for (const off of offs) off()
    },
  }
}
