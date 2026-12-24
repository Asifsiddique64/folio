import test from 'node:test'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extract, parsePages, playlist, spoken } from '../src/paper.js'
const load = async (path) => {
  const doc = await getDocument({
    url: path,
    standardFontDataUrl: process.cwd() + '/node_modules/pdfjs-dist/standard_fonts/',
  }).promise
  try {
    return await extract(doc)
  } finally {
    await doc.destroy()
  }
}
test('citations, URLs and parenthetical cross references are silent, measurements remain', () => {
  assert.equal(
    spoken('In 2020, this increased 12.5% [2, 5–8]. See the data (Fig. 2).'),
    'In 2020, this increased 12.5%. See the data.',
  )
  assert.equal(
    spoken('We collected 305 samples (Smith et al., 2021) at 32 °C (12).'),
    'We collected 305 samples at 32 °C.',
  )
  assert.equal(spoken('The model (2023) uses 400 units [3] [5].'), 'The model (2023) uses 400 units.')
})
test('an actual sample PDF is read from title to conclusion and marks retain line coordinates', async () => {
  const { blocks, pages } = await load('public/sample.pdf')
  const tracks = playlist(blocks)
  assert.equal(pages.length, 3)
  assert.match(tracks[0].text, /^The Cultural Evolution of Humpback Whale Song$/)
  assert.equal(tracks[1].text, 'Abstract')
  assert.match(tracks.at(-1).text, /shared tradition as it changes\.$/)
  assert.equal(tracks.length, 44)
  assert.ok(
    !tracks.some((t) => /Figure|References|\[|FOLIO|Review Notes|Garland|www\.|http/.test(t.text)),
  )
  for (const track of tracks) {
    const b = blocks[track.id]
    assert.ok(track.end <= b.text.length)
    assert.ok(b.lines.some((l) => l.end > track.start && l.start < track.end))
  }
  const plus = playlist(blocks, true)
  assert.equal(plus.length, tracks.length + 1)
  assert.equal(
    plus.filter((t) => t.text.startsWith('Figure.'))[0].text,
    'Figure. A repeated song phrase.',
  )
  assert.doesNotMatch(plus.map((t) => t.text).join(' '), /curves illustrate/)
})
test('two columns, page numbers, superscripts, hyphenation and running heads', async () => {
  const piece = (str, x, y, h = 10, w = 215) => ({
    str,
    transform: [h, 0, 0, h, x, y],
    height: h,
    width: w,
  })
  const header = piece('Conference proceedings 2026', 40, 32)
  const first = [
    header,
    piece('Locating a Blue Bird', 108, 75, 21, 330),
    piece('A. Scholar', 201, 110),
    piece('Abstract', 40, 152, 14, 70),
  ]
  const left = [
    'During an overnight obser-',
    'vation the bird moved slowly.',
    'The nest was empty at sunrise.',
    'We surveyed the forest again.',
  ]
  const right = [
    'Trees to the east were taller.',
    'Birds returned to roost at night.',
    'Some flew a longer route home.',
    'There were four more sightings¹.',
  ]
  left.forEach((line, i) =>
    first.push(piece(line, 40, 175 + 12 * i), piece(right[i], 316, 175 + 12 * i)),
  )
  first.push(piece('1', 255, 751))
  const data = [
    first,
    [
      header,
      piece('Conclusion', 40, 100, 14, 82),
      piece('The bird returned.', 40, 122),
      piece('References', 40, 156, 14),
      piece('All the details', 40, 180),
      piece('2', 255, 751),
    ],
  ]
  const doc = {
    numPages: 2,
    getPage: async (n) => ({
      getTextContent: async () => ({ items: data[n - 1] }),
      getViewport: () => ({ width: 600, height: 780, convertToViewportPoint: (x, y) => [x, y] }),
      cleanup() {},
    }),
  }
  const t = playlist((await extract(doc)).blocks).map((t) => t.text)
  assert.deepEqual(t, [
    'Locating a Blue Bird',
    'Abstract',
    'During an overnight observation the bird moved slowly.',
    ...left.slice(2),
    ...right.slice(0, 3),
    'There were four more sightings.',
    'Conclusion',
    'The bird returned.',
  ])
})
test('data rows, table captions and bibliography are excluded, prose with measurements stays', () => {
  const lines = [
    ['An Experiment', 20],
    ['Author Name', 11],
    ['Abstract', 14],
    ['We studied 30 birds in 2010.'],
    ['Table 2. Study counts', 9],
    ['Metric   Group    Count', 9],
    ['Hawk 20 30 40', 9],
    ['1. Results', 14],
    ['A total of 20 nests were occupied.'],
    ['Figure 2 shows the area that we explored.'],
    ['2. References', 14],
    ['[1] Journal article'],
  ].map(([text, h = 10], i) => ({ text, h, x: 30, y: i * 16 + 35, page: 1, w: 300, cells: 0 }))
  const tracks = playlist(parsePages([{ lines, width: 600, height: 800 }], 10).blocks)
  assert.deepEqual(
    tracks.map((t) => t.text),
    [
      'An Experiment',
      'Abstract',
      'We studied 30 birds in 2010.',
      'Results',
      'A total of 20 nests were occupied.',
      'Figure 2 shows the area that we explored.',
    ],
  )
})
test('scans remain viewable without synthetic narration', () => {
  assert.deepEqual(playlist(parsePages([{ lines: [], width: 600, height: 800 }], 11).blocks), [])
})
