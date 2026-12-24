// Keep changes per range. A removed highlight has a newer timestamp so an
// older copy on a disconnected PC cannot bring the highlight back.
const range = (m) => [m.id, m.start, m.end].join(':')
const validStamp = (n) => Number.isSafeInteger(n) && n >= 0 && n <= Date.now() + 86400000
const integer = (n) => Number.isSafeInteger(n) && n >= 0
const newer = (a, b) => !a || b.at > a.at || (b.at === a.at && JSON.stringify(b) > JSON.stringify(a))
// Folio 1.2 drops the exact place when it passes progress on. Keep the copy that has it.
const exact = ({ place }) =>
  Array.isArray(place) && place.length === 3 && place.every(integer) ? { place } : {}
const latest = (a, b) => (a && a.at === b.at && !a.place !== !b.place ? !!b.place : newer(a, b))
const colors = ['yellow', 'green', 'blue', 'pink']
const sort = (a, b) => a.id - b.id || a.start - b.start || a.end - b.end

export function mergeRecords(records) {
  const marks = new Map()
  let progress = null
  for (const entry of records) {
    if (entry?.version !== 1 || !Array.isArray(entry.marks)) continue
    const p = entry.progress
    if (p && validStamp(p.at) && [p.index, p.page, p.anchor].every(integer)) {
      const next = { index: p.index, page: p.page, anchor: p.anchor, at: p.at, ...exact(p) }
      if (latest(progress, next)) progress = next
    }
    for (const m of entry.marks) {
      if (
        !m ||
        !validStamp(m.at) ||
        ![m.id, m.start, m.end].every(integer) ||
        m.end <= m.start ||
        !(m.color === null || colors.includes(m.color))
      )
        continue
      const name = range(m)
      if (newer(marks.get(name), m))
        marks.set(name, { id: m.id, start: m.start, end: m.end, color: m.color, at: m.at })
    }
  }
  return { version: 1, progress, marks: Array.from(marks.values()).sort(sort) }
}

// Saved numbers refer to the source paragraphs. See places.js.
export function snapshot(record, { pages, blocks, source = blocks }) {
  const p = record.progress
  return {
    page: p?.page > 0 && p.page <= pages.length ? p.page : 1,
    anchor: source[p?.anchor] ? p.anchor : 0,
    index: p?.index ?? 0,
    ...(p?.place && { place: p.place }),
    highlights: record.marks
      .filter((m) => m.color && source[m.id]?.text.length >= m.end)
      .map(({ id, start, end, color }) => ({ id, start, end, color })),
  }
}
export function changeRecord(record, before, after, time = Date.now()) {
  let at = Math.max(time, (record.progress?.at || 0) + 1)
  for (const m of record.marks) at = Math.max(at, m.at + 1)
  const old = new Map((before?.highlights || []).map((m) => [range(m), m]))
  const edits = []
  for (const m of after.highlights) {
    if (old.get(range(m))?.color !== m.color) edits.push({ ...m, at })
    old.delete(range(m))
  }
  for (const m of old.values()) edits.push({ ...m, color: null, at })
  const { index, page, anchor, place } = after
  const same = (a, b) => a.page === b.page && a.index === b.index && a.anchor === b.anchor
  const progress =
    !before || !same(before, after) || String(before.place) !== String(place)
      ? { index, page, anchor, place, at }
      : null
  if (!edits.length && !progress) return record
  return mergeRecords([record, { version: 1, marks: edits, progress }])
}
