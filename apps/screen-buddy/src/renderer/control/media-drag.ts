// Dragging media from the bin: the drag carries the file's path, under one type for pictures and one for sound,
// because a drop target can only read the types until the drop.
import type { FileRef } from '../../shared/media'

export const PICTURE_DRAG = 'application/x-screen-buddy-picture'
export const SOUND_DRAG = 'application/x-screen-buddy-sound'

export function startMediaDrag(data: DataTransfer, file: FileRef): void {
  data.effectAllowed = 'copy'
  data.setData(file.kind === 'audio' ? SOUND_DRAG : PICTURE_DRAG, file.path)
}

/** The dragged file's path, or '' when this is some other drag. */
export const draggedMedia = (data: DataTransfer): string => data.getData(PICTURE_DRAG) || data.getData(SOUND_DRAG)

export const carries = (data: DataTransfer, ...types: string[]): boolean => types.some((type) => data.types.includes(type))
