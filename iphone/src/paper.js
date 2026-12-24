import {
  addLine,
  caption,
  findGutters,
  liftDropCaps,
  markLines,
  repair,
} from './paragraphs.js'

// Coordinates are in the rotated, scale-1 PDF.js viewport. Keep source lines
// attached to each paragraph so Reader annotations also work on the PDF.
//
// Saved highlights and positions refer to paragraphs as Folio 1.0 to 1.2 numbered
// them. The rules in getLines, order and parsePages produce those numbers, so they
// must not change. Improve what is shown in paragraphs.js. places.js links the two.
const letters = (s) => (s.match(/\p{L}/gu) || []).length
const clean = (s) =>
  s
    .replace(/(?<=\p{Ll}{3}|[.?!])[¹²³⁰⁴-⁹]+(?=\s|$|[.,])/gu, '')
    .normalize('NFKC')
    .replace(/[\u200b\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const edgeKey = (s) => s.replace(/\d+/g, '#').toLowerCase()
const prefix = /^(?:(?:\d+(?:\.\d+)*|[IVX]+)[.)]?\s+|[A-Z]\.\s+)/
const bare = (s) => s.replace(prefix, '').replace(/[.:]$/, '').trim()
const references =
  /^(?:references(?: and notes)?|bibliography|literature cited|works cited|reference list)$/i
const heading =
  /^(?:abstract|summary|introduction|background|motivation|keywords?|index terms|related work|literature review|preliminaries|materials(?: and methods)?|methods?|methodology|experiments?|evaluation|results?(?: and discussion)?|analysis|discussion|conclusions?(?: and future work)?|limitations|future work|acknowledg(?:e)?ments?|appendi(?:x|ces)(?: [A-Z])?|supplementary (?:materials?|information)|data availability|author contributions|funding|conflicts? of interest|declarations)$/i

// The pieces of text on each baseline, from top to bottom and left to right.
export function getRows(items, view) {
  const pieces = []
  for (const t of items) {
    if (!t.str?.trim()) continue
    const [a, b, , , x, y] = t.transform
    const [left, base] = view.convertToViewportPoint(x, y)
    const [right, end] = view.convertToViewportPoint(x + a, y + b)
    if (right <= left || Math.abs(end - base) > (right - left) * 0.25) continue
    const text = clean(t.str)
    const h = t.height || Math.hypot(a, b)
    if (text) pieces.push({ text, x: left, y: base, w: t.width, h, font: t.fontName })
  }
  const rows = []
  for (const p of pieces.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0].y - p.y) < Math.max(1.2, 0.28 * Math.max(row[0].h, p.h))) row.push(p)
    else rows.push([p])
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x)
  return rows
}

export function getLines(rows, isNew) {
  const lines = []
  for (const row of rows) {
    let line
    for (const p of row) {
      const gap = line ? p.x - line.x - line.w : Infinity
      // A narrow join tolerance keeps a pair of columns on the same baseline apart.
      const fresh = line && isNew?.(line, p)
      if (!line || gap > Math.max(line.h, p.h) * 1.3 || fresh) {
        line = { ...p, cells: 0, fresh, parts: [{ piece: p, at: 0 }] }
        lines.push(line)
      } else {
        if (gap > line.h * 0.72) line.cells++
        const space =
          gap > line.h * 0.115 && !p.glued && !/^[,.:;!?)\]]/.test(p.text) && !/[(\[]$/.test(line.text)
        line.text += (space ? ' ' : '') + p.text
        line.w = Math.max(line.w, p.x + p.w - line.x)
        line.h = Math.max(line.h, p.h)
        line.parts.push({ piece: p, at: line.text.length - p.text.length })
      }
    }
  }
  return lines
}

// The improved reading knows where the second column of the paper starts.
function order(page, height, second) {
  const { width, lines } = page
  const middle = width * 0.5
  const long = lines.filter((l) => l.text.length > 27)
  const chunks = long.filter((l) => l.h >= height * 0.85)
  const left = chunks.filter((l) => l.x + l.w <= middle + 0.01 * width)
  const right = chunks.filter((l) => l.x >= middle - 0.01 * width)
  const wide = chunks.filter((l) => l.x < middle - 0.05 * width && l.x + l.w > middle + 0.05 * width)
  const clear = left.length > 2 && right.length > 2 && left.length + right.length >= wide.length
  const inSecond = long.filter((l) => l.x > second - 2 && l.x < second + height * 3)
  if (!clear && inSecond.length < 2) return lines
  // Full-width text (title, abstract, headings) separates bands of column text.
  const ordered = []
  let band = []
  function flush() {
    if (clear || band.some((l) => inSecond.includes(l))) {
      for (const l of band) l.col = l.x + l.w / 2 < middle ? 1 : 2
      band = [...band.filter((l) => l.col === 1), ...band.filter((l) => l.col === 2)]
    }
    ordered.push(...band)
    band = []
  }
  for (const line of lines) {
    if (
      line.x < middle - 0.024 * width &&
      line.x + line.w > middle + 0.024 * width &&
      (second || line.h >= height * 0.92)
    ) {
      flush()
      ordered.push(line)
    } else band.push(line)
  }
  flush()
  return ordered
}

// The pieces of text are numbered so that places.js can find them in both readings.
export async function extract(doc, report = () => {}) {
  const scans = []
  let count = 0
  for (let index = 1; index <= doc.numPages; index++) {
    report(index, doc.numPages)
    const page = await doc.getPage(index)
    const view = page.getViewport({ scale: 1 })
    const rows = getRows((await page.getTextContent()).items, view)
    for (const p of rows.flat()) p.n = count++
    scans.push({ rows, width: view.width, height: view.height })
    page.cleanup()
  }
  const { blocks: source, pages } = read(scans)
  const shown = liftDropCaps(scans)
  const draft = read(shown, findGutters(shown))
  return { blocks: repair(draft.blocks, draft.body), source, pages }
}

function read(scans, { size, second, splits } = {}) {
  const sizes = new Map(),
    edges = new Map()
  const pages = scans.map(({ rows, width, height }, i) => {
    const lines = getLines(rows, splits?.[i])
    const seen = new Set()
    for (const l of lines) {
      l.page = i + 1
      l.edge = l.y < height * 0.095 || l.y > height * 0.915
      if (l.edge) seen.add(edgeKey(l.text))
      const size = Math.round(l.h * 2) / 2
      sizes.set(size, (sizes.get(size) || 0) + letters(l.text))
    }
    for (const key of seen) edges.set(key, (edges.get(key) || 0) + 1)
    return { lines, width, height }
  })
  const body = size || [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 11
  for (const p of pages) {
    for (const l of p.lines) {
      l.running =
        l.edge &&
        (edges.get(edgeKey(l.text)) >= 2 || /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(l.text))
      l.hidden =
        l.running ||
        /^(?:arxiv:|https?:\/\/|doi[: ]|©|copyright |received:|accepted:|published:|correspondence:|preprint\.|journal of |proceedings of )/i.test(
          l.text,
        )
    }
    p.lines = order(p, body, second)
  }
  if (size) markLines(pages, (s) => heading.test(bare(s)) || references.test(bare(s)))
  return { ...parsePages(pages, body), body }
}

export function parsePages(pages, body) {
  const first = pages[0].lines
  const candidates = first.filter(
    (l) =>
      !l.hidden &&
      l.y < pages[0].height * 0.53 &&
      letters(l.text) > 3 &&
      !heading.test(bare(l.text)) &&
      !caption.test(l.text),
  )
  const title = candidates.sort((a, b) => b.h - a.h || a.y - b.y)[0]
  if (title && title.h >= body * 0.97) {
    title.title = true
    let prev = title
    for (const l of first.slice(first.indexOf(title) + 1)) {
      if (
        l.y - prev.y > title.h * 1.65 ||
        l.h < title.h * 0.94 ||
        l.hidden ||
        heading.test(bare(l.text)) ||
        (title.h <= body * 1.04 && !/[-–:]$/.test(prev.text))
      )
        break
      l.title = true
      prev = l
    }
  }
  const bodyStart = first.findIndex(
    (l) => !l.hidden && /^(?:abstract|introduction|summary|background)\b/i.test(bare(l.text)),
  )
  const blocks = []
  let refs = false,
    muted = false
  function add(kind, line, append = false) {
    let b = blocks.at(-1)
    if (!append || !b || b.kind !== kind || b.page !== line.page) {
      b = { id: blocks.length, page: line.page, kind, lines: [], text: '', silent: refs || muted }
      blocks.push(b)
    }
    addLine(b, line)
  }
  for (const page of pages) {
    let tableEnd = 0
    for (let i = 0; i < page.lines.length; i++) {
      const l = page.lines[i],
        t = l.text,
        s = l.plain ? '' : bare(t)
      const prev = blocks.at(-1),
        last = prev?.lines.at(-1)
      const gap = last ? l.y - last.y : Infinity
      const adjacent =
        last &&
        l.page === last.page &&
        l.col === last.col &&
        gap > body * 0.45 &&
        gap < Math.max(last.h, l.h) * 1.57
      if (l.title) {
        add('title', l, true)
        continue
      }
      l.front = page === pages[0] && (i < bodyStart || (title?.title && l.y < title.y))
      if (
        l.hidden ||
        l.front ||
        /[\w.+-]+@[\w.-]+\.\w+|^(?:keywords?|index terms)\s*[:—-]/i.test(t) ||
        (l.h < body * 0.79 && /^[0-9*†‡, –-]+$/.test(t))
      ) {
        add('omit', l)
        continue
      }
      const runIn = t.match(/^(abstract|summary)\s*[:.—–-]\s*(.+)/i)
      if (runIn) {
        const w = (l.w * (t.length - runIn[2].length)) / t.length
        add('heading', { ...l, text: runIn[1], w })
        add('body', { ...l, x: l.x + w, w: l.w - w, text: runIn[2], cut: t.length - runIn[2].length })
        continue
      }
      const cap = caption.exec(t)
      const sameRow = [page.lines[i - 1], page.lines[i + 1]].some(
        (n) => n && n.col === l.col && Math.abs(n.y - l.y) < body * 0.28,
      )
      if (!l.plain && /^acknowledg(?:e)?ments?\s/i.test(t)) muted = true
      // A table does not go on after the last word of a paragraph.
      if (l.plain && /[.:]$/.test(t)) tableEnd = 0
      if (
        !cap &&
        ((sameRow && !t.endsWith('-') && t.length < 46 && !heading.test(s) && !references.test(s)) ||
          (!l.plain && /^(?:equal contribution|acknowledg(?:e)?ments?[ .:]|work performed while)/i.test(t)) ||
          (t.length < 45 && /(?:[=√∈∑∏±]|^[·,]|\b\w+_\w+)/.test(t) && !/[.!?]$/.test(t)) ||
          (/^(?:method|model|accuracy)$/i.test(t) && l.h < body * 0.99))
      ) {
        add('omit', l)
        continue
      }
      const looksHeading =
        letters(s) > 1 &&
        t.length < 100 &&
        (heading.test(s) ||
          references.test(s) ||
          ((l.h > body * 1.069 || (prefix.test(t) && l.h >= body * 0.97 && /^[A-Z]/.test(s))) &&
            !/[.,;?!]$/.test(t) &&
            !/[@=]/.test(t) &&
            t.split(/\s+/).length < 14))
      if (cap) {
        const fig = /^fig/i.test(t)
        add(fig ? 'figure' : 'table', l)
        if (!fig) tableEnd = l.y + body * 15
        continue
      }
      if (looksHeading && (!refs || references.test(s))) {
        refs ||= references.test(s)
        muted =
          /^(?:acknowledg|author contributions|funding|data availability|conflicts? of interest|declarations|keywords|index terms)/i.test(
            s,
          )
        tableEnd = 0
        add('heading', l)
        continue
      }
      if (refs) {
        add('reference', l, adjacent && !/^\[?\d+[.\]]/.test(t))
        continue
      }
      if (
        adjacent &&
        ['figure', 'table'].includes(prev.kind) &&
        Math.abs(l.h - last.h) < 0.54 &&
        l.x <= last.x + body * 0.6 &&
        (!/[.!?]$/.test(last.text) || (last.h < body * 0.96 && gap < body * 1.25))
      ) {
        add(prev.kind, l, true)
        continue
      }
      const noisy =
        letters(t) < 2 ||
        l.h < body * 0.81 ||
        l.cells >= 3 ||
        (/[\d∑∏=±∈≤≥]/.test(t) && letters(t) < t.length * 0.44) ||
        (l.y < tableEnd && (t.length < 28 || l.cells >= 1)) ||
        (l.h < body * 0.94 && (t.length < 27 || l.y > page.height * 0.8)) ||
        (/^\d+\s*[A-Z]/.test(t) && l.h < body * 0.98)
      if (noisy) {
        add('omit', l)
        continue
      }
      if (t.length > 42 && l.h > body * 0.97) tableEnd = 0
      const paragraphBreak =
        adjacent &&
        /[.!?:][”"']?$/.test(last.text) &&
        (l.x - last.x > body * 0.56 || last.w < l.w * 0.84)
      add('body', l, adjacent && !paragraphBreak)
    }
  }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i],
      after = blocks[i + 1]
    if (
      b.kind === 'body' &&
      b.lines.length === 1 &&
      b.text.length < 45 &&
      !/[.?!]$/.test(b.text) &&
      ((b.text.length < 4 && !b.text.endsWith('-')) ||
        after?.kind === 'figure' ||
        (after?.kind === 'body' && blocks[i + 2]?.kind === 'figure') ||
        (blocks[i - 1]?.kind === 'omit' && after?.kind === 'omit'))
    )
      b.kind = 'omit'
  }
  return { blocks, pages: pages.map(({ width, height }) => ({ width, height })) }
}

export function spoken(s) {
  return s
    .replace(/\[\s*\d+(?:\s*[,;–—−-]\s*\d+)*\s*\]/g, '')
    .replace(/\(\s*\d{1,3}\s*\)/g, '')
    .replace(/\(\s*\d+(?:\s*[,;–—-]\s*\d+)+\s*\)/g, '')
    .replace(/\((?:see\s+)?(?:fig(?:ure)?s?\.?|tables?|eqs?\.?)\s*[\dA-Za-z., –-]+\)/gi, '')
    .replace(/\([^()]{0,110}?\b(?:19|20)\d{2}[a-z]?(?:[;,][^()]{0,80})?\)/g, (m) =>
      /\bet al\b|[A-Z][a-z]+,|&/.test(m) ? '' : m,
    )
    .replace(/(?:https?:\/\/|www\.)\S+?\/\s+[\w/-]+|https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function sentences(s, continued) {
  const segments =
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter('en', { granularity: 'sentence' }).segment(s), (a) => a.segment)
      : s.match(/[^.!?]*[.!?]+\s*|.+$/g) || []
  const chunks = []
  for (let part of segments) {
    if (/\b(?:Fig|Eq|Dr|al|e\.g|i\.e|Table)\.\s*$/i.test(chunks.at(-1) || '')) part = chunks.pop() + part
    while (part.length > 190) {
      let cut = part.slice(0, 184).lastIndexOf(' ') + 1
      if (cut < 50) cut = 180
      continued?.add(chunks.length)
      chunks.push(part.slice(0, cut))
      part = part.slice(cut)
    }
    if (part) chunks.push(part)
  }
  return chunks
}

export function playlist(blocks, figures = false) {
  const tracks = []
  let section = 'Title',
    elapsed = 0
  for (const b of blocks) {
    if (b.silent || !['title', 'body', 'heading', 'figure'].includes(b.kind)) continue
    if (b.kind === 'heading') section = bare(b.text)
    const figure = b.kind === 'figure'
    if (figure && !figures) continue
    let str = b.text,
      start = 0
    if (figure) {
      const match = caption.exec(str)
      start = match?.[0].length || 0
      while (start < str.length && /\s/.test(str[start])) start++
      str = sentences(str.slice(start))[0] || ''
    }
    const continued = new Set()
    const pieces = sentences(str, continued)
    for (const [i, segment] of pieces.entries()) {
      const text = spoken(b.kind === 'heading' ? bare(segment) : segment)
      const end = start + segment.length
      if (letters(text) > 0) {
        const duration = Math.max(1.15, text.split(/\s+/).length / 2.65 + 0.26)
        tracks.push({
          id: b.id,
          continued: continued.has(i),
          pause:
            b.kind === 'title' || b.kind === 'heading'
              ? 'section'
              : continued.has(i)
                ? 'continuation'
                : i === pieces.length - 1
                  ? 'paragraph'
                  : 'sentence',
          page: b.page,
          start,
          end,
          section,
          text: figure ? 'Figure. ' + text : text,
          time: elapsed,
          duration,
        })
        elapsed += duration
      }
      start = end
    }
  }
  return tracks
}
