import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dnsSdAdvertiser, run } from './advertise'
import { FakeAdvertiser } from './fake-advertiser'

class FakeChild extends EventEmitter {
  killed = false
  constructor(readonly command: string, readonly args: string[]) {
    super()
  }
  kill() {
    this.killed = true
  }
}

let children: FakeChild[]
let warned: string[]
const mac = { id: 'b7c1', name: 'Studio Mac' }
const setUp = () => dnsSdAdvertiser((command, args) => {
  const child = new FakeChild(command, args)
  children.push(child)
  return child
})
const states = () => children.map((child) => child.killed)

beforeEach(() => {
  children = []
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((line: string) => { warned.push(line) })
})
afterEach(() => { vi.restoreAllMocks() })

describe('Bonjour', () => {
  it('says where the control server is and who the Mac is, and nothing more', () => {
    const advertiser = setUp()
    expect(advertiser.running()).toBe(false)
    advertiser.start(mac)
    expect(advertiser.running()).toBe(true)
    expect(children.map(({ command, args }) => [command, ...args])).toEqual([
      ['/usr/bin/dns-sd', '-R', 'Studio Mac', '_screenbuddy._tcp', 'local', '7412', 'v=1', 'id=b7c1', 'path=/api/v1'],
    ])
  })

  it('fits a long name in 63 bytes without cutting a letter, and has one for a Mac without', () => {
    const advertiser = setUp()
    advertiser.start({ ...mac, name: 'é'.repeat(40) })
    advertiser.start({ ...mac, name: 'x'.repeat(63) })
    advertiser.start({ ...mac, name: ' ' })
    expect(children.map(({ args }) => args[1])).toEqual(['é'.repeat(31), 'x'.repeat(63), 'Screen Buddy'])
  })

  it('stops when told, without calling that a failure', () => {
    const advertiser = setUp()
    advertiser.stop()
    advertiser.start(mac)
    advertiser.stop()
    expect(states()).toEqual([true])
    children[0]?.emit('exit', null, 'SIGTERM')
    expect(advertiser.running()).toBe(false)
    expect(warned).toEqual([])
  })

  it('has one advertisement at a time: a new one replaces the old', () => {
    const advertiser = setUp()
    advertiser.start(mac)
    advertiser.start({ ...mac, name: 'New name' })
    expect(states()).toEqual([true, false])
    children[0]?.emit('exit', null, 'SIGTERM')
    expect(advertiser.running()).toBe(true)
  })

  it.each([
    ['exits', 'EXIT_1', (child?: FakeChild) => child?.emit('exit', 1, null)],
    ['is killed', 'EXIT_SIGKILL', (child?: FakeChild) => child?.emit('exit', null, 'SIGKILL')],
    ['can’t start', 'ENOENT', (child?: FakeChild) => child?.emit('error', Object.assign(new Error('spawn'), { code: 'ENOENT' }))],
  ])('says once that it is not running when dns-sd %s, and can start again', (_, code, end) => {
    const advertiser = setUp()
    advertiser.start(mac)
    end(children[0])
    children[0]?.emit('exit', 1, null)
    expect(advertiser.running()).toBe(false)
    expect(warned).toEqual([`[screen-buddy] control-advertise failed code=${code}`])
    advertiser.start(mac)
    expect(advertiser.running()).toBe(true)
    expect(states()).toEqual([false, false])
  })
})

const isRunning = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    expect(error).toMatchObject({ code: 'ESRCH' })
    return false
  }
}

describe('the command that advertises', () => {
  let folder: string
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'advertise-')) })
  afterEach(() => { rmSync(folder, { recursive: true }) })

  it.each([
    ['is told to stop', (child: ReturnType<typeof run>) => child.kill()],
    // What the system does when the app crashes or is force-quit.
    ['loses the app', (child: ReturnType<typeof run>) => child.stdin.destroy()],
  ])('ends when it %s', async (_, end) => {
    const file = join(folder, 'pid')
    const child = run('/bin/sh', ['-c', 'echo $$ > "$0"; exec sleep 30', file])
    await vi.waitFor(() => { expect(readFileSync(file, 'utf8')).toMatch(/^\d+\n$/) }, 5000)
    const pid = Number(readFileSync(file, 'utf8'))
    expect(isRunning(pid)).toBe(true)
    end(child)
    await vi.waitFor(() => { expect(isRunning(pid)).toBe(false) }, 5000)
  })

  it('says how the command ended by itself', async () => {
    const child = run('/bin/sh', ['-c', 'exit "$1"', 'sh', '7'])
    expect(await new Promise((resolve) => { child.on('exit', resolve) })).toBe(7)
  })
})

it('the fake one remembers what it was told', () => {
  const fake = new FakeAdvertiser()
  fake.start(mac)
  expect([fake.running(), fake.host]).toEqual([true, mac])
  fake.stop()
  expect(fake.running()).toBe(false)
})
