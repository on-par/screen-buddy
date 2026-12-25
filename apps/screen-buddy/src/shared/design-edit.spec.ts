import { describe, expect, it } from 'vitest'
import type { DesignElement } from './design'
import { addElement, change, copyElement, freeName, historyOf, linesOf, moveBox, plainDesign, record, redo, resizeBox, restack, undo } from './design-edit'
import { BUILT_IN_STYLE } from './style'

const order = (elements: DesignElement[]) => elements.map((e) => e.id).join('')
const box = { x: 20, y: 30, width: 20, height: 10 }

describe('moving', () => {
  it('moves freely and never leaves the slide', () => {
    expect(moveBox(box, 7, -4)).toEqual({ box: { ...box, x: 27, y: 26 }, guides: { x: [], y: [] } })
    expect(moveBox(box, 500, 500).box).toEqual({ ...box, x: 80, y: 90 })
    expect(moveBox(box, -500, -500).box).toEqual({ ...box, x: 0, y: 0 })
  })

  it('snaps to the middle, the safe margin and other elements, and shows the line it snapped to', () => {
    const lines = linesOf([{ x: 60, y: 70, width: 8, height: 8 }])
    expect(moveBox(box, 19.5, 0, lines)).toMatchObject({ box: { x: 40 }, guides: { x: [50], y: [] } })
    expect(moveBox(box, -14.2, -24.5, lines)).toMatchObject({ box: { x: 5, y: 5 }, guides: { x: [5], y: [5] } })
    expect(moveBox(box, 40.8, 29.4, lines)).toMatchObject({ box: { x: 60, y: 60 }, guides: { x: [60], y: [70] } })
    expect(moveBox(box, 6, 0, lines).guides.x).toEqual([])
  })
})

describe('resizing', () => {
  it('drags one side or corner and keeps the opposite one still', () => {
    expect(resizeBox(box, 'e', 5, 9).box).toEqual({ ...box, width: 25 })
    expect(resizeBox(box, 'nw', -5, -10).box).toEqual({ x: 15, y: 20, width: 25, height: 20 })
    expect(resizeBox(box, 's', 9, 3).box).toEqual({ ...box, height: 13 })
  })

  it('stays on the slide, never turns inside out, and snaps the dragged edge', () => {
    expect(resizeBox(box, 'se', 900, 900).box).toEqual({ x: 20, y: 30, width: 80, height: 70 })
    expect(resizeBox(box, 'w', 900, 0).box).toEqual({ x: 39, y: 30, width: 1, height: 10 })
    expect(resizeBox(box, 'n', 0, -900).box).toEqual({ x: 20, y: 0, width: 20, height: 40 })
    expect(resizeBox(box, 'e', 9.4, 0, linesOf([]))).toEqual({ box: { ...box, width: 30 }, guides: { x: [50], y: [] } })
  })
})

describe('elements', () => {
  it('adds the slide’s words first, then text of its own, each with its own name', () => {
    const one = addElement([], 'text')
    const two = addElement(one.elements, 'text')
    const three = addElement(two.elements, 'text')
    expect(three.elements.map((e) => [e.name, e.kind === 'text' && e.words === true])).toEqual([['Words', true], ['Text', false], ['Text 2', false]])
    expect(new Set(three.elements.map((e) => e.id)).size).toBe(3)
    expect(three.id).toBe(three.elements[2]?.id)
    const shapes = addElement(addElement(addElement([], 'box').elements, 'ellipse').elements, 'picture').elements
    expect(shapes).toMatchObject([{ name: 'Box', shape: 'box' }, { name: 'Circle', shape: 'ellipse' }, { name: 'Picture', kind: 'picture', file: null }])
  })

  it('never gives two elements one id, after a delete too', () => {
    const { elements } = addElement(addElement([], 'box').elements, 'box')
    const left = elements.slice(1)
    expect(new Set(addElement(left, 'box').elements.map((e) => e.id)).size).toBe(2)
  })

  it('copies in front, a little lower; a copy of the words is text of its own', () => {
    const { elements, id } = addElement([], 'text')
    const copy = copyElement(elements, id)
    expect(copy.elements[1]).toMatchObject({ name: 'Words 2', box: { x: 18, y: 43 } })
    expect(copy.elements[1]).not.toHaveProperty('words')
    const shape = addElement([], 'box')
    expect(copyElement(shape.elements, shape.id).elements[1]).toMatchObject({ name: 'Box 2', shape: 'box' })
    expect(copyElement(elements, 'gone').elements).toBe(elements)
  })

  it('moves one step to the front or back, and stops at the ends', () => {
    const all: DesignElement[] = ['a', 'b', 'c'].map((id) => ({ id, kind: 'shape', name: id, shape: 'box', box, color: '#000000' }))
    expect(order(restack(all, 'a', 1))).toBe('bac')
    expect(order(restack(all, 'c', -1))).toBe('acb')
    expect(order(restack(all, 'c', 1))).toBe('abc')
    expect(order(restack(all, 'a', -1))).toBe('abc')
    expect(order(restack(all, 'gone', 1))).toBe('abc')
    expect(change(all, 'b', (e) => ({ ...e, name: 'new' })).map((e) => e.name)).toEqual(['a', 'new', 'c'])
    expect(freeName(all, 'B')).toBe('B 2')
    expect(freeName(all, 'b', 'b')).toBe('b')
  })

  it('starts a plain slide from how its words already look', () => {
    const style = { ...BUILT_IN_STYLE, size: 6 }
    expect(plainDesign({ ...style, position: { mode: 'lower' } })).toMatchObject([{ words: true, box: { x: 5, y: 5, width: 90, height: 90 }, style: { size: 6, position: { mode: 'lower' } } }])
    expect(plainDesign({ ...style, position: { mode: 'custom', offset: 20 } })).toMatchObject([{ style: { position: { mode: 'middle' } } }])
  })
})

describe('undo', () => {
  it('goes back and forward, and a new change ends the redo', () => {
    const three = record(record(historyOf(1), 2), 3)
    const back = undo(undo(three))
    expect(back.present).toBe(1)
    expect(undo(back)).toBe(back)
    expect(redo(redo(back)).present).toBe(3)
    expect(redo(three)).toBe(three)
    expect(redo(record(undo(three), 9)).present).toBe(9)
  })

  it('takes one drag, or one run of typing, back in one step', () => {
    const typed = ['h', 'he', 'hey'].reduce((h, next) => record(h, next, 'text'), historyOf(''))
    expect(undo(typed).present).toBe('')
    expect(undo(record(typed, 'hey!', 'other')).present).toBe('hey')
    // After an undo, the same kind of change is a step of its own again.
    expect(undo(record(undo(record(typed, 'x', 'a')), 'y', 'text')).present).toBe('hey')
  })
})
