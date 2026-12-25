// The page a watching phone or laptop runs (served by src/main/watch.ts). View-only: it asks for pictures and nothing else.
// Rule: a picture that may no longer be what is on screen is always marked, never shown as live.

/** @typedef {import('../../shared/watch').WatchedScreen} WatchedScreen */
/** @typedef {{ button: HTMLButtonElement, img: HTMLImageElement, detail: HTMLElement, name: HTMLElement, live: HTMLElement, version: string, fresh: number, screen: WatchedScreen }} Tile */

/** @template {HTMLElement} T @param {string} id @param {new () => T} type @returns {T} */
function find(id, type) {
  const element = document.getElementById(id)
  if (!(element instanceof type)) throw new Error(`No #${id}`)
  return element
}
const form = find('join', HTMLFormElement)
const code = find('code', HTMLInputElement)
const joinError = find('join-error', HTMLElement)
const notice = find('notice', HTMLElement)
const back = find('back', HTMLButtonElement)
const list = find('screens', HTMLElement)

const NO_ANSWER = 'Lost contact with Screen Buddy. Trying again…'
/** After this long without a check, a picture no longer counts as live. */
const STALE = 4000
/** @type {Map<string, Tile>} */
const tiles = new Map()
const page = { watching: false, loaded: false }

/** One line per failure: where, and the error's name, never what was sent. @param {string} where @param {unknown} error */
const warn = (where, error) => console.warn(`[screen-buddy] ${where} failed code=${error instanceof Error ? error.name : typeof error}`)
/** @param {number} ms */
const wait = (ms) => new Promise((done) => { setTimeout(done, ms) })
/** @param {string} path @param {RequestInit} [options] */
const ask = (path, options) => fetch(path, { ...options, signal: AbortSignal.timeout(4000) })
/** The screen shown large, from the address: the phone's Back button then works. */
const chosen = () => (location.hash.startsWith('#screen=') ? decodeURIComponent(location.hash.slice(8)) : null)

/** @param {string} text */
function say(text) {
  if (notice.textContent !== text) notice.textContent = text
  notice.hidden = !text
}

/** @param {string} [why] */
function askForCode(why = '') {
  page.watching = false
  say('')
  list.replaceChildren()
  for (const tile of tiles.values()) URL.revokeObjectURL(tile.img.src)
  tiles.clear()
  back.hidden = true
  document.body.classList.remove('one')
  form.hidden = false
  joinError.textContent = why
  code.focus()
}

/** @param {{ code: string } | { key: string }} what */
async function join(what) {
  /** @type {Response} */
  let res
  try {
    res = await ask('/join', { method: 'POST', body: JSON.stringify(what) })
  } catch (error) {
    warn('join', error)
    return askForCode('Can’t reach Screen Buddy. Check that this device is on the same Wi-Fi.')
  }
  if (res.status === 429) return askForCode('Too many wrong codes. Wait a minute, or scan the QR code.')
  if (!res.ok) return askForCode('key' in what ? 'This link is no longer valid. Enter the code shown now.' : 'That code is not right.')
  code.value = ''
  return start()
}

/** @param {string} tag @param {string} name */
const make = (tag, name) => Object.assign(document.createElement(tag), { className: name })

/** @param {WatchedScreen} screen @returns {Tile} */
function makeTile(screen) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'screen'
  const picture = make('span', 'picture')
  const img = document.createElement('img')
  img.hidden = true
  const detail = make('span', 'detail')
  const caption = make('span', 'caption')
  const name = make('span', 'name')
  const live = make('span', 'live')
  live.textContent = 'LIVE'
  picture.append(img, detail)
  caption.append(name, live)
  button.append(picture, caption)
  button.addEventListener('click', () => {
    // Not by the address: it can still name a screen that has since been removed.
    if (!document.body.classList.contains('one')) location.hash = `screen=${encodeURIComponent(screen.id)}`
  })
  return { button, img, detail, name, live, version: '', fresh: 0, screen }
}

/** @param {Tile} tile */
function drop(tile) {
  URL.revokeObjectURL(tile.img.src)
  tile.img.removeAttribute('src')
  tile.img.hidden = true
  tile.version = ''
}

function render() {
  const one = chosen()
  const single = one !== null && tiles.has(one)
  document.body.classList.toggle('one', single)
  back.hidden = !single
  for (const [id, tile] of tiles) {
    const { screen, button, img, detail, name, live } = tile
    const isLive = screen.state === 'live'
    if (!isLive && tile.version) drop(tile)
    const fresh = isLive && Date.now() - tile.fresh < STALE
    const text = !isLive ? screen.detail : fresh && tile.version ? '' : tile.version ? 'Picture has stopped' : 'Waiting for the picture'
    button.hidden = single && id !== one
    button.disabled = !isLive
    button.classList.toggle('stale', isLive && !fresh)
    if (name.textContent !== screen.name) name.textContent = screen.name
    img.alt = `What ${screen.name} is showing`
    detail.textContent = text
    detail.hidden = !text
    live.hidden = !(fresh && tile.version)
  }
  if (page.loaded && !tiles.size && notice.hidden) say('No screens yet. Add one in Screen Buddy.')
}

/** Keeps the list of screens current. */
async function screens() {
  while (page.watching) {
    if (!document.hidden) {
      try {
        const res = await ask('/screens')
        if (res.status === 401) return askForCode('Watching was turned off or restarted. Enter the code shown now.')
        if (!res.ok) throw Object.assign(new Error('Refused'), { name: `HTTP_${res.status}` })
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
        const found = /** @type {WatchedScreen[]} */ (await res.json())
        for (const [id, tile] of tiles) {
          if (found.some((screen) => screen.id === id)) continue
          drop(tile)
          tile.button.remove()
          tiles.delete(id)
        }
        for (const screen of found) {
          const tile = tiles.get(screen.id)
          if (tile) tile.screen = screen
          else {
            const added = makeTile(screen)
            tiles.set(screen.id, added)
            void pictures(screen.id, added)
          }
        }
        // Same order as in Screen Buddy, without touching tiles that are already in place.
        found.forEach(({ id }, i) => {
          const button = tiles.get(id)?.button
          if (button && list.children[i] !== button) list.insertBefore(button, list.children[i] ?? null)
        })
        page.loaded = true
        say('')
      } catch (error) {
        warn('screens', error)
        say(NO_ANSWER)
      }
    }
    render()
    await wait(1000)
  }
}

/** Keeps one screen's picture current, asking again only after the last answer: a slow network gets fewer pictures, not a queue. */
/** @param {string} id @param {Tile} tile */
async function pictures(id, tile) {
  while (page.watching && tiles.get(id) === tile) {
    if (!document.hidden && tile.screen.state === 'live' && !tile.button.hidden) {
      try {
        const res = await ask(`/screens/${encodeURIComponent(id)}/picture?have=${tile.version}`)
        if (res.status === 200) {
          const blob = await res.blob()
          const before = tile.img.src
          tile.img.src = URL.createObjectURL(blob)
          await tile.img.decode().finally(() => URL.revokeObjectURL(before))
          tile.img.hidden = false
          tile.version = res.headers.get('X-Picture') ?? ''
        }
        if (res.status === 200 || res.status === 204) tile.fresh = Date.now()
        render()
      } catch (error) {
        warn(`picture ${id}`, error)
      }
    }
    await wait(250)
  }
}

// A picture goes stale while a request hangs or the phone sleeps, so check on a clock of its own and on waking.
const recheck = () => { if (page.watching) render() }
setInterval(recheck, 500)
document.addEventListener('visibilitychange', recheck)
window.addEventListener('pageshow', recheck)

function start() {
  form.hidden = true
  if (page.watching) return
  page.watching = true
  page.loaded = false
  void screens()
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  void join({ code: code.value })
})
back.addEventListener('click', () => { location.hash = '' })
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#join=')) location.reload()
  else render()
})

const key = location.hash.startsWith('#join=') ? location.hash.slice(6) : ''
if (key) {
  // The key leaves the address bar at once, so a screenshot or a shared address doesn't pass it on.
  history.replaceState(null, '', '/')
  void join({ key })
} else {
  const res = await ask('/screens').catch((/** @type {unknown} */ error) => {
    warn('screens', error)
    return null
  })
  if (res?.status === 401) askForCode()
  else start()
}
// oxlint-disable-next-line unicorn/require-module-specifiers -- marks this file as a module for the type checker
export {}
