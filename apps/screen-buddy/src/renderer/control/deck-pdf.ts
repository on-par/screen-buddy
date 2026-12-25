// Draws a finished PDF's pages with pdf.js (issue 15). Loaded only when a deck is opened. The PDF is parsed in a worker,
// from bytes; the fonts, character maps and decoders it may need ship with the app, so nothing is fetched from outside.
import { getDocument, OPS, PasswordException, PDFWorker } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url&no-inline'
import { DECK_MESSAGE, MAX_DECK_PAGES, pageScale } from '../../shared/deck'
import { warn } from '../../shared/warn'

const assets = new Map(
  Object.entries(import.meta.glob<string>(
    [
      '../../../../../node_modules/pdfjs-dist/{cmaps,standard_fonts}/*.{bcmap,pfb,ttf}',
      '../../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm',
    ],
    { query: '?url&no-inline', import: 'default', eager: true },
  )).map(([path, url]) => [path.split('/').at(-1) ?? path, url]),
)

/** How pdf.js asks for one of the files it ships with. */
class Assets {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = assets.get(filename)
    if (!url) throw new DOMException(filename, 'NotFoundError')
    return new Uint8Array(await (await fetch(url)).arrayBuffer())
  }
}

export interface Deck {
  pages: number
  /** One page as a picture that fits `frame`, on white, as it would print. Rejects when the page can't be read. */
  draw(page: number, frame: { width: number; height: number }): Promise<HTMLCanvasElement>
  /** True when a picture on the page can't be read: pdf.js leaves it blank and carries on. Ask before `draw`. */
  damaged(page: number): Promise<boolean>
  /** The same page as PNG bytes. One call at a time. */
  png(page: number, frame: { width: number; height: number }): Promise<Uint8Array>
  close(): void
}

/** Opens a PDF, or says why it can't be. */
export async function openDeck(bytes: Uint8Array): Promise<Deck | { error: string }> {
  const port = new Worker(workerUrl, { type: 'module' })
  const worker = PDFWorker.create({ port })
  // Every page is read back as a picture, so drawing it off the GPU is quicker and leaves the GPU to the screens.
  const task = getDocument({ data: bytes, worker, BinaryDataFactory: Assets, useWorkerFetch: false, enableHWA: false, verbosity: 0 })
  const encoder = new Worker(new URL('./png-worker.ts', import.meta.url), { type: 'module' })
  const broken = new Promise<never>((_resolve, reject) => {
    encoder.addEventListener('error', () => reject(new DOMException('No encoder', 'EncodingError')), { once: true })
  })
  broken.catch((error: unknown) => warn('deck-encoder', error))
  const close = () => {
    encoder.terminate()
    task.destroy()
      .catch((error: unknown) => warn('deck-close', error))
      .finally(() => {
        worker.destroy()
        port.terminate()
      })
  }
  try {
    const pdf = await task.promise
    if (pdf.numPages > MAX_DECK_PAGES) {
      close()
      return { error: DECK_MESSAGE.tooLong }
    }
    const draw: Deck['draw'] = async (number, frame) => {
      const page = await pdf.getPage(number)
      const viewport = page.getViewport({ scale: pageScale(page.getViewport({ scale: 1 }), frame) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      // Print, not display: display drawing waits for screen frames, and stops when this window is covered.
      await page.render({ canvas, viewport, intent: 'print' }).promise
      page.cleanup()
      return canvas
    }
    return {
      pages: pdf.numPages,
      close,
      draw,
      async damaged(number) {
        const page = await pdf.getPage(number)
        const { fnArray, argsArray } = await page.getOperatorList({ intent: 'print' })
        for (const [i, fn] of fnArray.entries()) {
          if (fn !== OPS.paintImageXObject && fn !== OPS.paintImageXObjectRepeat) continue
          const args: unknown = argsArray[i]
          const id = String(Array.isArray(args) ? args[0] : args)
          // pdf.js keeps a picture that several pages share under a g_ name, apart from the page's own.
          const objects = id.startsWith('g_') ? page.commonObjs : page.objs
          if (await new Promise((resolve) => { objects.get(id, resolve) }) === null) return true
        }
        return false
      },
      async png(number, frame) {
        const picture = await createImageBitmap(await draw(number, frame))
        const encoded = await Promise.race([broken, new Promise<ArrayBuffer | null>((resolve) => {
          encoder.addEventListener('message', (event: MessageEvent<ArrayBuffer | null>) => resolve(event.data), { once: true })
          encoder.postMessage(picture, [picture])
        })])
        if (!encoded) throw new DOMException('No picture', 'EncodingError')
        return new Uint8Array(encoded)
      },
    }
  } catch (error) {
    warn('deck-open', error)
    close()
    return { error: error instanceof PasswordException ? DECK_MESSAGE.locked : DECK_MESSAGE.cantOpen }
  }
}
