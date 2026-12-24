import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extract, playlist } from '../src/paper.js'
for (const file of process.argv.slice(2)) {
  const doc = await getDocument({
    url: file,
    disableFontFace: true,
    standardFontDataUrl: process.cwd() + '/node_modules/pdfjs-dist/standard_fonts/',
  }).promise
  const { blocks } = await extract(doc)
  const tracks = playlist(blocks, true)
  console.log(file, tracks.length, 'segments', tracks.at(-1)?.time, 'seconds')
  console.log(
    'Sections:',
    blocks
      .filter((b) => b.kind === 'heading')
      .map((b) => b.text)
      .join(' | '),
  )
  console.log(
    tracks
      .slice(0, 5)
      .map((t) => t.text)
      .join(' • '),
  )
  console.log(
    'Last:',
    tracks
      .slice(-3)
      .map((t) => t.text)
      .join(' • '),
  )
  if (process.env.ALL) for (const b of blocks) console.log(b.page, b.id, b.kind, b.text.slice(0, 120))
  await doc.destroy()
}
