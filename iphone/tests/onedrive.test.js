import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const kept = new Map()
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => kept.set(key, String(value)),
}
globalThis.location = { origin: 'https://folio.example' }
const { Drive } = await import('../src/drive.js')

// The parts of Microsoft Graph that adding a PDF uses.
let files, log
const pdf = (words) => new Blob(['%PDF-1.4 ' + words], { type: 'application/pdf' })
const add = async (name, parent, words) => {
  const id = 'f' + files.length
  const file = { id, name, parent, eTag: id + '-1', file: {}, data: await pdf(words).arrayBuffer() }
  files.push(file)
  return file
}
const info = ({ data, parent, ...item }) => ({ ...item, size: data?.byteLength })
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
async function graph(url, { method = 'GET', body } = {}) {
  const { hostname, pathname } = new URL(url)
  const path = decodeURIComponent(pathname).replace('/v1.0/me/drive/items/', '')
  const file = files.find((f) => f.id === path.split(/[/:]/)[0])
  if (hostname === 'download.example') return new Response(files.find((f) => '/' + f.id === pathname).data)
  log.push(method + ' ' + path)
  if (method === 'PATCH') {
    const { name } = JSON.parse(body)
    if (files.some((f) => f !== file && f.parent === file.parent && f.name === name)) return reply({}, 409)
    return reply(info(Object.assign(file, { name, eTag: file.eTag + '+' })))
  }
  if (method === 'PUT') {
    const [parent, name] = path.replace(':/content', '').split(':/')
    const folder = name.includes('/') ? files.find((f) => f.name === name.split('/')[0]).id : parent
    const made = await add(name.split('/').at(-1), folder, '')
    made.data = await body.arrayBuffer()
    return reply(info(made))
  }
  if (path.endsWith('/children')) return reply({ value: files.filter((f) => f.parent === file.id).map(info) })
  const [, rel] = path.split(':/')
  const found = rel ? files.find((f) => f.parent === file.id && f.name === rel) : file
  if (!found) return reply({}, 404)
  return reply({ ...info(found), '@microsoft.graph.downloadUrl': 'https://download.example/' + found.id })
}
const open = () => new Drive({ user: 'u', rootId: 'root', folder: 'Folio' }, async () => 'token')
beforeEach(() => {
  kept.clear()
  log = []
  files = [
    { id: 'root', name: 'Folio', folder: {} },
    { id: 'lab', name: 'Lab', parent: 'root', folder: {} },
  ]
  globalThis.fetch = graph
})

test('a PDF gets the title of the paper in OneDrive, and one that is there already as well', async () => {
  const drive = open()
  const title = 'Counting birds.pdf'
  const names = (parent) => files.filter((f) => f.parent === parent && f.file).map((f) => f.name)
  const old = await add('1234.56789v3.pdf', 'root', 'one')
  const renamed = await drive.upload('', title, pdf('one'), '1234.56789v3.pdf')
  assert.deepEqual(renamed, { id: old.id, name: title, etag: old.eTag })
  assert.ok(!log.some((line) => line.startsWith('PUT')))
  assert.equal((await drive.upload('', title, pdf('one'), 'x.pdf')).id, old.id)
  assert.equal((await drive.upload('', title, pdf('two'), 'y.pdf')).name, 'Counting birds (2).pdf')
  const inside = await drive.upload('Lab', title, pdf('one'), 'x.pdf')
  assert.equal(inside.name, title)
  assert.deepEqual(Buffer.from(await drive.bytes(inside.id)), Buffer.from(await pdf('one').arrayBuffer()))
  assert.deepEqual(names('root'), [title, 'Counting birds (2).pdf'])
  assert.deepEqual(names('lab'), [title])
  await assert.rejects(drive.upload('Missing', title, pdf('one')), /moved or is unavailable/)
  await assert.rejects(drive.upload('', 'a:b.pdf', pdf('one')), /valid folder or file name/)
})
