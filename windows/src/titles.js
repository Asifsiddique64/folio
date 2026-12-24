// The name of a paper: the title at its beginning, or the same title as it is stored in the PDF.
// Reader does not use this module. What it shows as the title is a block of paper.js.
import { getLines, getRows } from './paper.js'

const flat = (s) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()
const words = (s) => s.match(/[\p{L}\p{N}]+/gu) || []
const near = (a, b, share) => Math.abs(a - b) <= share * Math.max(a, b)
// Journals, publishers and archives print such words as large as the title.
const label = (() => {
  const names =
    'open|access|original|research|review|articles?|papers?|reports?|short|brief|full|length|regular|' +
    'rapid|communications?|letters?|notes?|technical|case|stud(?:y|ies)|editorial|perspectives?|' +
    'commentary|correspondence|contributions?|feature[ds]?|invited|special|issue|section|mini|' +
    'systematic|edge|author|accepted|manuscript|preprint|public|data|descriptor|resources?|methods?|' +
    'protocol|retraction|corrigendum|erratum|correction|contents|opinion|hypothesis|theory|registered|' +
    'discover(?:y|ies)|news|views?|journal|pre-?proofs?|graphical|abstract|highlights|summary|title|' +
    'page|supplementa(?:ry|l)|supporting|materials?|information'
  return RegExp('^(?:' + names + ')(?:[\\s:.,&/-]+(?:' + names + '|an?|and|of|in|the|for))*[\\s:.]*$', 'i')
})()
const isLabel = (s) =>
  label.test(s) ||
  label.test(s.split('|')[0]) ||
  /\b(?:public access|funders group)$|\bauthor manuscript;|^(?:https?:|www\.)\S+$|^arxiv:/i.test(s)
const isTitle = (s) =>
  flat(s).length > 7 && (s.match(/\p{L}{2,}/gu)?.length > 1 || /\p{Lo}{4}/u.test(s)) && !isLabel(s)
const cover = /^since january 2020 elsevier has created|^(?:graphical abstract|highlights)$/i
const dates = /^(?:preprint|draft|submitted|revised|received|accepted|version)\b/i
const authors = /@|^(?:by|department|school|faculty|institute|university)\b/i

function tidy(s) {
  return s
    .replace(/<\/?[a-z]+>/gi, '')
    .replace(/&#(x?)([\da-f]+);/gi, (m, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10) || 32))
    .replace(/&amp;/gi, '&')
    .replace(/[\u200b\u00ad]/g, '')
    .replace(/\u2010/g, '-')
    .replace(/ ?---? ?/g, '—')
    .replace(/\s+/g, ' ')
    .replace(/ ?\[version \d.*$| (?:https?:|www\.)\S+$/i, '')
    .replace(/[\s*†‡§¶∗☆★✩⋆:;,-]+$/, '')
    .replace(/(?<!\.\p{L})\.+$/u, '')
    .trim()
}
// Signs of a wrong character set, of HTML and of LaTeX.
const damaged = (s) => /[\x00-\x1f\x7f-\x9f\ufffd\\${}]|&\w+;|[ÃÂâ][\xa0-\xbf€]/.test(s)
const capitals = (s) => !/\p{Ll}{2}/u.test(s)

function most(pairs) {
  const sums = new Map()
  for (const [key, n] of pairs) sums.set(key, (sums.get(key) || 0) + n)
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0]
}
async function readPage(doc, n) {
  const page = await doc.getPage(n)
  const view = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  // Small print beside the title is not a part of it.
  const beside = (line, p) =>
    !near(line.h, p.h, 0.25) && p.x - line.x - line.w > 0.35 * Math.min(line.h, p.h)
  const lines = getLines(getRows(items, view), beside)
  for (const l of lines) {
    const main = (key) => most(l.parts.map(({ piece }) => [piece[key], piece.text.length]))
    l.h = main('h')
    l.font = main('font')
  }
  for (const [i, l] of lines.entries()) {
    const next = lines.slice(i + 1).find((o) => o.y > l.y + l.h * 0.4)
    l.space = next ? next.y - l.y : Infinity
  }
  return { lines, height: view.height, text: lines.map((l) => l.text).join(' ') }
}

// Lines of one size that follow each other, such as a title over several lines.
function groupsOf({ lines, height }, body, widest) {
  const groups = []
  for (const l of lines) {
    if (l.y > height * 0.65) break
    const g = groups.findLast((g) => goesOn(g, l, body, widest))
    if (g) g.lines.push(l)
    else if (!isLabel(l.text)) groups.push({ h: l.h, y: l.y, lines: [l] })
  }
  return groups.filter((g) => g.lines.length < 10)
}
function goesOn({ h, lines }, l, body, widest) {
  const last = lines.at(-1)
  const down = l.y - last.y
  if (!near(l.h, h, 0.06) || down > h * 2.6) return false
  if (down < h * 0.3) return l.x > last.x && l.x - last.x - last.w < h * 3
  const shared = Math.min(l.x + l.w, last.x + last.w) - Math.max(l.x, last.x)
  if (shared < 0.5 * Math.min(l.w, last.w)) return false
  // A title in capitals ends where they end.
  const large = h > body * 1.14
  if (!large && words(last.text).length > 2 && capitals(last.text) && !capitals(l.text)) return false
  const same = lines.some((o) => o.font === l.font)
  if (down < h * 2.05) return same || (large && down < h * 1.5)
  // With double spacing, a title goes on if its next word did not fit. The name of an author has
  // more details close below.
  const [word] = l.text.split(' ')
  return same && last.w + (l.w * word.length) / l.text.length > widest * 0.97 && l.space > h * 2.05
}
function textOf(lines, all) {
  let text = ''
  for (const { text: next } of lines) {
    // A hyphen at the end of a line stays unless the paper also has the word without it.
    const [, start] = /(\p{L}+)[-\u2010]$/u.exec(text) || []
    const [end] = /^\p{L}+/u.exec(next) || []
    const whole = start && end && new RegExp('(?<!\\p{L})' + start + end + '(?!\\p{L})', 'iu').test(all)
    if (whole) text = text.slice(0, -1)
    else if (text && !start && !text.endsWith('/')) text += ' '
    text += next
  }
  // The number of a footnote.
  const { parts, h, y } = lines.at(-1)
  const { piece } = parts.at(-1)
  if (/^\d$/.test(piece.text) && piece.h < h * 0.8 && piece.y < y - h * 0.15) text = text.slice(0, -1)
  return tidy(text)
}
// The name of a journal stands above its address, or before the year and volume.
function isJournal({ h, lines, text }, page) {
  if (lines.length > 2) return false
  const { x, y, w } = lines.at(-1)
  return page.lines.some((l) => {
    if (lines.includes(l)) return false
    const below = l.y > y && l.y - y < h * 3.2 && l.x < x + w && l.x + l.w > x
    if (below && /homepage|\bISSN\b|elsevier\.com\/locate/i.test(l.text)) return true
    const rest = l.text.slice(text.length)
    return (
      flat(l.text).startsWith(flat(text)) &&
      /^[\s,.]*(?:vol\.?\s*)?(?:\d+\s*)?[(,]?\s*(?:19|20)\d\d\b/i.test(rest)
    )
  })
}

// Returns '' for a document without a clear title.
export async function findTitle(doc) {
  const pages = []
  for (let n = 1; n <= Math.min(3, doc.numPages); n++) pages.push(await readPage(doc, n))
  const lines = pages.flatMap((p) => p.lines)
  if (!lines.length) return ''
  const pieces = lines.flatMap((l) => l.parts.map((p) => p.piece))
  const body = most(pieces.map((p) => [Math.round(p.h * 2) / 2, p.text.length]))
  const font = most(pieces.map((p) => [p.font, p.text.length]))
  const widest = Math.max(...lines.map((l) => l.w))
  const all = pages.map((p) => p.text).join(' ')
  for (const p of pages) {
    p.groups = groupsOf(p, body, widest).map((g) => ({ ...g, text: textOf(g.lines, all) }))
    p.groups = p.groups.filter((g) => isTitle(g.text) && !isJournal(g, p))
  }
  const page = pages.find((p) => !p.lines.slice(0, 3).some((l) => cover.test(l.text)))
  const printed = page ? largest(page, body) || atTop(page, font) : ''
  const { info, metadata } = await doc.getMetadata().catch(() => ({}))
  const stored = tidy(info?.Title || metadata?.get('dc:title') || '')
  if (!isTitle(stored)) return printed
  // A few words can also be the name of the author or of the institute.
  if (words(stored).length < 4 && !flat(printed).includes(flat(stored))) return printed
  for (const p of pages) {
    const title = confirm(stored, p)
    if (title) return title
  }
  return printed
}
function largest({ groups, height }, body) {
  const large = groups.filter((g) => g.h > body * 1.14).sort((a, b) => b.h - a.h || a.y - b.y)
  // A few words above the title can be the name of the journal, and below it of an author.
  const short = (g) => words(g.text).length < 5
  const other = (g) => (o) =>
    !short(o) && (o.y < g.y ? o.h > g.h * 0.8 : g.y < height * 0.1 && o.h > g.h * 0.7)
  return large.find((g) => !short(g) || !large.some(other(g)))?.text || ''
}
// Some manuscripts have a title in the size of the text. It comes first, in bold or in capitals.
function atTop({ groups, lines, height }, font) {
  const proof = lines.find((l) => /^journal pre-?proofs?$/i.test(l.text))
  const start = proof ? proof.y : height * 0.08
  const title = groups.find(({ y, text, lines: [l] }) => {
    if (y <= start || words(text).length < 4 || dates.test(text) || authors.test(text)) return false
    return proof || l.font !== font || capitals(text)
  })
  if (!title || title.y > height * 0.4) return ''
  const before = lines.filter((l) => l.y > start && l.y < title.y)
  return before.every((l) => words(l.text).length < 8) ? title.text : ''
}
// The stored title is right if the page shows it. It can have errors of its own.
function confirm(stored, { groups, text }) {
  const known = flat(stored)
  const all = words(stored).map(flat)
  const share = (s) => all.filter((w) => s.includes(w)).join('').length / all.join('').length
  const [group] = groups.filter((g) => share(flat(g.text)) > 0.85).sort((a, b) => b.h - a.h)
  if (group) {
    const found = flat(group.text)
    if (damaged(stored) || (found === known && capitals(stored))) return group.text
    if (found !== known && found.includes(known))
      return found.length < known.length * 2.5 ? group.text : stored
    return known.includes(found) && !flat(text).includes(known) ? group.text : stored
  }
  if (damaged(stored)) return ''
  if (all.length > 3 && flat(text).includes(known)) return stored
  // The page interrupts the title.
  const part = groups.find((g) => flat(g.text).length > 14 && known.includes(flat(g.text)))
  if (!part) return ''
  const shown = new Set(words(text).map(flat))
  return all.every((w) => shown.has(w)) ? stored : part.text
}

// A file name for this title that Windows and both cloud services accept.
export function fileName(title, limit = 150) {
  let name = title
    .replace(/\.pdf$/i, '')
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\ufeff]/g, ' ')
    .replace(/"/g, "'")
    .replace(/ ?[:|] |\? (?=\S)| [\\/] /g, ' - ')
    .replace(/[:|\\/]/g, '-')
    .replace(/[?*<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (name.length > limit)
    name = name.slice(0, limit - 1).replace(/ [^ ]*$/, '').replace(/[ .,;–—-]+$/, '') + '…'
  return (name.replace(/[. ]+$/, '') || 'Paper') + '.pdf'
}
