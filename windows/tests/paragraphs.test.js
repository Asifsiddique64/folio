import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extract, playlist } from '../src/paper.js'
import { link } from '../src/places.js'
import { changeRecord, mergeRecords, snapshot } from '../src/records.js'

// Text as PDF.js returns it. The words of a stretched line are separate pieces.
const piece = (str, x, y, width = str.length * 4.5, height = 10, fontName = 'text') => ({
  str,
  transform: [height, 0, 0, height, x, y],
  width,
  height,
  fontName,
})
function stretched(text, x, y, width = 236, height = 10) {
  const words = text.split(' ')
  const gap = (width - text.replaceAll(' ', '').length * 4.5) / (words.length - 1)
  let at = x
  return words.map((word) => {
    const p = piece(word, at, y, undefined, height)
    at += p.width + gap
    return p
  })
}
const full = (text, x, y, height) => piece(text, x, y, 236, height)
const paper = (...pages) =>
  extract({
    numPages: pages.length,
    getPage: async (n) => ({
      getTextContent: async () => ({ items: pages[n - 1].flat(Infinity) }),
      getViewport: () => ({ width: 612, height: 792, convertToViewportPoint: (x, y) => [x, y] }),
      cleanup() {},
    }),
  })
const front = [
  piece('Counting Birds at Night', 150, 60, 300, 16, 'bold'),
  piece('1. Introduction', 58, 100, 80, 12, 'bold'),
]
const left = 58,
  right = 317
const body = (blocks) => blocks.filter((b) => b.kind === 'body').map((b) => b.text)

// The first line of a paragraph and the middle of a list item, both stretched.
const page = [
  front,
  stretched('Night-time (NT) camera-only counting has matured', left, 120),
  full('quickly: a single camera reads the forest and predicts', left, 132),
  full('the number of birds, folding search, detection and also', left, 144),
  full('counting into one step, as in Owl [23] and Lark [28].', left, 156),
  piece('Leaving out sound makes surveys cheaper.', left, 168, 180),
  piece('The answer tells a park where to spend its budget and', left + 12, 180, 224),
  full('which failures are only uncomfortable for its visitors.', left, 192),
  piece('•', right, 120, 4),
  piece('One camera, fifteen forests, five countries on the fam-', right + 9, 120, 227),
  stretched('ilies. Forest-level survey evaluation is not', right + 9, 132, 227),
  piece('new [29]; what is new is reaching every forest with the', right + 9, 144, 227),
  piece('same camera at the same height.', right + 9, 156, 140),
  full('Surveys in winter confirm the count of the whole summer', right, 180),
  full('and none of the forests lost more than one bird a month.', right, 192),
]
const paragraphs = [
  'Night-time (NT) camera-only counting has matured quickly: a single camera reads the forest and ' +
    'predicts the number of birds, folding search, detection and also counting into one step, as in ' +
    'Owl [23] and Lark [28]. Leaving out sound makes surveys cheaper.',
  'The answer tells a park where to spend its budget and which failures are only uncomfortable for ' +
    'its visitors.',
  '• One camera, fifteen forests, five countries on the families. Forest-level survey evaluation is ' +
    'not new [29]; what is new is reaching every forest with the same camera at the same height.',
  'Surveys in winter confirm the count of the whole summer and none of the forests lost more than ' +
    'one bird a month.',
]

test('stretched lines at the start and in the middle of a paragraph are shown and narrated', async () => {
  const { blocks } = await paper(page)
  assert.deepEqual(body(blocks), paragraphs)
  const spoken = playlist(blocks).map((t) => t.text)
  assert.equal(spoken[2].slice(0, 58), 'Night-time (NT) camera-only counting has matured quickly: ')
  assert.ok(spoken.some((t) => t.startsWith('Forest-level survey evaluation is not new; what is new')))
})

test('numbers, superscripts and a mention of a table do not end a paragraph', async () => {
  const { blocks } = await paper([
    front,
    full('We repeated the count in three of the forests and find', left, 120),
    full('29.0% (0.31% vs. 0.22%), 2.5× (1.8 vs. 4.5), 0.42 m,', left, 132),
    full('which is more than the study before. The camera needs', left, 144),
    piece('a height of 5 × 10', left, 156, 80),
    piece('2', left + 81, 152, 4, 6),
    piece('meters above the lake, as listed in', left + 88, 156, 148),
    full('Table 3 for all of the forests. None of them is flat and', left, 168),
    piece('this holds for each of our', left, 180, 110),
    full('The last part of the study compares the counts with the', right, 120),
    full('counts of other groups. We thank them for their earlier', right, 132),
    full('experiments', right, 144),
    full('and the time that they spent on answers to our letters.', right, 156),
  ])
  const text = body(blocks).join(' ')
  for (const part of ['29.0% (0.31% vs. 0.22%), 2.5×', 'meters above the lake, as', 'Table 3 for all', 'earlier experiments and'])
    assert.ok(text.includes(part), part)
  assert.deepEqual(blocks.filter((b) => b.kind === 'table'), [])
  assert.equal(blocks.filter((b) => b.kind === 'heading').length, 1)
})

test('table cells, numbered equations and captions stay out of the text', async () => {
  const row = (y, ...cells) => cells.map((t, i) => piece(t, left + [0, 90, 150, 200][i], y, undefined, 9))
  const { blocks } = await paper([
    front,
    full('Every forest was visited on ten nights of the summer. We', left, 120),
    full('write the number of birds that a camera reports in total', left, 132),
    piece('as follows.', left, 144, 48),
    piece('B = N + 1,', left + 80, 164, 50, 10, 'math'),
    piece('(1)', left + 224, 164, 12),
    full('where N is the count of the first night in that forest.', left, 184),
    full('Table 1. Birds in each forest. Higher is better, and the', right, 120, 9),
    piece('best result is in bold.', right, 131, 90, 9),
    row(150, 'Forest', 'Owls', 'Larks', 'All').map((p) => ({ ...p, transform: [9, 0, 0, 9, p.transform[4] + 259, 150] })),
    row(161, 'North', '12', '30', '42').map((p) => ({ ...p, transform: [9, 0, 0, 9, p.transform[4] + 259, 161] })),
    full('Each count in the table is the mean of all of the nights.', right, 184),
    full('The larks prefer the edge of the forest in every summer', right, 196),
    full('while the owls stay near the lake for the whole year.', right, 208),
  ])
  assert.deepEqual(body(blocks), [
    'Every forest was visited on ten nights of the summer. We write the number of birds that a camera ' +
      'reports in total as follows.',
    'where N is the count of the first night in that forest.',
    'Each count in the table is the mean of all of the nights. The larks prefer the edge of the forest ' +
      'in every summer while the owls stay near the lake for the whole year.',
  ])
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'table').map((b) => b.text),
    ['Table 1. Birds in each forest. Higher is better, and the best result is in bold.'],
  )
})

test('columns that are close together are read one after the other', async () => {
  const a = [
    'Birds sleep in the trees around the lake at night, so a',
    'camera on the shore can count them without any light. It',
    'was placed there in spring and it stayed for a full year.',
    'Nobody visited the lake while the camera was running on',
    'its battery, and no other camera was used in this study.',
  ]
  const b = [
    'The second camera was placed on the other side. It sees',
    'the same trees from behind, which shows birds that hide',
    'from the first one. Both cameras agree on most nights in',
    'the study. They differ when it rains, because the drops',
    'on the lens of the second camera reflect the moonlight.',
  ]
  // 12 points apart, less than the widest join of 1.2.
  const column = (lines, x, y = 120, size = 10) =>
    lines.map((text, i) => piece(text, x, y + i * 12, size < 10 ? 200 : 251, size))
  const first = [front, column(a, 49), column(b, 312)]
  assert.deepEqual(body((await paper(first)).blocks), [a.join(' '), b.join(' ')])

  // A page with little text, and a bibliography in small type that starts next to a line
  // of the left column.
  const short = [
    column([a[0]], 49),
    piece('camera can count them.', 49, 132, 100),
    column([a[3]], 49, 144),
    piece('its battery.', 49, 156, 54),
    column(b.slice(0, 2), 312),
    piece('from the first one.', 312, 144, 85),
  ]
  const entries = [
    '[1] A. Lark. Birds at the lake. 2019.',
    '[2] B. Owl. A forest at night. 2021.',
    '[3] C. Wren. Trees and moonlight. 2020.',
    '[4] D. Finch. Rain on a lens. 2022.',
  ]
  const last = [
    column(a, 49),
    column(b.slice(0, 2), 312),
    piece('References', 312, 156, 90, 18, 'bold'),
    column(entries, 312, 176, 8),
  ]
  const { blocks } = await paper(first, short, last)
  assert.deepEqual(body(blocks).slice(2), [
    a[0] + ' camera can count them.',
    a[3] + ' its battery.',
    b.slice(0, 2).join(' ') + ' from the first one.',
    a.join(' '),
    b.slice(0, 2).join(' '),
  ])
  assert.deepEqual(blocks.slice(-5).map((b) => b.text), ['References', ...entries])
})

test('a drop cap belongs to its word and headings do not swallow the text beside them', async () => {
  const { blocks } = await paper([
    piece('Counting Birds at Night', 150, 40, 300, 16, 'bold'),
    piece('I. INTRODUCTION', left, 100, 90, 10, 'caps'),
    piece('C', left, 132, 14, 24),
    piece('OUNTING birds is a task that needs a lot of time', left + 15, 120, 221),
    piece('and patience. We leave the work to a camera and', left + 15, 132, 221),
    full('look at the pictures on the next day. This is faster.', left, 144),
    piece('1) Night Vision:', left + 10, 168, 70, 10, 'italic'),
    piece('The camera needs some light to see', left + 86, 168, 150),
    full('a bird, but the moon is bright enough on most nights.', left, 180),
    full('The other column has text of its own that goes on here', right, 100),
    full('for some lines, so that the page has two columns with a', right, 112),
    full('normal amount of text, like the pages of other papers.', right, 124),
  ])
  assert.equal(
    body(blocks)[0],
    'Counting birds is a task that needs a lot of time and patience. We leave the work to a camera and ' +
      'look at the pictures on the next day. This is faster.',
  )
  assert.ok(blocks.some((b) => b.kind === 'heading' && b.text === '1) Night Vision:'))
  assert.ok(body(blocks).some((t) => t.startsWith('The camera needs some light to see a bird, but')))
})

test('neither a table further up nor a caption beside the text takes a line from it', async () => {
  const cells = ['Forest', 'North', 'South', 'East', 'West'].map((name, i) => [
    piece(name, left, 100 + i * 12, undefined, 9),
    piece(String(12 + i), left + 75, 100 + i * 12, undefined, 9),
    piece(String(30 + i), left + 150, 100 + i * 12, undefined, 9),
  ])
  const beside = (y, text, note) => [piece(text, 108, y, 267), piece(note, 385, y + 0.7, 119)]
  const { blocks } = await paper(
    [
      piece('Counting Birds at Night', 150, 40, 300, 16, 'bold'),
      piece('1. Introduction', left, 76, 80, 12, 'bold'),
      cells,
      piece('Night results.', left, 200, 65, 10, 'bold'),
      piece('Counting with the help of the moon', left + 75, 200, 161),
      full('finds more birds in each of the forests, and it needs', left, 212),
      full('no other light. The owls did not mind the camera, but', left, 224),
      piece('the larks did.', left, 236, 60),
      full('The other column has text of its own that goes on here', right, 100),
      full('for some lines, so that the page has two columns with a', right, 112),
      full('normal amount of text, like the pages of other papers.', right, 124),
    ],
    [
      piece('A page can also have one column that is as wide as this line, from one side to the other.', 108, 100, 396),
      piece('Then a small picture and its caption can stand at the side of the text and not between it.', 108, 112, 396),
      beside(136, 'The camera lets us see the birds across the entire', 'Figure 6: Owls that the'),
      beside(148, 'forest even in the darkest nights. We looked at how far', 'camera found in the dark'),
      beside(160, 'the owls make use of this and found that most of them fly', 'when the moon was new.'),
      piece('over the lake and back again, which takes them an hour on nights that have no wind at all.', 108, 172, 396),
    ],
  )
  const text = body(blocks)
  assert.ok(
    text.includes(
      'Night results. Counting with the help of the moon finds more birds in each of the forests, and it ' +
        'needs no other light. The owls did not mind the camera, but the larks did.',
    ),
  )
  assert.ok(
    text.some((t) =>
      t.includes(
        'across the entire forest even in the darkest nights. We looked at how far the owls make use of ' +
          'this and found that most of them fly over the lake',
      ),
    ),
  )
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'figure').map((b) => b.text),
    ['Figure 6: Owls that the camera found in the dark when the moon was new.'],
  )
})

test('the words of a picture do not hide the lines of text beside it', async () => {
  const label = (text, x, y) => piece(text, x, y, text.length * 3.5, 7, 'labels')
  const beside = (y, text, ...labels) => [piece(text, 108, y, 188), ...labels.map((t, i) => label(t, 322 + i * 40, y + 1))]
  const { blocks } = await paper([
    piece('Counting Birds at Night', 150, 40, 300, 16, 'bold'),
    piece('1. Introduction', 108, 76, 80, 12, 'bold'),
    piece('A page can also have one column that is as wide as this line, from one side to the other.', 108, 100, 396),
    piece('A picture can stand at the side of the text, and it has words and numbers of its own in it.', 108, 112, 396),
    beside(142, 'Each of the pictures was taken by a', '100', 'owls'),
    label('birds', 304, 143),
    beside(154, 'camera that stood at the lake for the', '80'),
    beside(166, 'whole year, with a battery that was', '60', 'larks'),
    beside(178, 'charged by the sun on most of the days', '40'),
    beside(190, 'of the summer.', '20', 'May', 'June'),
    piece('Limitations.', 108, 214, 58, 10, 'bold'),
    piece('The camera cannot see any of the birds that sleep on the other side of', 186, 214, 318),
    piece('the trees, and it does not see the ones that fly away when somebody walks along the shore.', 108, 226, 396),
  ])
  assert.deepEqual(body(blocks).slice(1), [
    'Each of the pictures was taken by a camera that stood at the lake for the whole year, with a ' +
      'battery that was charged by the sun on most of the days of the summer.',
    'The camera cannot see any of the birds that sleep on the other side of the trees, and it does not ' +
      'see the ones that fly away when somebody walks along the shore.',
  ])
  assert.ok(blocks.some((b) => b.kind === 'heading' && b.text === 'Limitations.'))
})

test('an abstract without a heading is read, but not the names and addresses around it', async () => {
  const wide = (text, y) => piece(text, 106, y, 400, 9)
  const { blocks } = await paper([
    piece('Counting Birds at Night', 150, 40, 300, 16, 'bold'),
    piece('A. Lark and B. Owl', 260, 62, 90),
    piece('Department of Forests, University of the Lake, 12 Shore Road, Lakeside', 140, 74, 330, 9),
    wide('A camera on the shore of a lake counted the birds in the trees around it for a full year. The', 100),
    wide('counts of 9 of 10 nights agree with those that people made in the same forest, and none of the', 111),
    piece('birds left its tree because of the camera.', 106, 122, 170, 9),
    piece('Keywords: birds, forests, cameras that see in the dark, and nights without a moon', 106, 140, 330, 9),
    piece('I. INTRODUCTION', left + 70, 170, 90, 10, 'bold'),
    full('Birds sleep in the trees around the lake at night, so a', left, 186),
    full('camera on the shore can count them without any light. It', left, 198),
    full('was placed there in spring and it stayed for a full year.', left, 210),
    full('Nobody visited the lake while the camera was running on', left, 222),
    full('its battery, and no other camera was used in this study.', left, 234),
    full('The other column has text of its own that goes on here', right, 170),
    full('for some lines, so that the page has two columns with a', right, 182),
    full('normal amount of text, like the pages of other papers.', right, 194),
    full('Its lines are not next to those of the first column, and', right, 206),
    full('that is how most of the papers of this journal look like.', right, 218),
  ])
  assert.deepEqual(body(blocks).slice(0, 2), [
    'A camera on the shore of a lake counted the birds in the trees around it for a full year. The ' +
      'counts of 9 of 10 nights agree with those that people made in the same forest, and none of the ' +
      'birds left its tree because of the camera.',
    'Birds sleep in the trees around the lake at night, so a camera on the shore can count them without ' +
      'any light. It was placed there in spring and it stayed for a full year. Nobody visited the lake while ' +
      'the camera was running on its battery, and no other camera was used in this study.',
  ])
  assert.ok(!playlist(blocks).some((t) => /University|Keywords/.test(t.text)))
})

test('a word that could be a heading does not end the text', async () => {
  const { blocks } = await paper([
    front,
    full('We read what others wrote about owls and about the lake', left, 120),
    full('that they live at, and we made a list of all of those', left, 132),
    piece('references.', left, 144, 46),
    piece('Acknowledgment calls are short. A lark that hears one', left + 12, 156, 224),
    full('of them waits for a moment, and then it sends its own', left, 168),
    full('acknowledgment back to the tree that the call came from.', left, 180),
    stretched('These results provide a number', right, 120),
    full('for each forest, and the numbers do not change in winter.', right, 132),
    full('Table 1. Birds in each forest. Higher is better.', right, 160, 9),
    ['Method', 'Owls', 'Larks'].map((name, i) => piece(name, right + i * 80, 176)),
    ['Camera', '12', '30'].map((name, i) => piece(name, right + i * 80, 188)),
    full('The table has the numbers of the first summer only, as', right, 212),
    full('the second summer is not over yet.', right, 224),
    full('Algorithm 1 Counting birds. The number of pictures, k, is', right, 252),
    full('up to you. We used one, the least expensive option, in our', right, 264),
    piece('experiments.', right, 276, 50),
    piece('for all of the nights do', right, 288, 90),
    piece('Take k pictures of the trees.', right + 10, 300, 110),
  ])
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'heading').map((b) => b.text),
    ['1. Introduction'],
  )
  assert.deepEqual(body(blocks), [
    'We read what others wrote about owls and about the lake that they live at, and we made a list of ' +
      'all of those references.',
    'Acknowledgment calls are short. A lark that hears one of them waits for a moment, and then it sends ' +
      'its own acknowledgment back to the tree that the call came from.',
    'These results provide a number for each forest, and the numbers do not change in winter.',
    'The table has the numbers of the first summer only, as the second summer is not over yet.',
    // The steps of an algorithm are read as in 1.2.
    'for all of the nights do Take k pictures of the trees.',
  ])
  assert.ok(blocks.every((b) => !b.silent))
})

test('an acknowledgment right below the text is shown but not narrated', async () => {
  const { blocks } = await paper([
    front,
    full('Counting birds in the rain, and forests without a lake,', left, 120),
    full('are the next steps. Both of them need a second camera.', left, 132),
    full('Acknowledgements. This work was supported by the friends', left, 147),
    full('of the lake, and in part by the park and its two offices', left, 159),
    piece('(12AB3400500), (10000001).', left, 171, 110),
  ])
  assert.deepEqual(body(blocks), [
    'Counting birds in the rain, and forests without a lake, are the next steps. Both of them need a ' +
      'second camera.',
    'Acknowledgements. This work was supported by the friends of the lake, and in part by the park and ' +
      'its two offices (12AB3400500), (10000001).',
  ])
  assert.match(playlist(blocks).at(-1).text, /second camera\.$/)
})

test('list items, short paragraphs and lines with an integral are complete', async () => {
  const { blocks } = await paper([
    front,
    full('The owls that live at the lake were counted on every night', left, 120),
    piece('of it.', left, 132, 24),
    piece('Then', left + 12, 144, 20),
    piece('∫', left + 34, 135, 5, 10, 'math'),
    piece('N(t) dt = 4 > 3.', left + 42, 144, 70),
    piece('Counting the larks is harder, because they leave when it', left + 12, 156, 224),
    piece('is dark. The number of larks is the root', left, 168, 170),
    piece('√', left + 171, 159, 8, 10, 'math'),
    piece('N, and it is', left + 180, 168, 56),
    piece('2 + 3 = 5 (0.5×).', left, 180, 80),
    piece('•', right, 120, 4),
    piece('One camera, fifteen forests, five countries and birds of', right + 9, 120, 227),
    piece('2,016 + 2,018 (0.5×).', right + 9, 132, 90),
    piece('•', right, 144, 4),
    piece('Two cameras are better than one, but only when it rains', right + 9, 144, 227),
    piece('and when there is no wind.', right + 9, 156, 120),
    full('Surveys in winter confirm the count of the whole summer', right, 180),
    full('and none of the forests lost more than one bird a month.', right, 192),
  ])
  assert.deepEqual(body(blocks), [
    'The owls that live at the lake were counted on every night of it.',
    'Then N(t) dt = 4 > 3.',
    'Counting the larks is harder, because they leave when it is dark. The number of larks is the root ' +
      'N, and it is 2 + 3 = 5 (0.5×).',
    '• One camera, fifteen forests, five countries and birds of 2,016 + 2,018 (0.5×).',
    '• Two cameras are better than one, but only when it rains and when there is no wind.',
    paragraphs[3],
  ])
})

test('a table of contents is not read, wherever it is and whether its entries have dots or not', async () => {
  const dotted = (text, y, n) => piece(text + ' ' + '. '.repeat(40) + n, left, y, 446)
  const plain = (text, y, n) => [piece(text, left, y, undefined, 10, 'bold'), piece(n, 499, y, 5, 10, 'bold')]
  const list = [
    piece('Contents', left, 300, 50, 14, 'bold'),
    plain('1 Birds of the Lake', 324, '2'),
    dotted('1.1 Owls', 336, '2'),
    dotted('1.2 Larks', 348, '3'),
    plain('2 Cameras in the Forest', 360, '4'),
    dotted('2.1 Night Vision', 372, '4'),
    plain('3 Conclusions', 384, '5'),
  ]
  const text = [
    'Birds sleep in the trees around the lake at night, so that a camera on the shore can count all of them.',
    'It was placed there in spring and it stayed for a full year, in which nobody else visited the lake.',
  ]
  const lines = (y) => text.map((t, i) => piece(t, left, y + i * 12, 446))
  const first = await paper([front[0], list], [front[1], lines(120)])
  const last = await paper([front, lines(120), list])
  for (const { blocks } of [first, last]) {
    assert.deepEqual(body(blocks), [text.join(' ')])
    assert.deepEqual(
      blocks.filter((b) => b.kind === 'heading').map((b) => b.text),
      ['1. Introduction'],
    )
    assert.ok(!playlist(blocks).some((t) => /Owls|Cameras|Contents/.test(t.text)))
  }
})

// The saved numbers. When one of these fails, older highlights point to the wrong text.
const digest = (blocks) =>
  createHash('sha256')
    .update(JSON.stringify(blocks.map((b) => [b.id, b.page, b.kind, b.silent, b.text])))
    .digest('hex')
    .slice(0, 16)
test('the numbering of saved highlights is the one of Folio 1.0 to 1.2', async () => {
  const doc = await getDocument({ url: 'public/sample.pdf', verbosity: 0 }).promise
  const { source } = await extract(doc)
  await doc.destroy()
  assert.equal(digest(source), '17f9016c50fca0a4')
  assert.equal(digest((await paper(page)).source), 'b81a0c17c1baae87')
})

test('highlights and positions of Folio 1.2 stay on their text, and new ones work there too', async () => {
  const result = await paper(page)
  const { source, blocks } = result
  const places = link(result)
  const text = (marks, list) => marks.map((m) => list[m.id].text.slice(m.start, m.end))
  const cut = source.find((b) => b.text.startsWith('quickly:'))
  const old = { id: cut.id, start: 0, end: 'quickly: a single camera'.length, color: 'green' }
  const index = playlist(source).findIndex((t) => t.id === cut.id)
  const before = { page: 1, index, anchor: cut.id, highlights: [old] }

  const view = places.show(before, false)
  assert.deepEqual(text(view.highlights, blocks), ['quickly: a single camera'])
  assert.equal(blocks[view.anchor].text, paragraphs[0])
  assert.match(playlist(blocks)[view.index].text, /^Night-time \(NT\)/)
  // Opening a paper does not change anything.
  const record = changeRecord(mergeRecords([]), null, before, 5)
  assert.equal(changeRecord(record, places.save(view, false), places.save(view, false)), record)
  assert.deepEqual(places.save(view, false).highlights, [old])

  // A highlight on the line that 1.2 skipped is saved as places that 1.2 knows.
  const added = { id: view.anchor, start: 0, end: 'Night-time (NT) camera-only'.length, color: 'pink' }
  const next = places.save({ ...view, highlights: [added, ...view.highlights] }, false, [old])
  assert.ok(next.highlights.includes(old))
  assert.equal(
    text(next.highlights.filter((m) => m.color === 'pink'), source).join(' '),
    'Night-time (NT) camera-only',
  )
  const reopened = places.show(next, false)
  assert.deepEqual(text(reopened.highlights, blocks), ['Night-time (NT) camera-only', 'quickly: a single camera'])

  // Removing the old one removes the range that 1.2 saved.
  const only = places.save({ ...view, highlights: [added] }, false, next.highlights)
  const final = changeRecord(changeRecord(record, before, next, 10), next, only, 20)
  assert.equal(final.marks.find((m) => m.id === old.id && m.start === 0 && m.end === old.end).color, null)
  assert.deepEqual(text(places.show(snapshot(final, result), false).highlights, blocks), [
    'Night-time (NT) camera-only',
  ])

  // Every sentence and paragraph is found again after a restart.
  for (const [i, track] of playlist(blocks).entries()) {
    const saved = places.save({ page: 1, index: i, anchor: track.id, highlights: [] }, false)
    const again = places.show(JSON.parse(JSON.stringify(saved)), false)
    assert.equal(again.index, i)
    assert.equal(again.anchor, track.id)
  }
})

test('the exact position survives a device with Folio 1.2', () => {
  const here = { version: 1, marks: [], progress: { index: 4, page: 2, anchor: 9, place: [30, 41, 7], at: 90 } }
  const passedOn = { version: 1, marks: [], progress: { index: 4, page: 2, anchor: 9, at: 90 } }
  for (const list of [
    [here, passedOn],
    [passedOn, here],
  ])
    assert.deepEqual(mergeRecords(list).progress, here.progress)
  // Newer progress wins, and values that are not places are dropped.
  const newer = { version: 1, marks: [], progress: { index: 5, page: 2, anchor: 9, place: 'abc', at: 91 } }
  assert.deepEqual(mergeRecords([here, newer]).progress, { index: 5, page: 2, anchor: 9, at: 91 })
})
