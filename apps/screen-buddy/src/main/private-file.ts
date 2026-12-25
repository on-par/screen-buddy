// Files with secrets in them: only this user can read them, and a crash never leaves half of one.
import { renameSync, rmSync, writeFileSync } from 'node:fs'

/** Throws when the file could not be written: the old one is then still there. */
export function writePrivate(path: string, text: string): void {
  const temp = `${path}.tmp`
  // A temp file left by a crash may have looser permissions, and `mode` only counts for a new file.
  rmSync(temp, { force: true })
  try {
    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
