import { describe, expect, it } from 'vitest'
import { PROPRESENTER_TXT, SONGSELECT_OLD_TXT, SONGSELECT_TXT, SONGSELECT_USR } from '../main/songs-import.fixture'
import { splitLyrics } from './lyrics'
import { parseSongs, type ParsedSong } from './song-import'

/** The songs in a file, each with its sections as they become slides. */
const read = (name: string, text: string) => (parseSongs(name, text) ?? []).map((song) => ({ ...song, sections: sectionsOf(song) }))
function sectionsOf(song: ParsedSong) {
  const split = splitLyrics(song.lyrics, song.linesPerSlide)
  return split.ok ? split.sections.map((s) => [s.name, ...s.slides.map((slide) => slide.join(' / '))]) : split.error
}

describe('SongSelect files', () => {
  it('reads a text file: title, sections, authors, copyright and song number, never the licence', () => {
    expect(read('download.txt', SONGSELECT_TXT)).toMatchObject([{
      title: 'Amazing Grace',
      credits: { authors: 'John Newton, John P. Rees', copyright: '© Public Domain', ccli: '1234567' },
      linesPerSlide: 2,
      sections: [
        ['Verse 1', 'Amazing grace how sweet the sound / That saved a wretch like me', 'I once was lost but now am found / Was blind but now I see'],
        ['Bridge', 'Through many dangers toils and snares / I have already come'],
      ],
    }])
  })

  it('reads the older text layout, with a copyright over two lines', () => {
    expect(read('download.txt', SONGSELECT_OLD_TXT)).toMatchObject([{
      title: 'Amazing Grace',
      credits: { authors: 'John Newton, John P. Rees', copyright: '© 1779 First Publisher | Second Publisher', ccli: '1234567' },
      sections: [['Verse 1', 'Amazing grace how sweet the sound / That saved a wretch like me']],
    }])
  })

  it('reads a footer that has only a number', () => {
    const [song] = read('x.txt', 'Grace\n\nVerse 1\nOne\n\nCCLI-Liednummer: 42')
    expect(song).toMatchObject({ title: 'Grace', credits: { ccli: '42' }, sections: [['Verse 1', 'One']] })
    expect(song?.credits).toEqual({ ccli: '42' })
  })

  it.each(['song.usr', 'song.bin', 'song.txt'])('reads a .usr file by its content, whatever its name (%s)', (name) => {
    expect(read(name, SONGSELECT_USR)).toMatchObject([{
      title: 'Holy Holy Holy',
      credits: { authors: 'Reginald Heber, John Bacchus Dykes', copyright: 'Public Domain', ccli: '2345678' },
      sections: [
        ['Verse 1', 'Holy holy holy / Lord God Almighty'],
        ['Pre-Chorus', 'Early in the morning and/then'],
        ['Verse 2', 'All the saints adore Thee'],
      ],
    }])
  })

  it('reads several songs from one .usr file, and sections split by /t alone', () => {
    const text = '[File]\nType=SongSelect Import File\n[S A0000000]\nTitle=One\nFields=Verse 1/tChorus 1\nWords=a/tb\n[S 77]\nTitle=Two\nFields=Verse 1\nWords=c'
    const songs = read('all.usr', text)
    expect(songs.map((s) => [s.title, s.credits, s.sections])).toEqual([
      ['One', {}, [['Verse 1', 'a'], ['Chorus 1', 'b']]],
      ['Two', { ccli: '77' }, [['Verse 1', 'c']]],
    ])
  })

  it('names a .usr section it does not know Misc', () => {
    const text = '[File]\nType=SongSelect Import File\n[S A1]\nTitle=One\nFields=Andere 1\nWords=a/n/t'
    expect(read('x.usr', text)[0]?.sections).toEqual([['Misc 1', 'a']])
  })

  it('keeps the words of a one-section .usr file whole', () => {
    const text = '[File]\nType=SongSelect Import File\n[S A1]\nTitle=One\nFields=Verse 1\nWords=One and/then two/nmore'
    expect(read('x.usr', text)[0]?.sections).toEqual([['Verse 1', 'One and/then two / more']])
  })

  it('keeps the last lyric line when the number follows it with no authors between', () => {
    expect(read('x.txt', 'Grace\n\nVerse 1\nOne\nLast line\nCCLI Song # 42\n\u00a9 2000 Example')[0]).toMatchObject({
      title: 'Grace', credits: { ccli: '42', copyright: '\u00a9 2000 Example' }, sections: [['Verse 1', 'One / Last line']],
    })
  })

  it.each(['photo.bin', 'notes.USR'])('refuses %s when it is not a SongSelect file', (name) => {
    expect(parseSongs(name, 'Verse 1\nhello')).toBeNull()
  })
})

describe('ProPresenter text', () => {
  it('starts a song at each Title line and keeps the slide breaks, groups and repeats', () => {
    const songs = read('export.txt', PROPRESENTER_TXT)
    expect(songs).toMatchObject([
      {
        title: 'Doxology',
        credits: { authors: 'Thomas Ken', copyright: 'Public Domain' },
        linesPerSlide: 3,
        sections: [
          ['Verse 1', 'Praise God from whom all blessings flow / Praise Him all creatures here below / Praise Him above', 'Ye heavenly host / Praise Father Son and Holy Ghost'],
          ['Vamp', 'Amen'],
        ],
      },
      { title: 'Blest Be the Tie', credits: {}, linesPerSlide: 2, sections: [['Chorus', 'Blest be the tie that binds']] },
    ])
    expect(splitLyrics(songs[0]?.lyrics ?? '', 3)).toMatchObject({ arrangement: [0, 1, 0] })
  })

  it.each([
    [1, 'a\n\nb'],
    [2, 'a\nb\n\nc'],
    [3, 'a\nb\nc\n\nd'],
    [4, 'a\nb\nc\nd\n\ne'],
    [4, 'a\nb\nc\nd\ne\n\nf'],
    [2, `${'long '.repeat(11)}\n\nb`],
    [2, 'a\nb\nc\nd'],
  ])('uses %i lines a slide for %j', (lines, words) => {
    expect(parseSongs('x.txt', `Verse 1\n${words}`)?.[0]?.linesPerSlide).toBe(lines)
  })

  it('takes the title from the file name when the text has none', () => {
    expect(read('Be Thou.My Vision.txt', '\uFEFFVerse 1\r\nBe Thou my vision')).toMatchObject([
      { title: 'Be Thou.My Vision', sections: [['Verse 1', 'Be Thou my vision']] },
    ])
    expect(read('Vision.txt', 'Title:\nVerse 1\nBe Thou my vision')[0]?.title).toBe('Vision')
  })

  it('takes a first line as the title only when it stands alone above a label or repeats the file name', () => {
    expect(read('x.txt', 'My Hymn\n\nVerse 1\nWords')[0]).toMatchObject({ title: 'My Hymn', sections: [['Verse 1', 'Words']] })
    expect(read('my hymn.txt', 'My Hymn\nWords')[0]).toMatchObject({ title: 'My Hymn', sections: [['Verse 1', 'Words']] })
    expect(read('x.txt', 'First words\nMore words\n\nVerse 2\nWords')[0]).toMatchObject({ title: 'x', sections: [['Verse 1', 'First words / More words'], ['Verse 2', 'Words']] })
    expect(read('x.txt', 'First words\n\nMore words')[0]?.title).toBe('x')
  })

  it('takes a closing copyright block off the lyrics', () => {
    const [song] = read('x.txt', 'Verse 1\nWords\n\nWords and Music by Ann Example\n© 2020 Example Music\nAll rights reserved\n\n')
    expect(song).toMatchObject({ credits: { authors: 'Ann Example', copyright: '© 2020 Example Music | All rights reserved' }, sections: [['Verse 1', 'Words']] })
    const [plain] = read('x.txt', 'Verse 1\nWords\n\n(c) 1999 Example Music')
    expect(plain).toMatchObject({ credits: { copyright: '(c) 1999 Example Music' }, sections: [['Verse 1', 'Words']] })
  })

  it('never takes lyrics for credits: "(C)" is a chorus, and "written by" needs a copyright line', () => {
    const [song] = read('x.txt', 'Verse 1\nWords\n\n(C)\nWritten by the hand of God')
    expect(song).toMatchObject({ credits: {}, sections: [['Verse 1', 'Words'], ['Chorus', 'Written by the hand of God']] })
  })

  it('keeps text above the first Title line as its own song, so no words are lost', () => {
    expect(read('x.txt', 'Verse 1\nLoose\n\nTitle: Next\nVerse 1\nWords').map((s) => s.title)).toEqual(['x', 'Next'])
  })

  it('keeps the first line of a song that has a Title line, even with a SongSelect footer or the file named after it', () => {
    const [song] = read('First words.txt', 'Title:  Tagged \nFirst words\n\nVerse 2\nMore\n\nCCLI Song # 12\nAnn Example\nCopyright 2020 Example')
    expect(song).toMatchObject({
      title: 'Tagged', credits: { authors: 'Ann Example', copyright: 'Copyright 2020 Example', ccli: '12' },
      sections: [['Verse 1', 'First words'], ['Verse 2', 'More']],
    })
  })

  it('looks for closing credits only in the last block', () => {
    const [song] = read('x.txt', 'Verse 1\nWritten in the stars by night\nPublic domain of kings\n\nVerse 2\nWords\n\nWords by Ann Example\nMusic by Ben Example\n\u00a9 2020 Example')
    expect(song).toMatchObject({
      credits: { authors: 'Ann Example, Ben Example', copyright: '\u00a9 2020 Example' },
      sections: [['Verse 1', 'Written in the stars by night / Public domain of kings'], ['Verse 2', 'Words']],
    })
    expect(read('x.txt', 'Verse 1\nWe sing (c) 1999\nAnd subtitle: hope\nMy writer: grace')[0]).toMatchObject({
      credits: {}, sections: [['Verse 1', 'We sing (c) 1999 / And subtitle: hope', 'My writer: grace']],
    })
  })

  it('keeps a first line that has no blank line or label under it', () => {
    expect(read('x.txt', '\nFirst words\nVerse 2\nMore')[0]).toMatchObject({ title: 'x', sections: [['Verse 1', 'First words'], ['Verse 2', 'More']] })
    expect(read('x.txt', 'Author: Ann\nWriter: Ben\n\nVerse 1\nWords')[0]).toMatchObject({ title: 'x', credits: { authors: 'Ann' }, sections: [['Verse 1', 'Words']] })
  })

  it('reads tabs, old Mac line endings and stray spaces as plain text', () => {
    expect(read('x.txt', '  Verse 1  \r  Two\twords  \r')[0]).toMatchObject({ lyrics: 'Verse 1\nTwo words' })
  })

  it.each([
    ['labelled', 'Title: Grace\nArtist: Ann\nCCLI: 12\n\nVerse 1\nOne\nTwo\n\nChorus\nThree', [['Verse 1', 'One / Two'], ['Chorus', 'Three']]],
    ['unlabelled', 'Title: Grace\nArtist: Ann\nCCLI: 12\n\nOne\nTwo', [['Verse 1', 'One / Two']]],
  ])('reads a song number above %s words without losing any', (_name, text, sections) => {
    const [song] = read('x.txt', text)
    expect(song).toMatchObject({ title: 'Grace', sections })
    expect(song?.credits).toEqual({ authors: 'Ann', ccli: '12' })
  })

  it('takes neither a title nor words from a song number, wherever it is', () => {
    expect(read('Grace.txt', 'CCLI: 12\n\nVerse 1\nOne')[0]).toMatchObject({ title: 'Grace', credits: { ccli: '12' }, sections: [['Verse 1', 'One']] })
    expect(read('x.txt', 'Verse 1\nOne\n\nCCLI Song # 12\n\u00a9 2020 Example\n\nVerse 2\nTwo')[0]?.sections).toContainEqual(['Verse 2', 'Two'])
  })

  it.each(['\n', '\n\n'])('reads a song number under an untagged title without losing any words (%j between)', (gap) => {
    expect(read('x.txt', `Grace${gap}CCLI Song # 12\n\nOne\nTwo\n\nThree`)[0]).toMatchObject({
      title: 'Grace', credits: { ccli: '12' }, sections: [['Verse 1', 'One / Two'], ['Verse 2', 'Three']],
    })
  })

  it('reads a copyright header with no blank line between it and the words', () => {
    expect(read('x.txt', 'Title: Grace\nArtist: Ann\nCopyright: Public Domain\nVerse 1\nOne\nTwo')[0]).toMatchObject({
      title: 'Grace', credits: { authors: 'Ann', copyright: 'Public Domain' }, sections: [['Verse 1', 'One / Two']],
    })
  })

  it('keeps a "written by" lyric in the section a copyright line closes, and still takes the credits right above that line', () => {
    const verse = 'Title: Grace\n\nVerse 1\nOne\n\nVerse 2\nWritten in the book by grace\nMy name is there'
    const sections = [['Verse 1', 'One'], ['Verse 2', 'Written in the book by grace / My name is there']]
    const [song] = read('x.txt', `${verse}\n\u00a9 2001 Example`)
    expect(song).toMatchObject({ sections })
    expect(song?.credits).toEqual({ copyright: '\u00a9 2001 Example' })
    expect(read('x.txt', `${verse}\nWords by Ann Example\nMusic by Ben Example\n\u00a9 2001 Example`)[0]).toMatchObject({
      credits: { authors: 'Ann Example, Ben Example', copyright: '\u00a9 2001 Example' }, sections,
    })
  })

  it('gives a title with no words an empty song', () => {
    expect(read('x.txt', 'Title: Blank\nArtist: Nobody')).toMatchObject([{ title: 'Blank', lyrics: '', credits: { authors: 'Nobody' } }])
  })
})
