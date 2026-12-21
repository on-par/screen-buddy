import type { FileRef } from './media'

export interface MediaCheck {
  file: FileRef
  uses: string[]
  status: 'available' | 'missing' | 'unreadable' | 'unsupported' | 'ready'
}
