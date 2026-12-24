// Retain the original track numbers on disk, including for older versions of Folio.
export function joinSentences(tracks) {
  const result = []
  for (const [index, track] of tracks.entries()) {
    const last = result.at(-1)
    if (last?.continued && last.id === track.id && last.text.length + track.text.length < 950) {
      last.text += ' ' + track.text
      last.end = track.end
      last.duration += track.duration
      last.continued = track.continued
      last.pause = track.pause
    } else result.push({ ...track, sourceIndex: index })
  }
  return result
}
// The track for a tap in the text. A sentence in several parts starts with the first one.
export function trackAt(tracks, id, offset) {
  let i = tracks.findLastIndex((t) => t.id === id && t.start <= offset)
  if (i < 0) i = tracks.findIndex((t) => t.id === id)
  const goesOn = (a, b) => a?.continued && a.id === id && a.end === b.start
  while (goesOn(tracks[i - 1], tracks[i])) i--
  return i
}
export function restoreTrack(tracks, stored = 0) {
  if (tracks[0]?.sourceIndex === undefined) return stored
  return Math.max(
    0,
    tracks.findLastIndex((t) => t.sourceIndex <= stored),
  )
}
