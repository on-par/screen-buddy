// Turns a drawn page into a PNG off the page's own thread, so the controls stay quick, and a covered window doesn't
// slow it down (canvas.toBlob waits for idle time). One at a time: a picture in, its bytes (or null) out.
import { warn } from '../../shared/warn'

const encode = async (picture: ImageBitmap): Promise<ArrayBuffer | null> => {
  const canvas = new OffscreenCanvas(picture.width, picture.height)
  canvas.getContext('2d')?.drawImage(picture, 0, 0)
  picture.close()
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
}

addEventListener('message', (event: MessageEvent<ImageBitmap>) => {
  encode(event.data)
    .catch((error: unknown) => {
      warn('deck-png', error)
      return null
    })
    .then((bytes) => postMessage(bytes, bytes ? { transfer: [bytes] } : {}))
    .catch((error: unknown) => warn('deck-png', error))
})
