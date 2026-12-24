import { playlist } from './paper.js'

// Highlights and positions are saved as places in paper.source, the paragraphs that every
// version of Folio finds in a PDF. The app shows paper.blocks. Both are made of the same
// numbered pieces of text, so a place in one can be found in the other.
const range = (m) => [m.id, m.start, m.end].join(':')
const inOrder = (a, b) => a.id - b.id || a.start - b.start || a.end - b.end

// Where the pieces are: by paragraph, and by their number.
function locate(blocks) {
  const pieces = []
  const paragraphs = blocks.map((b) =>
    b.lines.flatMap((l) =>
      (l.parts || []).flatMap(({ piece, at }) => {
        // A line can hold just a part of a piece, or lack the hyphen at its end.
        const first = at - (l.cut || 0)
        const start = Math.max(first, 0)
        const end = Math.min(first + piece.text.length, l.end - l.start)
        if (start >= end) return []
        const found = {
          id: b.id,
          n: piece.n,
          from: start - first,
          start: l.start + start,
          end: l.start + end,
        }
        pieces[piece.n] = [...(pieces[piece.n] || []), found]
        return [found]
      }),
    ),
  )
  return { blocks, paragraphs, pieces }
}

// The same text in the other reading. It can be spread over several paragraphs there.
function convert({ id, start, end }, from, to) {
  const found = []
  for (const p of from.paragraphs[id] || [])
    for (const q of to.pieces[p.n] || []) {
      const first = Math.max(p.from + Math.max(start, p.start) - p.start, q.from)
      const last = Math.min(p.from + Math.min(end, p.end) - p.start, q.from + q.end - q.start)
      if (first < last)
        found.push({ id: q.id, start: q.start + first - q.from, end: q.start + last - q.from })
    }
  const result = []
  for (const r of found.sort(inOrder)) {
    const last = result.at(-1)
    if (last?.id === r.id && touching(to.blocks[r.id], last, r)) last.end = Math.max(last.end, r.end)
    else result.push(r)
  }
  return result
}
const touching = (b, one, next) => !b.text.slice(one.end, next.start).trim()

// The number of the piece at a place, and the character in it.
function pieceAt({ id, start }, { paragraphs }) {
  const p = paragraphs[id]?.find((p) => p.end > start)
  return p && [p.n, p.from + Math.max(0, start - p.start)]
}
function placeOf([n, char], { pieces }) {
  const q = pieces[n]?.find((q) => q.from + q.end - q.start > char) || pieces[n]?.at(-1)
  return q && { id: q.id, start: q.start + Math.max(0, Math.min(char - q.from, q.end - q.start - 1)) }
}

export function link({ blocks, source }) {
  const shown = locate(blocks),
    saved = locate(source)
  const originals = new WeakMap()
  const lists = {}
  const tracks = (figures) =>
    (lists[!!figures] ??= { shown: playlist(blocks, figures), saved: playlist(source, figures) })

  return {
    // From the saved numbers to the paragraphs, tracks and highlights on the screen.
    show(state, figures) {
      const { index = 0, anchor = 0, place } = state
      const list = tracks(figures)
      const track = list.saved[Math.min(index, list.saved.length - 1)]
      const other = (at) => at && placeOf(at, shown)
      const heard = (place && other(place.slice(1))) || (index && track && other(pieceAt(track, saved)))
      const read =
        (place && other([place[0], 0])) || (anchor && other(pieceAt({ id: anchor, start: 0 }, saved)))
      const next = heard
        ? list.shown.findIndex((t) => t.id > heard.id || (t.id === heard.id && t.end > heard.start))
        : 0
      const top = read ? blocks.findIndex((b) => b.id >= read.id && b.kind !== 'omit') : 0

      const found = (state.highlights || []).flatMap((m) =>
        convert(m, saved, shown).map((r) => ({ ...r, color: m.color, from: m.id })),
      )
      const highlights = []
      let previous
      for (const { from, ...m } of found.sort(inOrder)) {
        const last = highlights.at(-1)
        // Paragraphs that used to be separate can be one now, and so can their highlights.
        const joined = last?.id === m.id && last.color === m.color && previous !== from
        if (joined && touching(blocks[m.id], last, m)) last.end = Math.max(last.end, m.end)
        else if (!last || range(last) !== range(m)) highlights.push(m)
        previous = from
      }
      originals.set(highlights, state.highlights || [])
      return {
        page: state.page,
        index: next < 0 ? list.shown.length - 1 : next,
        anchor: top < 0 ? read.id : top,
        highlights,
      }
    },

    // Back to the saved numbers. Highlights that did not change keep the ranges they have.
    save(state, figures, known = []) {
      const list = tracks(figures)
      const track = list.shown[state.index]
      const heard = track && pieceAt(track, shown)
      const read = pieceAt({ id: state.anchor, start: 0 }, shown)
      const before = heard && placeOf(heard, saved)
      const index = before
        ? list.saved.findLastIndex((t) => t.id < before.id || (t.id === before.id && t.start <= before.start))
        : state.index

      let highlights = originals.get(state.highlights)
      if (!highlights) {
        const wanted = new Map()
        for (const m of state.highlights)
          for (const r of convert(m, shown, saved)) wanted.set(range(r), { ...r, color: m.color })
        highlights = known.filter((m) => {
          const parts = convert(m, saved, shown).flatMap((r) => convert(r, shown, saved))
          const same = parts.every((r) => wanted.get(range(r))?.color === m.color)
          if (same) for (const r of parts) wanted.delete(range(r))
          return same
        })
        highlights = [...highlights, ...wanted.values()].sort(inOrder)
        originals.set(state.highlights, highlights)
      }
      return {
        page: state.page,
        index: Math.max(0, index),
        anchor: (read && placeOf(read, saved)?.id) || 0,
        highlights,
        ...(read && heard ? { place: [read[0], ...heard] } : {}),
      }
    },
  }
}
