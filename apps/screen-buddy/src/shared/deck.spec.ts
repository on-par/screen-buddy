import { describe, expect, it } from 'vitest'
import { deckPages, deckTitle, isPdf, keptPages, MAX_DECK_PAGES, movePage, PAGE_FRAME, pageRead, pageScale, togglePage, DECK_MESSAGE } from './deck'

describe('a finished PDF deck under review (issue 15)', () => {
  it('knows a PDF by its extension and titles the item after the file', () => {
    expect(['Grace.pdf', 'Grace.PDF', 'Grace.pdf.docx', 'pdf'].map(isPdf)).toEqual([true, true, false, false])
    expect(['Grace 2.0.pdf', ' .pdf'].map(deckTitle)).toEqual(['Grace 2.0', 'Slides'])
  })

  it('keeps every page in order until the operator changes it', () => {
    expect(keptPages(deckPages(3))).toEqual([1, 2, 3])
    expect(deckPages(1)).toEqual([{ page: 1, state: 'reading', kept: true }])
  })

  it('leaves a page out and puts it back in its place', () => {
    const without = togglePage(deckPages(3), 2)
    expect(keptPages(without)).toEqual([1, 3])
    expect(keptPages(togglePage(without, 2))).toEqual([1, 2, 3])
  })

  it('moves a page one place at a time, and not past either end', () => {
    const moved = movePage(deckPages(3), 3, -1)
    expect(keptPages(moved)).toEqual([1, 3, 2])
    expect(keptPages(movePage(moved, 1, 1))).toEqual([3, 1, 2])
    expect(keptPages(movePage(moved, 1, -1))).toEqual([1, 3, 2])
    expect(keptPages(movePage(moved, 2, 1))).toEqual([1, 3, 2])
    expect(keptPages(movePage(moved, 9, 1))).toEqual([1, 3, 2])
  })

  it('leaves out a page that cannot be read, and never puts it back', () => {
    const read = pageRead(pageRead(deckPages(2), 1, 'ready'), 2, 'unreadable')
    expect(read).toEqual([{ page: 1, state: 'ready', kept: true }, { page: 2, state: 'unreadable', kept: false }])
    expect(keptPages(togglePage(read, 2))).toEqual([1])
    expect(DECK_MESSAGE.cantRead(2)).toContain('Page 2')
    expect(DECK_MESSAGE.tooLong).toContain(String(MAX_DECK_PAGES))
  })

  it('keeps a page with a damaged picture until the operator leaves it out', () => {
    const read = pageRead(deckPages(2), 2, 'damaged')
    expect(read[1]).toEqual({ page: 2, state: 'damaged', kept: true })
    expect(keptPages(togglePage(read, 2))).toEqual([1])
    expect(keptPages(pageRead(togglePage(deckPages(2), 2), 2, 'ready'))).toEqual([1])
  })

  it('fits wide, 4:3 and tall pages in the frame with their proportions kept', () => {
    expect(pageScale({ width: 960, height: 540 }, PAGE_FRAME)).toBeCloseTo(2560 / 960)
    expect(pageScale({ width: 720, height: 540 }, PAGE_FRAME)).toBeCloseTo(1440 / 540)
    expect(pageScale({ width: 612, height: 792 }, PAGE_FRAME)).toBeCloseTo(1440 / 792)
  })
})
