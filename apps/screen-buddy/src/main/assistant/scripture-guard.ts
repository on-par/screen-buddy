// The assistant never writes Bible text. This is code at the action layer, not a prompt: whatever the model sends, text
// that looks like scripture is refused before the show sees it. It does not compare with the bundled Bible yet, so this
// works from signs (a reference beside prose, verse numbers, well-known verses, what the operator just asked for) and
// refuses when unsure. The operator can always look a passage up or import it.
import type { Item, Slide } from '../../shared/model'
import { findReferences, type Reference } from '../../shared/scripture'

export const SCRIPTURE_REFUSED =
  'The assistant can\'t write or change Bible text. Look the passage up in a Bible you trust, then paste it in or use Import notes.'

/** Plain lower-case words, whatever marks, invisible characters or line breaks are between them. */
const wordsOf = (text: string): string[] =>
  text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().replace(/['’‘]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []

/** Words people use to cite a passage without quoting it: "Turn with me to", "Reading from", "Sermon text". */
const CITING = new Set(wordsOf(
  'a an and the of in on at to from for with by our we us me my your you today todays tonight now please open turn read reading readings reader ' +
  'scripture scriptures bible passage passages text texts verse verses chapter chapters book psalm see cf also part week series sermon message ' +
  'study lesson gospel epistle testament old new first second third led title notes main memory key',
))

/** Short, distinctive openings of often quoted verses, in the common translations. A line of these is scripture with no reference at all. */
const KNOWN = [
  'in the beginning god created', 'let there be light', 'be fruitful and multiply', 'you shall have no other gods', 'thou shalt have no other gods',
  'the lord bless you and keep you', 'the lord bless thee and keep thee', 'love the lord your god with all your', 'love the lord thy god with all',
  'be strong and courageous do not', 'be strong and of a good courage', 'as for me and my house', 'as for me and my household',
  'the lord is my shepherd i', 'he makes me lie down in green', 'he maketh me to lie down', 'though i walk through the valley of the shadow',
  'the heavens declare the glory of god', 'the lord is my light and my salvation', 'be still and know that i am', 'god is our refuge and strength',
  'create in me a clean heart', 'create in me a pure heart', 'your word is a lamp', 'thy word is a lamp', 'i lift up my eyes to the', 'i will lift up mine eyes',
  'fearfully and wonderfully made', 'let everything that has breath praise', 'let every thing that hath breath', 'this is the day that the lord has made',
  'this is the day which the lord hath made', 'trust in the lord with all your heart', 'trust in the lord with all thine heart',
  'for unto us a child is born', 'for to us a child is born', 'they that wait upon the lord', 'those who hope in the lord will renew',
  'he was pierced for our transgressions', 'he was wounded for our transgressions', 'all we like sheep have gone', 'we all like sheep have gone',
  'for i know the plans i have for you', 'his mercies never come to an end', 'to act justly and to love mercy', 'do justly and to love mercy',
  'blessed are the poor in spirit', 'our father which art in heaven', 'our father who art in heaven', 'our father in heaven hallowed',
  'seek first the kingdom of god', 'seek ye first the kingdom', 'seek first his kingdom and', 'ask and it will be given', 'ask and it shall be given',
  'come to me all you who are weary', 'come unto me all ye that labour', 'go and make disciples of all', 'go therefore and make disciples',
  'go ye therefore and teach all nations', 'in the beginning was the word', 'the word became flesh', 'the word was made flesh',
  'for god so loved the world', 'i am the bread of life', 'i am the light of the world', 'i am the resurrection and the life',
  'i am the way the truth', 'i am the way and the truth', 'i am the good shepherd', 'i am the vine you', 'jesus wept', 'greater love has no one', 'greater love hath no man',
  'for i am not ashamed of the gospel', 'for all have sinned and', 'the wages of sin is death', 'while we were still sinners christ', 'while we were yet sinners christ',
  'there is therefore now no condemnation', 'there is now no condemnation', 'all things work together for good', 'in all things god works for the good',
  'neither death nor life', 'if god is for us who', 'if god be for us who', 'do not conform to the pattern', 'be not conformed to this world', 'do not be conformed to this world',
  'love is patient love is kind', 'charity suffereth long', 'faith hope and love but the greatest', 'if anyone is in christ', 'if any man be in christ',
  'i have been crucified with christ', 'i am crucified with christ', 'the fruit of the spirit is love', 'by grace you have been saved', 'by grace are ye saved',
  'by grace you are saved', 'put on the full armor of god', 'put on the whole armor of god', 'put on the whole armour of god', 'i can do all things through',
  'i can do all this through him', 'do not be anxious about anything', 'be careful for nothing but in every thing', 'rejoice in the lord always',
  'all scripture is god breathed', 'all scripture is given by inspiration', 'all scripture is breathed out', 'the word of god is living and active', 'the word of god is alive and active',
  'the word of god is quick and powerful', 'faith is the substance of things hoped', 'faith is confidence in what we hope', 'faith is the assurance of things hoped',
  'cast all your anxiety on him', 'casting all your care upon him', 'if we confess our sins he', 'god is love whoever', 'we love because he first', 'we love him because he first',
  'behold i stand at the door', 'here i am i stand at the door', 'he will wipe every tear', 'god shall wipe away all tears',
].map((phrase) => ` ${phrase} `)

/** Whole verses too short to tell from ordinary words, unless a reference is there too. */
const SHORT = ['god is love', 'rejoice always', 'pray without ceasing', 'pray continually', 'do not fear', 'fear not', 'remember lots wife'].map((phrase) => ` ${phrase} `)

/** Two verse numbers in a row, each starting some words: "16 For God so loved… 17 For God did not…". */
function hasVerseNumbers(text: string): boolean {
  const numbers = [...text.matchAll(/(?:^|[\s\n([])(\d{1,3})[\])]?[ \t]*(?=["“'‘]?\p{Lu}\p{L}*[^\n\d]{8,})/gu)].map((m) => Number(m[1]))
  return numbers.some((n, i) => n === (numbers[i - 1] ?? Number.NaN) + 1) && wordsOf(text).length >= 12
}

/** References in `text`, without times of day ("Meet James 7:00 pm"). */
const referencesIn = (text: string): Reference[] => findReferences(text).filter((r) => !/^\s*[ap]\.?m\b/i.test(text.slice(r.end)))

/** People type "psalm 100" in a chat, and the finder wants a capital. */
const titled = (text: string): string => text.replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (letter) => letter.toUpperCase())

const ASKS = new RegExp([
  String.raw`\b(?:bible|scripture|gospel)\s+(?:verses?|passages?|text|reading|quotes?)\b`,
  String.raw`\b(?:verses?\s+(?:about|on|for|that)|scriptures?\s+(?:about|on|from|for|that))\b`,
  String.raw`\bverses?\s+from\s+(?:the\s+)?(?:bible|scripture|gospels?|(?:old|new)\s+testament)\b`,
  // Passages people ask for by name.
  String.raw`\b(?:beatitudes|lord['’]?s\s+prayer|ten\s+commandments|great\s+commission|magnificat|nunc\s+dimittis|armou?r\s+of\s+god|fruits?\s+of\s+the\s+spirit)\b`,
].join('|'), 'i')
/** "Sermon on John 4": what a talk is about, not a passage to put up. */
const TOPIC = /\b(?:sermon|message|series|preaching|teaching|lesson|study)\s+(?:is\s+)?(?:on|from|about|through|called|titled)\s+$/i

/** Asked for scripture, so prose that comes back is most likely scripture, even with no reference on it. */
function asksForScripture(request: string): boolean {
  if (ASKS.test(request)) return true
  const text = titled(request)
  if (referencesIn(text).some((r) => !TOPIC.test(text.slice(0, r.start)))) return true
  return [...text.matchAll(/\bVerses?\s+From\s+((?:[123]\s)?\p{L}+)/gu)].some((m) => findReferences(`${m[1]} 1:1`).length > 0)
}

export interface GuardContext {
  /** Titles and names shown with the text: a reference there makes the text its verse. */
  label?: string
  /** What the operator asked for lately. */
  request?: string
  /** Sent as lyrics, with `label` as the song's title. */
  song?: boolean
}

/** True when `text` is, or may well be, Bible text. Naming or citing a passage is fine; the words of it are not. */
export function looksLikeScripture(text: string, { label = '', request = '', song = false }: GuardContext = {}): boolean {
  const flat = ` ${wordsOf(text).join(' ')} `
  if (KNOWN.some((phrase) => flat.includes(phrase))) return true
  const asked = ` ${wordsOf(request).join(' ')} `
  // The operator said these very words, or named this very song.
  const theirs = asked.includes(flat) || (song && label !== '' && !findReferences(label).length && asked.includes(` ${wordsOf(label).join(' ')} `))
  // Hymns are printed with numbered verses too.
  if (!(song && theirs) && hasVerseNumbers(text)) return true
  const whole = `${label}\n${text}`
  const references = referencesIn(whole)
  const own = references.length ? references.reduceRight((rest, r) => rest.slice(0, r.start) + ' ' + rest.slice(r.end), whole) : whole
  const prose = wordsOf(own).filter((word) => !CITING.has(word) && !/^\d+$/.test(word)).length
  if (prose >= 6 && !theirs && asksForScripture(request)) return true
  if (!references.length) return false
  if (SHORT.some((phrase) => ` ${wordsOf(own).join(' ')} `.includes(phrase))) return true
  // A chapter alone ("Psalm 23") is often just a heading, so it takes more words beside it.
  if (prose >= (references.some((r) => r.text.includes(':')) ? 6 : 12)) return true
  // Quote marks anywhere, or the reference in brackets or after a dash, the way a quote is credited.
  const attributed = /["“”«»]/u.test(own) || /[([–—-]$/u.test(whole.slice(0, references[0]?.start).trimEnd())
  return prose >= 3 && attributed
}

/** Same words in the same order: a passage whose lines were only broken differently, not rewritten. */
export const sameWords = (a: string, b: string): boolean => wordsOf(a).join(' ') === wordsOf(b).join(' ')

const textOf = (slide: Slide): string => slide.content.lines.join('\n')

/** The slides of an item that hold scripture: marked by an import, or told from their text and headings. */
export function scriptureSlides(item: Item): Slide[] {
  if (item.kind !== 'song' && item.kind !== 'text') return []
  return item.sections.flatMap((section) =>
    section.slides.filter((slide) =>
      slide.reference !== undefined || looksLikeScripture(textOf(slide), { label: item.kind === 'text' ? `${item.title}\n${section.name}` : '' })))
}

/** May the assistant put `lines` on this slide? */
export function mayRewrite(item: Item, slideId: string, lines: string[], request: string): boolean {
  if (item.kind !== 'song' && item.kind !== 'text') return true
  const text = lines.join('\n')
  const section = item.sections.find((s) => s.slides.some((slide) => slide.id === slideId))
  const slide = section?.slides.find((s) => s.id === slideId)
  if (slide && sameWords(textOf(slide), text)) return true
  if (scriptureSlides(item).some((s) => s.id === slideId)) return false
  const song = item.kind === 'song'
  const label = song ? '' : `${item.title}\n${section?.name ?? ''}`
  if (looksLikeScripture(text, { label, request: song ? '' : request })) return false
  // A verse put in a few words at a time, over slides that each look harmless.
  const held = new Set(scriptureSlides(item).map((s) => s.id))
  const others = item.sections.flatMap((s) => s.slides).filter((s) => !held.has(s.id))
  const whole = (changed: string | null) => others.map((s) => (s.id === slideId && changed !== null ? changed : textOf(s))).join('\n')
  return looksLikeScripture(whole(null), { label }) || !looksLikeScripture(whole(text), { label })
}
