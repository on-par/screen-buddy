import { expect, test } from '@playwright/test'
import { addScreen, launch, laptop, projector, type FakeDisplay, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/**
 * Makes Electron's own `screen` list these displays, then emits what the OS would. No cable moves, but everything from
 * Electron's event on is the shipped path (electron-displays.ts), which the fake displays file replaces in other tests.
 */
const report = (list: FakeDisplay[], event: 'display-added' | 'display-removed' | 'display-metrics-changed' | 'resume' | 'unlock-screen') =>
  launched.app.evaluate(({ screen, powerMonitor }, [displays, name]) => {
    const all = displays.map((d) => ({ ...screen.getPrimaryDisplay(), ...d, id: Number(d.id), scaleFactor: 1 }))
    const operator = all[0] ?? screen.getPrimaryDisplay()
    Object.assign(screen, { getAllDisplays: () => all, getDisplayMatching: () => operator })
    const source: NodeJS.EventEmitter = name === 'resume' || name === 'unlock-screen' ? powerMonitor : screen
    source.emit(name)
  }, [list, event] as const)

test('without the fake displays, Electron saying a display went, came back or the Mac woke up reaches the screen card (39, 41)', async () => {
  launched = await launch({ SCREEN_BUDDY_E2E: '' })
  const { control } = launched
  await report([laptop, projector], 'display-added')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Screens', exact: true }).click()
  const main = control.getByRole('article', { name: 'Main screen' })
  await expect(main).toHaveAttribute('data-status', 'ready')

  for (const [gone, back] of [
    ['display-removed', 'display-added'],
    ['display-metrics-changed', 'display-metrics-changed'],
    // Unplugged and replugged while the Mac slept or was locked: no display event, only the wake-up.
    ['resume', 'unlock-screen'],
  ] as const) {
    await report([laptop], gone)
    await expect(main).toContainText('Display unplugged')
    await expect(control.getByRole('alert')).toContainText('Main lost its display.')
    await report([laptop, projector], back)
    await expect(main).toHaveAttribute('data-status', 'ready')
    await expect(control.getByRole('alert')).toHaveCount(0)
  }
})
