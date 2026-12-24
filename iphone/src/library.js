import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerURL from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { extract } from './paper'
import { link } from './places'
import { findTitle } from './titles.js'
import { read } from './storage.js'
export { read, save } from './storage.js'
GlobalWorkerOptions.workerSrc = workerURL

let db
async function store(op, key, file) {
  db ??= new Promise((ok, no) => {
    const request = indexedDB.open('folio-papers', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onerror = () => no(request.error)
    request.onsuccess = () => ok(request.result)
  })
  const connection = await db
  return new Promise((ok, no) => {
    const tx = connection.transaction('files', op === 'get' ? 'readonly' : 'readwrite')
    const files = tx.objectStore('files')
    const request = op === 'put' ? files.put(file, key) : files[op](key)
    tx.oncomplete = () => ok(request.result)
    tx.onabort = () => no(tx.error)
  })
}
export const pdfBytes = (key) => store('get', key)
export const sample = { key: 'sample', name: 'The Cultural Evolution of Humpback Whale Song', pages: 3 }
export async function remove(key) {
  await store('delete', key)
  localStorage.removeItem('folio:' + key)
}
const openPDF = (data) =>
  getDocument({
    data,
    standardFontDataUrl: location.origin + '/vendor/standard_fonts/',
    wasmUrl: location.origin + '/vendor/wasm/',
    cMapUrl: location.origin + '/vendor/cmaps/',
    cMapPacked: true,
    isEvalSupported: false,
    enableXfa: false,
  })
// The title of a PDF before it is added. A locked or damaged PDF has none.
export async function titleOf(file) {
  const task = openPDF(await file.arrayBuffer())
  try {
    return await findTitle(await task.promise)
  } catch {
    return ''
  } finally {
    await task.destroy()
  }
}
export async function loadPaper(input, report) {
  const isFile = input instanceof File
  const sampleFile = input.key === 'sample'
  let file
  if (sampleFile) {
    const response = await fetch('/sample.pdf')
    if (!response.ok) throw Error('Sample unavailable. Please reconnect and try again.')
    file = await response.blob()
  } else file = isFile ? input : await store('get', input.key)
  if (!file) throw Error('This PDF is no longer stored here. Open the original PDF to restore it.')
  const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer()
  const key = isFile
    ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (n) =>
        n.toString(16).padStart(2, '0'),
      ).join('')
    : input.key
  const task = openPDF(data)
  let doc, parsed
  try {
    doc = await task.promise
    parsed = await extract(doc, report)
  } catch (e) {
    await task.destroy()
    throw Error(
      e.name === 'PasswordException'
        ? 'This PDF is locked. Open a copy without a password.'
        : 'Could not open this PDF. Try another file or a fresh download.',
    )
  }
  const title = await findTitle(doc).catch(() => '')
  const name = title || file.name?.replace(/\.pdf$/i, '') || input.name || 'Paper'
  const info = { key, name, pages: doc.numPages }
  let saved = true
  if (isFile) {
    // WebKit can reject File/Blob values in a private browsing session.
    try {
      await store('put', key, await file.arrayBuffer())
    } catch {
      saved = false
    }
  }
  const highlights = []
  if (sampleFile) {
    const b = parsed.source.find((b) => b.kind === 'body')
    if (b) highlights.push({ id: b.id, start: 0, end: b.text.indexOf('.') + 1, color: 'yellow' })
  }
  const places = link(parsed)
  const state = read(key, { highlights, index: 0, page: 1, anchor: 0 })
  const shown = places.show(state, read('settings', {}).figures)
  return { ...parsed, title, places, doc, info, saved, state: shown }
}
