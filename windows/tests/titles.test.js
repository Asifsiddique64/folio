import test from 'node:test'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fileName, findTitle } from '../src/titles.js'

// A piece of text as PDF.js returns it, and a document with these pages.
const line = (str, y, height = 10, fontName = 'text', x = 60, width = str.length * height * 0.45) => ({
  str,
  transform: [height, 0, 0, height, x, y],
  width,
  height,
  fontName,
})
const doc = (pages, title, xmp) => ({
  numPages: pages.length,
  getMetadata: async () => ({ info: { Title: title }, metadata: { get: () => xmp } }),
  getPage: async (n) => ({
    getTextContent: async () => ({ items: pages[n - 1].flat() }),
    getViewport: () => ({ width: 612, height: 792, convertToViewportPoint: (x, y) => [x, y] }),
  }),
})
const text = (from) =>
  Array.from({ length: 30 }, (_, i) =>
    line('Counting birds at night takes patience, a quiet place and a good language model.', from + i * 12),
  )
const find = (items, title, xmp) => findTitle(doc([[...items, ...text(330)]], title, xmp))
const birds = 'Counting Birds at Night: A Survey of Methods'

test('the largest text is the title, over all its lines and without marks', async () => {
  assert.equal(
    await find([
      line('Counting Birds at Night: A Survey of Low-', 90, 17, 'bold'),
      line('Light Methods and Large Lan-', 110, 17, 'bold'),
      line('guage Models', 130, 17, 'bold'),
      line('1', 124, 9, 'bold', 153, 4),
      line('Ann Lee and Bo Chen', 160, 12),
    ]),
    'Counting Birds at Night: A Survey of Low-Light Methods and Large Language Models',
  )
  // Small print beside the title, and another font for a species.
  assert.equal(
    await find([
      line('OPEN', 88, 12, 'bold', 20, 30),
      line('Counting birds at night with', 90, 20, 'bold'),
      line('© The Authors 2026', 100, 7, 'text', 450),
      line('Strix aluco', 114, 20, 'italic'),
      line('Ann Lee and Bo Chen', 150, 12),
    ]),
    'Counting birds at night with Strix aluco',
  )
})

test('the name of the journal, a label or a cover page is not the title', async () => {
  assert.equal(
    await find([
      line('Bird Analysis and Prevention 12 (2026) 107', 40, 8),
      line('Contents lists available at ScienceDirect', 60, 9),
      line('Bird Analysis and Prevention', 85, 14),
      line('journal homepage: www.elsevier.com/locate/bap', 110, 8),
      line(birds, 160, 13.5),
      line('Ann Lee, Bo Chen', 180, 10.5),
    ]),
    birds,
  )
  assert.equal(
    await find([line('Bird Advances', 50, 21, 'bold'), line('PAPER', 90, 16), line(birds, 130, 16)]),
    birds,
  )
  const statement = text(200).map((t) => ({ ...t, height: 14, transform: [14, 0, 0, 14, 60, t.transform[5]] }))
  statement.unshift(line('Since January 2020 Elsevier has created a resource centre', 180, 14))
  assert.equal(await findTitle(doc([statement, [line(birds, 90, 17), ...text(200)], text(80)])), birds)
  assert.equal(await find([line('Author Manuscript', 60, 20), line(birds, 100, 14), line('Ann Lee', 130)]), birds)
})

test('a title in the size of the text is found in bold, and the authors are not added', async () => {
  const names = (y, font) => [
    line('Ann Lee', y, 10, font),
    line('Department of Forests, University of the Lake', y + 12),
    line('Email: ann@example.com', y + 24),
  ]
  const long = 'Counting Birds at Night: A Survey of Methods for Quiet Forests and Large Models'
  assert.equal(await find([line('Lee and Chen', 40), line(long, 90, 10, 'bold'), names(113, 'bold')].flat()), long)
  assert.equal(await find([line(birds.toUpperCase(), 90), line('by', 104), ...names(120)]), birds.toUpperCase())
  // Double spacing: the next word did not fit on the line before.
  const full = line('Counting Birds at Night: A Survey of Methods', 90, 14, 'bold', 60, 360)
  assert.equal(
    await find([full, line('Forests', 120, 14, 'bold'), line('Ann Lee', 160, 14, 'text')]),
    birds + ' Forests',
  )
  // A letter or a page of a book has none.
  assert.equal(await find([line('Dear Ann,', 90), line('thank you for the birds that you sent us.', 104)]), '')
  assert.equal(await findTitle(doc([[]])), '')
})

test('the stored title is used if the page shows it and if it is in order', async () => {
  const printed = [line(birds.toUpperCase(), 90, 17), line('Ann Lee', 130)]
  assert.equal(await find(printed, birds + '.'), birds)
  assert.equal(await find(printed, undefined, birds), birds)
  assert.equal(await find([line(birds, 90, 17)], birds.toUpperCase()), birds)
  for (const other of ['Microsoft Word - birds_v3.docx', 'untitled', 'Ann Lee', 'arXiv:2612.01234v1 [cs.CV] 3 Dec 2026'])
    assert.equal(await find([line(birds, 90, 17), line('Ann Lee', 130)], other), birds)
  // Wrong characters, and words that the page does not have.
  assert.equal(await find([line('Counting é Birds at Night', 90, 17)], 'Counting Ã© Birds at Night'), 'Counting é Birds at Night')
  assert.equal(await find([line('Counting β Birds at Night', 90, 17)], 'Counting &beta; Birds at Night'), 'Counting β Birds at Night')
  assert.equal(await find([line(birds, 90, 17)], birds + ' - Final'), birds)
  // Only a part of the title is in one place.
  const parts = [line('Counting Birds at Night:', 90, 17), line('A Survey of Methods', 90, 11, 'text', 400)]
  assert.equal(await find(parts, birds), birds)
})

test('a real PDF', async () => {
  const pdf = await getDocument({
    url: 'public/sample.pdf',
    standardFontDataUrl: process.cwd() + '/node_modules/pdfjs-dist/standard_fonts/',
  }).promise
  assert.equal(await findTitle(pdf), 'The Cultural Evolution of Humpback Whale Song')
  await pdf.destroy()
})

test('file names work on Windows and in the cloud', () => {
  const names = {
    [birds]: 'Counting Birds at Night - A Survey of Methods.pdf',
    'Do birds sleep? A survey': 'Do birds sleep - A survey.pdf',
    'Do Birds Sleep?': 'Do Birds Sleep.pdf',
    'A/B tests | C*-algebras, "D" and <E>': "A-B tests - C-algebras, 'D' and E.pdf",
    'Birds in the U.S.': 'Birds in the U.S.pdf',
    'Zählen von Vögeln – 数鳥': 'Zählen von Vögeln – 数鳥.pdf',
    '1234.56789v3.pdf': '1234.56789v3.pdf',
    '???': 'Paper.pdf',
  }
  for (const [title, name] of Object.entries(names)) {
    assert.equal(fileName(title), name)
    assert.equal(fileName(name), name)
  }
  const long = fileName('Counting birds at night '.repeat(9))
  assert.match(long, /^Counting birds at night .* (?:birds|at|night|Counting)…\.pdf$/)
  assert.ok(long.length <= 154 && long.length > 140)
})
