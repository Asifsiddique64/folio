import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { FakeGoogle } from './google-fake.js'

const kept = new Map()
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => kept.set(key, String(value)),
}
globalThis.location = { origin: 'https://folio.example' }
const { address, begin, finish, connect, pending, signedIn, forget, GoogleDrive } =
  await import('../src/google.js')
const { read, save } = await import('../src/storage.js')

let google
const typed = { clientId: '1-a.apps.googleusercontent.com', secret: 'GOCSPX-test', folder: 'Folio' }
const pdf = (words, size = 0) => {
  const data = new TextEncoder().encode('%PDF-1.4 ' + words)
  return new Blob([data, new Uint8Array(size)], { type: 'application/pdf' })
}
const record = (at) => ({ version: 1, progress: { index: at, page: 1, anchor: 0, at }, marks: [] })
const count = (text) => google.log.filter((line) => line.includes(text)).length
async function open(values = typed) {
  const url = await begin(values)
  const config = await finish(new URL(google.consent(url)).search)
  return new GoogleDrive(config)
}
beforeEach(() => {
  kept.clear()
  google = new FakeGoogle()
  globalThis.fetch = google.fetch
})

test('signs in with the reader’s own client and finds or creates the folder', async () => {
  const documents = google.add('Documents', 'drive-root')
  const url = new URL(await begin({ ...typed, folder: 'My Drive/documents' }))
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(url.searchParams.get('redirect_uri'), 'https://folio.example/auth.html')
  assert.ok(!url.href.includes(typed.secret))
  assert.ok(!url.href.includes(pending().verifier))
  const answer = new URL(google.consent(url.href)).search
  const config = await finish(answer)
  assert.equal(config.folder, 'documents/Folio')
  assert.equal(config.username, 'reader@example.com')
  assert.equal(google.files.get(config.rootId).name, 'Folio')
  assert.deepEqual(google.files.get(config.rootId).parents, [documents.id])
  assert.ok(!JSON.stringify(config).includes(typed.secret))
  assert.equal(pending(), null)
  await assert.rejects(finish(answer), /another sign-in/)
  // The same folder is used the next time, also with a different spelling.
  const again = await connect('Documents/folio', signedIn(typed))
  assert.equal(again.rootId, config.rootId)
  await forget()
  assert.equal(signedIn(typed), undefined)
})

test('the answer can go to another address, as on Android', async () => {
  const back = 'http://127.0.0.1:40123/auth.html'
  const url = await begin({ ...typed, back })
  assert.equal(new URL(url).searchParams.get('redirect_uri'), back)
  assert.equal(address(pending()), url)
  assert.equal((await finish(new URL(google.consent(url)).search)).folder, 'Folio')
  // A sign-in that Folio 1.5.0 started has no such address.
  const { back: _, ...asked } = (await begin(typed), pending())
  assert.equal(new URL(address(asked)).searchParams.get('redirect_uri'), 'https://folio.example/auth.html')
})

test('explains what is missing in the Google setup and keeps what was typed', async () => {
  const url = await begin(typed)
  await assert.rejects(finish('?state=other&code=1'), /another sign-in/)
  await assert.rejects(
    finish(new URL(google.consent(url, { error: 'access_denied' })).search),
    /cancelled/,
  )
  assert.equal(pending().clientId, typed.clientId)
  await assert.rejects(open({ ...typed, secret: '' }), /client secret/)
  await assert.rejects(open({ ...typed, secret: 'wrong' }), /Client ID and secret/)
  await assert.rejects(begin({ ...typed, folder: 'a:b' }), /valid folder/)
  google.scope = 'openid'
  await assert.rejects(open(), /Allow access/)
  google.scope = null
  google.enabled = false
  await assert.rejects(open(), /Enable the Google Drive API/)
  // Signing in again is not necessary after enabling it.
  google.enabled = true
  const config = await connect('Folio', signedIn(typed))
  assert.equal((await new GoogleDrive(config).list()).files.length, 0)
})

test('lists nested folders in few requests and hides what Folio cannot use', async () => {
  google.pageSize = 2
  const root = google.add('Folio', 'drive-root')
  const data = new Uint8Array([1])
  const topics = ['Vision', 'Speech', 'Vision'].map((name) => google.add(name, root.id))
  for (const { id } of topics) google.add('Sub', id)
  google.add('Paper 10.pdf', topics[0].id, { data })
  google.add('Paper 9.pdf', topics[0].id, { data })
  google.add('Second.PDF', topics[2].id, { data })
  google.add('a/b.pdf', google.add('x/y', root.id).id, { data })
  google.add('Notes.docx', root.id, { data, mimeType: 'application/msword' })
  google.add('Draft.pdf', root.id, { mimeType: 'application/vnd.google-apps.document' })
  google.add('Link.pdf', root.id, { mimeType: 'application/vnd.google-apps.shortcut' })
  google.add('Old.pdf', root.id, { data, trashed: true })
  google.add('In the bin.pdf', google.add('Bin', root.id, { trashed: true }).id, { data })
  google.add('state.pdf', google.add('_Folio', root.id).id, { data })
  const drive = await open()
  google.log.length = 0
  const { folders, files } = await drive.list()
  assert.deepEqual(Object.keys(folders).sort(), ['', 'Speech', 'Speech/Sub', 'Vision', 'Vision/Sub', 'x_y'])
  assert.equal(folders.Vision, topics[0].id)
  assert.deepEqual(
    files.map((f) => f.dir + ': ' + f.name),
    ['x_y: a_b.pdf', 'Vision: Paper 9.pdf', 'Vision: Paper 10.pdf', 'Vision: Second.PDF'],
  )
  google.pageSize = 1000
  google.log.length = 0
  await drive.list()
  assert.equal(google.log.length, 4)
  google.files.get(root.id).trashed = true
  await assert.rejects(drive.list(), /no longer in Google Drive/)
})

test('creates, renames, moves and removes without overwriting anything', async () => {
  const drive = await open()
  const { rootId } = drive.config
  const vision = await drive.create(rootId, 'Vision')
  await assert.rejects(drive.create(rootId, 'vision'), /already in use/)
  await assert.rejects(drive.create(rootId, '_Folio'), /valid folder/)
  await drive.list()
  const first = await drive.upload('', "Ann's paper.pdf", pdf('one'))
  const other = await drive.upload('', "ann's PAPER.pdf", pdf('three'))
  assert.equal(other.name, "ann's PAPER (2).pdf")
  await drive.trash(other.id, other.etag)
  const second = await drive.upload('Vision', "Ann's paper.pdf", pdf('two'))
  await assert.rejects(drive.move(second.id, rootId, second.name, second.etag), /already in use/)
  await assert.rejects(drive.move(first.id, rootId, 'New.pdf', 'old'), /changed on another device/)
  await drive.move(first.id, vision.id, 'New.pdf', first.etag)
  const { files } = await drive.list()
  assert.deepEqual(
    files.map((f) => [f.dir, f.name, f.etag]),
    [
      ['Vision', "Ann's paper.pdf", second.etag],
      ['Vision', 'New.pdf', first.etag],
    ],
  )
  await drive.trash(second.id, second.etag)
  assert.equal((await drive.list()).files.length, 1)
  for (const { id } of [second, other]) {
    const [bucket] = google.files.get(id).parents
    assert.equal(google.path('Folio/_Folio/Trash').id, google.files.get(bucket).parents[0])
  }
  google.files.get(first.id).trashed = true
  await assert.rejects(drive.move(first.id, rootId, 'New.pdf', first.etag), /moved or is unavailable/)
})

test('a PDF that is in the folder already is used and gets the title of the paper', async () => {
  const drive = await open()
  const { rootId } = drive.config
  const title = 'Counting birds.pdf'
  const names = () => google.inside(rootId).map((f) => f.name)
  await drive.list()
  const first = google.add('1234.56789v3.pdf', rootId, { data: await pdf('one').arrayBuffer() })
  const added = await drive.upload('', title, pdf('one'), '1234.56789V3.pdf')
  assert.deepEqual([added.id, added.name], [first.id, title])
  assert.equal(added.etag, (await drive.list()).files[0].etag)
  // The same PDF from another download, another version of the paper, and the first one again.
  assert.equal((await drive.upload('', title, pdf('one'), 'x.pdf')).id, first.id)
  assert.equal((await drive.upload('', title, pdf('two'), 'y.pdf')).name, 'Counting birds (2).pdf')
  assert.equal((await drive.upload('', title, pdf('one'), title)).id, first.id)
  assert.deepEqual(names(), [title, 'Counting birds (2).pdf'])
  // A name that was chosen in the library stays, also next to a copy with the old file name.
  await drive.move(first.id, rootId, 'My birds.pdf', added.etag)
  google.add('1234.56789v3.pdf', rootId, { data: await pdf('one').arrayBuffer(), createdTime: '2020' })
  const again = await drive.upload('', title, pdf('one'), '1234.56789v3.pdf')
  assert.deepEqual([again.id, again.name], [first.id, 'My birds.pdf'])
  assert.equal(names().length, 3)
  // A copy that cannot be read is left alone.
  google.files.delete(google.path('Folio/1234.56789v3.pdf').id)
  const lost = (method, path) => method === 'GET' && path.endsWith(first.id)
  google.failures.push({ test: lost, status: 404, reason: 'notFound' })
  assert.equal((await drive.upload('', title, pdf('one'), 'z.pdf')).name, title)
})

test('uploads and downloads small and large PDFs unchanged', async () => {
  const drive = await open()
  await drive.list()
  for (const [name, size] of [
    ['Small.pdf', 0],
    ['Large.pdf', 5400000],
  ]) {
    const blob = pdf(name, size)
    const { id } = await drive.upload('', name, blob)
    assert.deepEqual(Buffer.from(await drive.bytes(id)), Buffer.from(await blob.arrayBuffer()))
  }
  assert.equal(google.sessions.size, 1)
  await assert.rejects(drive.upload('Missing', 'Small.pdf', pdf('')), /moved or is unavailable/)
})

test('reads the data of all devices, also from folders that exist twice', async () => {
  const drive = await open()
  assert.deepEqual(await drive.states('k1'), [])
  await Promise.all([drive.publish('k1', record(5)), drive.publish('k2', record(6))])
  const [folio, ...more] = google.inside(drive.config.rootId)
  assert.equal(folio.name, '_Folio')
  assert.equal(more.length, 0)
  const reading = google.path('Folio/_Folio/Reading')
  assert.equal(google.inside(reading.id).length, 2)
  const json = (value) => new TextEncoder().encode(JSON.stringify(value))
  const mimeType = 'application/json'
  google.add('pc.json', google.path('Folio/_Folio/Reading/k1').id, { data: json(record(7)), mimeType })
  // A PC without a connection made the same folders.
  const offline = google.add('k1', google.add('Reading', folio.id).id)
  google.add('laptop.json', offline.id, { data: json(record(8)), mimeType })
  google.add('broken.json', offline.id, { data: new Uint8Array([1]), mimeType })
  const other = new GoogleDrive(drive.config)
  const times = async () => (await other.states('k1')).map((r) => r.progress.at).sort()
  assert.deepEqual(await times(), [5, 7, 8])
  google.log.length = 0
  await drive.publish('k1', record(9))
  assert.deepEqual(await times(), [7, 8, 9])
  // One update, one list and one download.
  assert.equal(google.log.length, 3)
  assert.equal([...google.files.values()].filter((f) => f.name === read('phone-id') + '.json').length, 2)
})

test('writes the reading data again after another device removed its folder', async () => {
  const drive = await open()
  await drive.publish('k1', record(5))
  google.path('Folio/_Folio').trashed = true
  await drive.publish('k1', record(6))
  assert.equal((await drive.states('k1'))[0].progress.at, 6)
  const old = google.path('Folio/_Folio')
  for (const [id, file] of google.files)
    if (file === old || file.parents?.includes(old.id) || google.binned(file)) google.files.delete(id)
  await drive.publish('k1', record(7))
  assert.equal((await drive.states('k1'))[0].progress.at, 7)
})

test('renews the access once and asks to sign in only when Google withdrew it', async () => {
  const drive = await open()
  const expire = () => save('google', { ...read('google'), expires: 0 })
  const before = google.access.size
  expire()
  await Promise.all([drive.list(), drive.states('k1'), drive.list()])
  assert.equal(google.access.size, before + 1)
  google.access.clear()
  await drive.list()
  assert.equal(google.access.size, 1)
  expire()
  google.offline = true
  await assert.rejects(drive.list(), /out of reach/)
  google.offline = false
  await drive.list()
  // Disconnecting while the access is being renewed must not bring the sign-in back.
  expire()
  const renewing = drive.list().catch(() => {})
  await forget()
  await renewing
  assert.equal(read('google', null), null)
  const next = await open()
  google.refresh.clear()
  expire()
  await assert.rejects(next.list(), /Reconnect Google Drive/)
  google.log.length = 0
  await assert.rejects(next.list(), /Reconnect Google Drive/)
  assert.equal(google.log.length, 0)
  assert.equal(signedIn(typed), undefined)
})

test('waits when Google is busy but never sends a new file twice', async () => {
  const drive = await open()
  await drive.list()
  google.failures.push({ test: (m) => m === 'GET', status: 403, reason: 'userRateLimitExceeded' })
  await drive.list()
  google.failures.push({ test: (m) => m === 'POST', status: 500, reason: 'backendError' })
  await assert.rejects(drive.create(drive.config.rootId, 'Vision'), /could not complete/)
  assert.equal(count('POST files'), 2)
  google.failures.push({ test: (m) => m === 'POST', status: 403, reason: 'storageQuotaExceeded' })
  await assert.rejects(drive.upload('', 'Paper.pdf', pdf('')), /is full/)
})
