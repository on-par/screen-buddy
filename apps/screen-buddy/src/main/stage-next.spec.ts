import { expect, it } from 'vitest'
import type { Snapshot } from '../shared/model'
import { amazingGraceService } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'

it('before the first cue, Stage and its preview show the selected item that Next will take', () => {
  const bounds = { x: 0, y: 0, width: 1280, height: 720 }
  const displays = new FakeDisplays([{ id: '1', label: 'Mac', bounds }])
  const frames: Snapshot[] = []
  const show = runShow(displays, {
    open: () => ({ show: snapshot => frames.push(snapshot), close: () => undefined }),
  }, { getBounds: () => bounds, setBounds: () => undefined }, amazingGraceService())
  show.act({ type: 'add_screen', name: 'Stage', layout: 'stage', target: { type: 'window' } })
  show.act({ type: 'go_live' })
  show.act({ type: 'add_text_item', title: 'Closing', text: 'See you Sunday' })
  expect(show.view().next?.lines).toEqual(['See you Sunday'])
  expect(show.view().screens[0]?.snapshot.stage?.next).toEqual(show.view().next?.lines)
  expect(frames.at(-1)?.stage?.next).toEqual(show.view().next?.lines)
  show.act({ type: 'next' })
  expect(frames.at(-1)?.stage?.current).toEqual(['See you Sunday'])
  show.stop()
})
