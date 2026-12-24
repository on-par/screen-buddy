import type { FileRef } from '../shared/media'
import type { Snapshot } from '../shared/model'
import { isFile } from './media/media-show'
import type { ShowState } from './show'

/** The logo is a picture: no video, no sound. */
export const isLogo = (value: unknown): value is FileRef =>
  isFile(value) && value.kind === 'image' && (value.chosenAt === undefined || typeof value.chosenAt === 'number')

/** Black or Logo over the picture, for the screens the audience sees. The logo rides along unasked, so it is loaded in time. */
export function withHold(snapshot: Snapshot, { hold, logo }: Pick<ShowState, 'hold' | 'logo'>): Snapshot {
  return { ...snapshot, ...(hold && { hold }), ...(logo && { logo: { kind: 'media', media: logo, fit: 'fit', opacity: 1 } }) }
}
