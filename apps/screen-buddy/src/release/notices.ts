// The licences of what ships in the app, as resources/THIRD_PARTY_NOTICES.txt. scripts/third-party-notices.mjs writes it
// and notices.spec.ts fails when it is out of date. Node runs this file as it is: only type syntax it can strip.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const entry = z.object({
  version: z.string(),
  license: z.string(),
  dev: z.boolean(),
  link: z.boolean(),
  os: z.array(z.string()),
  cpu: z.array(z.string()),
}).partial()
type LockEntry = z.infer<typeof entry>

/** Build-time packages whose files end up in the app all the same (dictionary-alias.ts). */
const BUNDLED = new Set(['dictionary-en', 'dictionary-en-gb'])

const INTRO = `Screen Buddy is released under the MIT licence. It includes the work of others, listed here with their licences.

Electron and Chromium, which Screen Buddy runs on, have notices of their own: LICENSE.electron.txt and
LICENSES.chromium.html, next to this file inside the app.

Berean Standard Bible
The text is in the public domain, dedicated as of April 30, 2023. https://berean.bible/terms.htm`

const RULE = '='.repeat(80)
const nameOf = (path: string) => path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
/** By code unit, so every machine writes the same order. */
const byText = (a: string, b: string) => (a < b ? -1 : Number(a > b))

/** The packages that ship in the Apple Silicon app, from package-lock.json, so the answer is the same on every machine. */
export function shippedPackages(packages: Record<string, LockEntry>): [string, LockEntry][] {
  return Object.entries(packages)
    .filter(([path, { dev, link, os, cpu }]) => path.includes('node_modules/') && !link
      && (!dev || BUNDLED.has(nameOf(path))) && (os ?? ['darwin']).includes('darwin') && (cpu ?? ['arm64']).includes('arm64'))
    .toSorted(([a], [b]) => byText(nameOf(a), nameOf(b)) || byText(a, b))
}

/** Every licence and notice file in a package, those of the code it bundles included. */
function licenceTexts(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.includes('node_modules/') && /(?:^|\/)(?:licen[cs]e|notice|copying)[^/]*$/i.test(file) && statSync(join(folder, file)).isFile())
    .toSorted(byText)
    .map((file) => readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n').trim())
}

/** The whole notices file. Packages with the same licence text share it. */
export function thirdPartyNotices(root: string): string {
  const { packages } = z.object({ packages: z.record(z.string(), entry) }).parse(JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')))
  const shipped = shippedPackages(packages)
  const sections = new Map<string, string[]>()
  for (const [path, { version, license, os }] of shipped) {
    const name = nameOf(path)
    if (!license) throw new Error(`${name} names no licence.`)
    // The Mac-only part of a package is not installed on the Linux checks, so it points at the package it belongs to.
    const owner = os && shipped.find(([other]) => path.startsWith(`${other}-`))?.[0]
    if (!owner && !existsSync(join(root, path))) throw new Error(`${name} is not installed. Run npm ci.`)
    const texts = owner ? [`Part of ${nameOf(owner)}, under the same licence.`] : licenceTexts(join(root, path))
    const text = texts.join(`\n\n${'-'.repeat(80)}\n\n`) || `The package has no licence file. It names its licence: ${license}.`
    sections.set(text, [...(sections.get(text) ?? []), `${name} ${version} (${license})`])
  }
  return `${[INTRO, ...[...sections].map(([text, names]) => `${names.join('\n')}\n\n${text}`)].join(`\n\n${RULE}\n`)}\n`
}
