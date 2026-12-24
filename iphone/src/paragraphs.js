// parsePages judges each line by its characters, so it can take a stretched line for
// a table row, or a line with numbers for an equation. Whatever a line looks like, it
// belongs to a paragraph when it sits flush inside one. Decide that by position.
export const caption =
  /^(fig(?:ure)?\.?|table|algorithm|scheme|chart)\s*[A-Z]?(?:\d+(?:\.\d+)*|[IVX]+)(?:[.:|]|\s*[-–—]|\s+(?![(]|is\b|shows\b|presents\b|illustrates\b|compares\b|summarizes\b|gives\b|lists\b|reports\b)|$)/i
const label = /^(?:[^\p{L}\p{N}]|\(?[\p{L}\p{N}]{1,3}[.):]|\[\d+\]|[\dA-Z](?:\.\d+)*\.?)$/u
const unread = /^(?:acknowledg(?:e)?ments?\b|(?:keywords?|index terms)\s*[:—–-]|equal contribution|work performed while)/i
// "Acknowledgment packets are small" is a sentence and not a section to leave out.
const sentence = /^[Aa]cknowledge?ments? (?!and\b)\p{Ll}/u
const silenced = (s) => unread.test(s) && !sentence.test(s)
const extra = /^(?:ccs concepts|(?:additional )?key ?words|index terms)\b/i
const letters = (s) => (s.match(/\p{L}/gu) || []).length
const words = (s) => s.match(/\p{L}{2,}/gu) || []
const near = (a, b, by = 1.7) => Math.abs(a - b) < by
const ended = (s) => /[.!?:;]["”'’)\]]*$/.test(s)
const total = (map, key, n) => map.set(key, (map.get(key) || 0) + n)
const largest = (map) => [...map].sort((a, b) => b[1] - a[1])[0]?.[0]

// The middle of the largest group of similar values.
function common(values, by = 1) {
  let group = []
  for (const value of new Set(values)) {
    const others = values.filter((n) => near(n, value, by))
    if (others.length > group.length) group = others
  }
  return { value: group.sort((a, b) => a - b)[group.length >> 1], count: group.length }
}

// Captions and references can outweigh the text in total, but not in one typeface.
function textSize(scans) {
  const styles = new Map()
  for (const { rows } of scans)
    for (const p of rows.flat()) total(styles, Math.round(p.h * 2) / 2 + ' ' + p.font, letters(p.text))
  return parseFloat(largest(styles)) || 11
}

// Text set side by side can be closer together than the widest spaces in a justified
// line. A new part starts where several lines in a row start at exactly the same place,
// two lines when it is a caption, and where the paper has its second column. A table does
// not split lines further away. The words of a picture beside the text are smaller, and no
// line crosses the space between them.
export function findGutters(scans) {
  const size = textSize(scans)
  const pages = scans.map(({ rows }) => {
    const runs = new Map(),
      lanes = []
    for (const row of rows)
      for (const [i, p] of row.entries()) {
        const before = row[i - 1]
        if (before && (label.test(before.text) || p.x - before.x - before.w < p.h * 0.8)) continue
        const count = before && caption.test(p.text) ? 3 : 1
        for (const at of [-1, 0, 1]) {
          const x = Math.round(p.x * 4) + at
          const run = runs.get(x)
          if (!run || p.y - run.to > p.h * 2.6) runs.set(x, { x: x / 4, from: p.y, to: p.y, count })
          else if (p.y > run.to) {
            run.to = p.y
            if (++run.count === 4) lanes.push(run)
          }
        }
      }
    return lanes
  })
  const used = new Map()
  for (const lanes of pages) for (const x of new Set(lanes.map((l) => l.x))) total(used, x, 1)
  const often = [...used].filter(
    ([x, n]) => n > Math.max(1, scans.length * 0.2) && near(x / scans[0].width, 0.52, 0.08),
  )
  const second = largest(often) || Infinity
  const splits = pages.map((lanes, page) => (line, p) => {
    const end = line.x + line.w,
      [small, large] = line.h < p.h ? [line, p] : [p, line]
    if (p.x - end < small.h * 0.7) return false
    if (p.x > second - 1 && end < second - small.h * 0.7) return true
    if (label.test(line.text)) return false
    if (lanes.some((l) => near(p.x, l.x, 1) && p.y > l.from - 1 && p.y < l.to + 1)) return true
    if (!near(large.h, size, 0.6) || small.h > size * 0.84 || !words(small.text).length) return false
    return !scans[page].rows
      .flat()
      .some((q) => near(q.y, p.y, size * 1.7) && q.x < p.x - 1 && q.x + q.w > end + 1)
  })
  return { size, second, splits }
}

// Journals often start with a letter two or three lines tall. Return it to its word.
export function liftDropCaps(scans) {
  const size = textSize(scans)
  const known = new Set()
  for (const { rows } of scans)
    for (const p of rows.flat())
      if (p.h < size * 1.5) for (const w of p.text.toLowerCase().match(/\p{L}+/gu) || []) known.add(w)
  return scans.map((page) => {
    let { rows } = page
    for (const cap of rows.flat()) {
      if (cap.h < size * 1.6 || !/^\p{Lu}$/u.test(cap.text)) continue
      const first = rows
        .flat()
        .find(
          (p) =>
            p.y < cap.y - size * 0.6 &&
            p.y > cap.y - cap.h &&
            p.h < size * 1.5 &&
            near(p.x, cap.x + cap.w, size * 0.8),
        )
      if (!first) continue
      const rest = first.text.match(/^\p{L}*/u)[0]
      const word = rest.toLowerCase()
      // "A" can also be a word of its own.
      const glued = !known.has(word) || known.has(cap.text.toLowerCase() + word)
      const capitals = rest === rest.toUpperCase() && word.length === rest.length
      const text = capitals ? word + first.text.slice(rest.length) : first.text
      const lifted = { ...cap, y: first.y, h: first.h, font: first.font }
      rows = rows
        .map((row) => row.flatMap((p) => (p === cap ? [] : p === first ? [lifted, { ...p, text, glued }] : p)))
        .filter((row) => row.length)
    }
    return { ...page, rows }
  })
}

// Lines that only look like headings. A column of a table can be called "Method", and a
// sentence can have "results" in it or end with "references." on a line of its own.
export function markLines(pages, isHeading) {
  const cell = /^(?:methods?|experiments?|results?|evaluation|analysis|background)$/i
  const number = /^(?:[\d.]+|[IVX]+|[A-Z])[.)]?$/
  for (const { lines } of pages)
    for (const l of lines) {
      const beside = (n) =>
        n !== l &&
        n.col === l.col &&
        near(n.y, l.y) &&
        near(n.h, l.h, 0.6) &&
        n.text.length < 40 &&
        !(n.x < l.x && number.test(n.text)) &&
        Math.max(n.x, l.x) - Math.min(n.x + n.w, l.x + l.w) < l.h * 15
      const word = /^\p{Ll}/u.test(l.text) && isHeading(l.text)
      l.plain = sentence.test(l.text) || (word && (/[.:]$/.test(l.text) || lines.some(beside)))
      if (!l.plain && cell.test(l.text) && lines.some(beside)) l.hidden = true
    }
  markContents(pages)
}

// A table of contents lists the references long before they start. A supplement can have
// an introduction too, so only look at the first pages.
function markContents(pages) {
  const lines = pages.flatMap((p) => p.lines)
  const front = Math.max(3, pages.length * 0.3)
  const dotted = (l) => l && /(?:\.\s?){6}[\divx]*$/.test(l.text)
  const list = lines.findIndex((l) => l.page <= front && /^(?:table of )?contents$/i.test(l.text))
  if (list >= 0 && lines.slice(list, list + 40).filter(dotted).length > 2) {
    let end = list
    for (let i = list; i <= end + 12; i++) if (dotted(lines[i])) end = i
    for (const l of lines.slice(list, end + 1)) l.hidden = l.running = true
    // The last entries may have no dots, only a page number at the end of the line.
    const { page, col, x, w, h } = lines[end]
    let { y } = lines[end]
    const after = (l) => l.page === page && (!col || l.col === col) && l.y > y + 1 && l.y < y + h * 4
    const number = (l) => after(l) && near(l.x, x + w, h * 3) && /^\d{1,3}$/.test(l.text)
    for (let n; (n = lines.find(number)); y = n.y)
      for (const l of lines) if (after(l) && l.y < n.y + 1) l.hidden = l.running = true
  }
  const start = lines.findLastIndex(
    (l) => l.page <= front && /^(?:[\dIVX]+[.)]?\s+)?introduction$/i.test(l.text),
  )
  for (const [i, l] of lines.entries()) {
    const entry = /^(?:[\dIVX]+[.)]?\s+)?references$/i.test(l.text) && !/^\[?1[\].]/.test(lines[i + 1]?.text)
    if (dotted(l) || (i < start && entry)) l.hidden = l.running = true
  }
}

// Add a line to a paragraph. A hyphen between two lines goes when the word continues.
export function addLine(b, line, sameRow) {
  if (b.text) {
    if (!sameRow && /\p{Ll}-$/u.test(b.text) && /^\p{Ll}/u.test(line.text)) {
      b.text = b.text.slice(0, -1)
      b.lines.at(-1).end--
    } else b.text += ' '
  }
  line.start = b.text.length
  b.text += line.text
  line.end = b.text.length
  b.lines.push(line)
}

// The parts of a stretched line follow each other on one baseline. Small words further
// away belong to a picture beside the text.
function toRows(blocks, size) {
  const rows = []
  for (const block of blocks)
    for (const line of block.lines) {
      const { page, col, x, y, h, fresh } = line
      const before = (r) => r.page === page && r.col === col && near(r.y, y, size * 0.28) && x > r.right - 2
      const started = fresh ? [] : rows.slice(-8).filter(before)
      let row =
        started.findLast((r) => near(r.h, h, 0.6)) ||
        started.findLast((r) => x - r.right < size * (h < size * 0.84 ? 1 : 3))
      if (!row) rows.push((row = { page, col, x, y, h, items: [] }))
      row.items.push({ line, block, kind: block.kind, silent: block.silent })
      row.right = x + line.w
    }
  for (const row of rows) {
    const lines = row.items.map((i) => i.line)
    const heights = new Map()
    row.pieces = lines.flatMap((l) => l.parts?.map((p) => p.piece) || l)
    for (const p of row.pieces) total(heights, p.h, p.text.length)
    row.h = largest(heights)
    row.text = lines.map((l) => l.text).join(' ')
  }
  return rows
}

const flows = (kind) => kind === 'body' || kind === 'reference'
const captions = (kind) => kind === 'figure' || kind === 'table'
const prose = (r) => r?.items.find((i) => flows(i.kind))

export function repair(blocks, size) {
  const rows = toRows(blocks, size)
  const pages = new Map()
  for (const r of rows) pages.set(r.page, [...(pages.get(r.page) || []), r])

  // Superscripts, footnote marks, integrals and parts of a fraction have baselines of
  // their own.
  for (const r of rows)
    r.mark = pages.get(r.page).some((n) => {
      const smaller = r.h < size * 0.84 && n.h > r.h + 0.5
      const by = size * (/[\p{L}\p{N}]/u.test(r.text) ? 0.75 : 0.95)
      const within = r.right > n.x - 6 && r.x < n.right + 6 && near(n.y, r.y, by)
      return within && n !== r && (smaller || n.text.length > r.text.length * 4)
    })
  // The next line above or below. Of two side by side, take the one with the same margin.
  function beside(r, step) {
    let best
    for (const n of pages.get(r.page)) {
      const overlaps = Math.min(n.right, r.right) > Math.max(n.x, r.x)
      if (n.mark || !overlaps || (n.y - r.y) * step <= size * 0.45) continue
      const nearer = (best?.y - n.y) * step
      const [same, other] = [n, best].map((l) => near(l?.x, r.x))
      if (!best || (same !== other && near(nearer, 0, size * 0.28) ? same : nearer > 0)) best = n
    }
    return best
  }
  const marksOf = (r, by) => pages.get(r.page).filter((m) => m.mark && near(m.y, r.y, by))
  for (const r of rows) {
    r.above = beside(r, -1)
    r.below = beside(r, 1)
    // A superscript at the end of a line reaches the margin for it.
    r.reach = marksOf(r, size * 0.75).reduce((to, m) => (m.x > to - 3 && m.x < to + 4 ? m.right : to), r.right)
  }

  const gaps = rows.flatMap((r) => (prose(r) && prose(r.below) ? r.below.y - r.y : []))
  const pitch = common(gaps, 0.4).value || size * 1.2
  const follows = (a, b) =>
    a &&
    b &&
    near(a.h, b.h, 0.6) &&
    b.y - a.y > size * 0.45 &&
    b.y - a.y < Math.max(a.h * 1.57, b.h * 1.57, pitch * 1.31)

  // The typeface and the margins of the text on each page.
  const fonts = new Map(),
    columns = new Map()
  for (const r of rows) {
    if (!prose(r) || !near(r.h, size, 0.6)) continue
    for (const page of [r.page, 0]) {
      const key = page + ':' + r.col
      if (!fonts.has(page)) fonts.set(page, new Map())
      if (!columns.has(key)) columns.set(key, { left: [], right: [] })
      for (const p of r.pieces) total(fonts.get(page), p.font, letters(p.text))
      columns.get(key).left.push(r.x)
      columns.get(key).right.push(r.right)
    }
  }
  for (const [page, used] of fonts) fonts.set(page, largest(used))
  for (const [key, { left, right }] of columns) {
    const edge = common(right)
    const justified = edge.count > 2 && edge.count > right.length * 0.35
    columns.set(key, { left: common(left).value, right: edge.value, justified })
  }
  const inText = (r, p) => p.font === (fonts.has(r.page) ? fonts.get(r.page) : fonts.get(0))
  function column(r) {
    const page = columns.get(r.page + ':' + r.col)
    return (page?.justified ? page : columns.get('0:' + r.col) || page) || {}
  }
  // Punctuation at the end of a line can hang into the margin.
  function fills(r) {
    const { justified, right } = column(r)
    if (justified && r.reach > right - 2.5 && r.reach < right + 5) return true
    const wide = r.right - r.x > size * 12
    return wide && [r.above, r.below].some((n) => n && near(n.right, r.reach) && near(n.x, r.x, size * 3))
  }

  // Justification widens every space in a line equally, while columns of a table are
  // uneven or hold ordinary spaces. Punctuation, superscripts and run-in headings
  // explain a wide space.
  function spacing(r) {
    if (r.spacing) return r.spacing
    const wide = []
    let symbols = 0,
      title = !inText(r, r.pieces[0]),
      end = -Infinity
    for (const [i, b] of r.pieces.entries()) {
      const a = r.pieces[i - 1]
      if (!a) continue
      end = Math.max(end, a.x + a.w)
      const starts = title && inText(r, b)
      if (starts) title = false
      const pause = /[.,:;!?]["”)]*$/.test(a.text) || (i === 1 && label.test(a.text))
      if (starts || b.x - end < r.h * 0.6 || (pause && b.x - end < r.h * 3.2)) continue
      if (marksOf(r, size).some((m) => m.x < b.x && m.right > end)) continue
      if ([a, b].some((p) => !inText(r, p) && !words(p.text).length)) symbols++
      else wide.push(b.x - end)
    }
    const most = Math.max(...wide)
    const cells = most > r.h * 0.75 && r.pieces.some((p) => /\p{L}{2} \p{L}{2}/u.test(p.text))
    const equal = wide.length > 1 && !cells && wide.every((gap) => most - gap < 0.4 + most * 0.02)
    return (r.spacing = equal ? 'stretched' : wide.length || symbols ? 'uneven' : 'normal')
  }

  const lost = (i) => i.kind === 'omit' && !i.line.running && !i.line.front
  function assign(items, { kind, silent }) {
    for (const i of items) Object.assign(i, { kind, silent, found: true })
    return items.length > 0
  }

  // Three or more lines right below each other that are made of sentences.
  function passages(allowed) {
    const groups = []
    const apart = (r) => caption.test(r.text) || extra.test(r.text)
    for (const r of rows) {
      if (r.mark || !allowed(r)) continue
      const group = !apart(r) && follows(r.above, r) && groups.find((g) => g.includes(r.above))
      if (group) group.push(r)
      else groups.push([r])
    }
    return groups.filter((group) => {
      const said = words(group.map((r) => r.text).join(' '))
      const small = said.filter((w) => /^\p{Ll}/u.test(w)).length
      return !apart(group[0]) && group.length > 2 && said.length > 19 && small > said.length * 0.65
    })
  }
  // Without a heading, an abstract stands among the names and addresses.
  const opening = rows.find((r) => r.items[0].kind === 'heading')
  if (/\b(?:introduction|background)$/i.test(opening?.text)) {
    const top = Math.max(...rows.filter((r) => r.page === 1 && r.items[0].kind === 'title').map((r) => r.y))
    const named = (r) => r.y > top && r.items.every((i) => i.line.front && !i.line.running)
    for (const r of passages((r) => named(r) && r.h > size * 0.84).flat())
      assign(r.items, { kind: 'body', silent: false })
  }

  // A sentence can go on with "Table 2" or "experiments." at the start of a line. That
  // makes it neither a caption nor a heading.
  const titled = (r) => /^\p{L}+\.?\s*\p{L}?[\d.IVX]+(?:[.:|]|\s*[-–—])(?:\s|$)/iu.test(r.text)
  const labels = new Set()
  for (const r of rows) {
    const { kind, block, line } = r.items[0]
    if ((captions(kind) || kind === 'heading') && block.lines[0] === line) labels.add(r)
  }
  const named = [...labels].filter((r) => captions(r.items[0].kind))
  const titles = named.filter(titled).length > named.length / 2
  for (const r of labels) {
    const { kind, block } = r.items[0]
    const goesOn =
      prose(r.above) &&
      follows(r.above, r) &&
      fills(r.above) &&
      !ended(r.above.text) &&
      (near(r.x, r.above.x) || near(r.x, column(r).left))
    const text = near(r.h, size, 0.3) && r.pieces.every((p) => inText(r, p))
    const listed = kind === 'heading' && text && fills(r) && prose(r.below) && follows(r, r.below)
    const mentioned = captions(kind) && titles && !titled(r)
    const within = mentioned && follows(r.above, r) && r.above.items.find((i) => captions(i.kind))
    if (!goesOn && !listed && !within && !(mentioned && text)) continue
    labels.delete(r)
    for (const n of pages.get(r.page))
      assign(n.items.filter((i) => i.block === block), { kind: within?.kind || 'body', silent: block.silent })
  }

  // A heading can share its line with the first words of the text.
  for (const r of rows) {
    const [item, ...others] = r.items
    if (item.kind !== 'heading' || !fills(r) || !prose(r.below) || !follows(r, r.below)) continue
    if (others.length) {
      if (others.every(lost)) assign(others, { kind: 'body', silent: item.silent })
      continue
    }
    const own = r.pieces.findIndex((p) => !inText(r, p))
    const cut = r.pieces.findIndex((p, i) => i > own && inText(r, p))
    if (own < 0 || own > 1 || cut < 0 || !inText(r, r.pieces.at(-1)) || !/[.:—–]$/.test(r.pieces[cut - 1].text))
      continue
    const { line } = item
    const { at, piece } = line.parts[cut]
    const last = r.pieces[cut - 1]
    const parts = line.parts.slice(cut).map((p) => ({ ...p, at: p.at - at }))
    const rest = { ...line, x: piece.x, w: r.right - piece.x, text: line.text.slice(at), parts }
    item.line = {
      ...line,
      w: last.x + last.w - line.x,
      text: line.text.slice(0, at).trim(),
      parts: line.parts.slice(0, cut),
    }
    r.items.push({ line: rest, block: item.block, kind: 'body', silent: item.silent, found: true })
  }

  // A line beside a caption is not a part of it, only the lines right below are.
  const homes = new Map(rows.flatMap((r) => r.items.map(({ line }) => [line, r])))
  for (const r of rows) {
    const [item] = r.items
    const from = captions(item.kind) && homes.get(item.block.lines[0])
    if (from && Math.min(from.right, r.right) < Math.max(from.x, r.x))
      for (const i of r.items) if (i.block === item.block) Object.assign(i, { kind: 'omit', was: i.kind })
  }
  for (const r of rows) {
    if (r.items.every(lost) && caption.test(r.text) && spacing(r) !== 'uneven') {
      assign(r.items, { kind: /^fig/i.test(r.text) ? 'figure' : 'table', silent: r.items[0].silent })
      labels.add(r)
    }
    if (!captions(r.items[0].kind) || !labels.has(r)) continue
    assign(r.items.filter(lost), r.items[0])
    for (let a = r, b = r.below; b; a = b, b = b.below) {
      const gap = b.y - a.y
      const styled = !inText(b, b.pieces[0]) && b.pieces[0].font === a.pieces.at(-1).font
      if (
        labels.has(b) ||
        b.items.some((i) => ['heading', 'title'].includes(i.kind)) ||
        gap > a.h * 1.57 ||
        b.h - a.h > 0.55 ||
        a.h - b.h > (a === r ? 1.1 : 0.55) ||
        !near(b.x, r.x, size * 0.6) ||
        (ended(a.text) && !styled && (a.h > size * 0.96 || gap > size * 1.25)) ||
        (/^algorithm/i.test(r.text) && (ended(a.text) || !fills(a))) ||
        spacing(b) === 'uneven'
      )
        break
      assign(b.items.filter((i) => lost(i) || flows(i.kind)), r.items[0])
    }
  }

  const anchor = (r) => prose(r) && spacing(r) !== 'uneven' && prose(r)
  function owner(r) {
    const { above, below } = r
    const { left } = column(r)
    const up = follows(above, r) && anchor(above),
      down = follows(r, below) && anchor(below)
    const full = fills(r)
    // The line above runs to the margin, so its text continues here.
    const goesOn = up && fills(above)
    // The text of a list item starts after its bullet.
    const start = above?.pieces.find((p) => !label.test(p.text)) || above
    const aligned = [above?.x, start?.x, left].some((x) => near(r.x, x))
    // Tables and equations stand further from the text than its own lines do.
    const inside =
      prose(above) && prose(below) && [r.y - above.y, below.y - r.y].every((n) => near(n, pitch, 0.6))
    if (spacing(r) === 'uneven') return full && aligned && ((goesOn && up) || (inside && prose(above)))
    if (spacing(r) === 'stretched' && !full) return
    // A paragraph can be a single short line.
    const whole = near(r.x, left, size * 3) && /^\p{Lu}.*\p{Ll}{2}.*[.:?!]$/u.test(r.text)
    if (inside && up && !full && whole) return up
    if (goesOn && (aligned || (full && near(r.x, above.x, size * 3)))) return up
    // This line runs to the margin and the text continues below, or it is a paragraph
    // of its own right after another one.
    if (full && down && near(r.x, below.x, size * 3)) return down
    if (full && up && near(r.x, left, size * 3)) return up
  }
  // A section number set apart from its title looks like two cells of a table.
  function title(r) {
    const { line, silent } = r.items[0]
    const numbered = /^(?:\d+(?:\.\d+)*|[A-Z](?:\.\d+)+|[IVX]+|[A-Z])[.)]?\s+\p{Lu}/u.test(r.text)
    if (!numbered || line.cells > 2 || r.items.length > 2 || /[.,;?!]$/.test(r.text)) return
    if (r.h < size * 0.97 || !near(r.x, column(r).left) || inText(r, r.pieces.at(-1))) return
    if (words(r.text).length && spacing(r) === 'normal' && !follows(r.above, r))
      return { kind: silent ? 'reference' : 'heading', silent }
  }
  // Words on a line of their own between two equations.
  function alone(r) {
    const said = r.pieces.filter((p) => inText(r, p)).map((p) => p.text)
    const text = said.join(' ')
    if (!near(r.x, column(r).left) || !near(r.h, size, 0.6) || words(text).length < 3) return
    if (letters(text) < r.text.replace(/\s/g, '').length * 0.5 || (spacing(r) === 'uneven' && !fills(r))) return
    const sign = (n) => n.col === r.col && !prose(n) && /[=≈<>≤≥∈∑∏∫]/.test(n.text)
    const formula = pages.get(r.page).some((n) => near(n.y, r.y, pitch * 3) && sign(n))
    if (formula) return { kind: r.items[0].silent ? 'reference' : 'body', silent: r.items[0].silent }
  }
  // Next to the rest of its line, and between the margins of the lines around it.
  function fits(r, { line }) {
    if (spacing(r) !== 'uneven') return true
    return [r.above, r.below].some((n) => {
      const text = n?.items.filter((i) => flows(i.kind)).map((i) => i.line) || []
      return (
        (follows(n, r) || follows(r, n)) &&
        line.x > Math.min(...text.map((l) => l.x)) - 3 &&
        line.x + line.w < Math.max(...text.map((l) => l.x + l.w)) + 5
      )
    })
  }
  // Words of a picture can stand beside every line of a paragraph.
  const plain = (r) => r.items.every(lost) && near(r.h, size, 0.6) && spacing(r) !== 'uneven' && fills(r)
  for (const r of passages(plain).flat())
    for (const i of r.items) assign([i], { kind: i.silent ? 'reference' : 'body', silent: i.silent })
  for (let again = true; again; ) {
    again = false
    for (const r of rows) {
      if (r.mark || !r.items.some(lost)) continue
      const from = prose(r)
      const items = from ? r.items.filter((i) => lost(i) && near(i.line.h, r.h, 0.6) && fits(r, i)) : r.items
      const to = from || (r.items.every(lost) && (owner(r) || title(r) || alone(r)))
      if (to && assign(items, to)) again = true
    }
  }
  for (const i of rows.flatMap((r) => r.items)) if (i.was && i.kind === 'omit') i.kind = i.was
  // A heading goes on in the next line when its first word did not fit any more.
  function wraps(a, b) {
    const word = ((b.right - b.x) * b.text.split(' ')[0].length) / b.text.length
    const same = b.pieces[0].font === a.pieces.at(-1).font && !/^(?:[\dIVX]+|[A-Z])[.)]?\s/.test(b.text)
    return same && follows(a, b) && a.right + word > column(a).right - size * 0.2
  }
  // Whether a line belongs to the paragraph, caption or heading right above it.
  function joins(a, b, { kind, block }) {
    if (kind === 'heading') return wraps(a, b)
    if (captions(kind)) return !labels.has(b)
    if (!flows(kind) || /^[•▪‣]/.test(b.text)) return false
    if (/^Ack/.test(b.text) && silenced(b.text) && ended(a.text)) return false
    if (a.items.some((i) => i.block === block && i.kind === kind)) return true
    if (!follows(a, b)) return false
    if (kind === 'reference') return !/^\[?\d+[.\]]/.test(b.text)
    const short = a.right - a.x < (b.right - b.x) * 0.84
    return !/[.!?:][”"']?$/.test(a.text) || (b.x - a.x <= size * 0.56 && !short)
  }
  return regroup(rows, joins)
}

// Put the lines back into paragraphs. Those that shared one still do.
function regroup(rows, joins) {
  const blocks = [],
    home = new Map()
  for (const r of rows) {
    let before
    for (const item of r.items) {
      const { line, kind, silent } = item
      const above = home.get(r.above)
      let b = before?.kind === kind && before
      if (!before && kind === 'title' && blocks.at(-1)?.kind === kind) b = blocks.at(-1)
      if (!before && above?.kind === kind && joins(r.above, r, item)) b = above
      if (!b) {
        b = { id: blocks.length, page: line.page, kind, lines: [], text: '', silent }
        blocks.push(b)
      }
      addLine(b, { ...line }, b === before)
      if (kind === 'omit') continue
      home.set(r, b)
      before = b
    }
  }
  for (const b of blocks) if (flows(b.kind) && silenced(b.text)) b.silent = true
  return blocks
}
