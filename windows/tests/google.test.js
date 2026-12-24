// Google Drive without a synced folder, as Folio uses it on Ubuntu, against a Google in memory.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { GoogleLibrary, limited } from '../desktop/google.cjs'
import { FakeGoogle } from './google-fake.js'
import { mergeRecords, changeRecord } from '../src/records.js'

const typed = { clientId: '1-a.apps.googleusercontent.com', secret: 'GOCSPX-test', folder: 'Folio' }
const bytes = Buffer.from('%PDF-1.6\nPaper A')
const other = Buffer.from('%PDF-1.6\nPaper B')
const sha = (data) => createHash('sha256').update(data).digest('hex')
const key = sha(bytes)
const record = (index, at) =>
  changeRecord(mergeRecords([]), null, { index, anchor: 1, page: 2, highlights: [] }, at)
const visit = (address) =>
  new Promise((ok, no) =>
    http
      .get(address, (reply) => {
        let text = ''
        reply.on('data', (part) => (text += part)).on('end', () => ok([reply.statusCode, text]))
      })
      .on('error', no),
  )
async function setup(t) {
  const google = new FakeGoogle()
  globalThis.fetch = google.fetch
  const profile = await mkdtemp(join(tmpdir(), 'folio-google-'))
  const opened = [],
    told = []
  const start = async () => {
    const browse = async (address) => {
      opened.push(address)
      if (!opened.wait) await visit(google.consent(address))
    }
    const lib = new GoogleLibrary(profile, { browse, tell: (text) => told.push(text) })
    await lib.init()
    t.after(() => lib.close(0))
    const run = (action, params = {}) => lib.run(action, { scope: lib.status().scope, ...params })
    return { lib, run }
  }
  t.after(() => rm(profile, { force: true, recursive: true, maxRetries: 3 }))
  return { google, profile, opened, told, start, ...(await start()) }
}
const connect = async (lib, copy = false) => lib.adopt(await lib.signIn(typed), copy)
const names = async (run) => (await run('list')).files.map((file) => file.path)

test('The Google Drive code is the one of the iPhone app', { skip: !existsSync('../iphone') }, async () => {
  for (const [copy, original] of [
    ['desktop/google/google.js', 'src/google.js'],
    ['desktop/google/names.js', 'src/names.js'],
    ['tests/google-fake.js', 'tests/google-fake.js'],
  ])
    assert.equal(await readFile(copy, 'utf8'), await readFile('../iphone/' + original, 'utf8'), copy)
})

test('Signs in through an address on this computer and keeps the secret to itself', async (t) => {
  const { google, profile, opened, lib, start } = await setup(t)
  assert.equal(lib.status().connected, false)
  assert.deepEqual(lib.form(), { clientId: '', secret: false, folder: 'Folio' })
  await assert.rejects(lib.signIn({ ...typed, clientId: 'x' }), /Client ID/)
  // Another program cannot answer in place of Google, and the reader can change their mind.
  opened.wait = true
  const first = lib.signIn(typed)
  while (!opened.length) await new Promise((done) => setTimeout(done, 5))
  const back = new URL(google.consent(opened[0]))
  assert.equal(back.hostname, '127.0.0.1')
  assert.deepEqual(await visit(back.origin + '/auth.html?code=1&state=wrong'), [404, ''])
  assert.equal((await visit(back.origin + '/'))[0], 404)
  assert.equal(lib.asking.address, opened[0])
  lib.asking.cancel()
  assert.equal(await first, null)
  await assert.rejects(visit(back.href))
  // An empty field stands for the secret that was typed before.
  opened.wait = false
  assert.deepEqual(lib.form(), { clientId: typed.clientId, secret: true, folder: 'Folio' })
  const config = await lib.signIn({ ...typed, secret: '' })
  const status = await lib.adopt(config)
  assert.equal(status.root, 'My Drive/Folio')
  assert.equal(status.user, 'reader@example.com')
  assert.ok(status.connected && status.direct && !status.signedOut && !status.problem)
  const settings = await readFile(join(profile, 'library.json'), 'utf8')
  assert.ok(!/GOCSPX|1\/\/|ya29/.test(settings))
  if (process.platform !== 'win32') {
    assert.equal((await stat(join(profile, 'Google'))).mode & 0o777, 0o700)
    assert.equal((await stat(join(profile, 'Google', 'google.json'))).mode & 0o777, 0o600)
  }
  const again = await start()
  assert.deepEqual(again.lib.status(), status)
  assert.deepEqual(await again.run('list'), { folders: [], files: [] })
  // No browser is needed to choose the same folder once more.
  const count = opened.length
  assert.equal((await again.lib.signIn({ ...typed, secret: '' })).rootId, config.rootId)
  assert.equal(opened.length, count)
  // Google has withdrawn the sign-in.
  google.refresh.clear()
  google.access.clear()
  assert.equal((await again.run('list')).files.length, 0)
  assert.match(again.lib.status().problem, /Reconnect/)
  assert.ok(again.lib.status().signedOut)
  await connect(again.lib)
  assert.equal(opened.length, count + 1)
  assert.equal(again.lib.status().problem, '')
  assert.equal(again.lib.status().scope, status.scope)
})

test('Copies the local library once, with folders, highlights and progress', async (t) => {
  const { google, lib, run, profile } = await setup(t)
  const root = google.add('Folio', 'drive-root')
  const robots = google.add('robotics', root.id)
  google.add('Known.pdf', robots.id, { data: other })
  await run('create', { folder: '', name: 'Robotics' })
  await run('create', { folder: 'Robotics', name: 'Planning' })
  await run('import', { folder: 'Robotics/Planning', name: 'Graphs', bytes })
  await run('import', { folder: 'Robotics', name: 'My name', bytes: other })
  await run('publish', { key, state: record(5, 10) })
  await writeFile(join(profile, 'Papers', 'Broken.pdf'), 'not a PDF')
  const local = lib.status()
  const steps = []
  const config = await lib.signIn(typed)
  assert.equal(await lib.adopt(config, true, () => {}, async () => false), null)
  assert.deepEqual(lib.status(), local)
  const skipped = []
  await lib.adopt(config, true, (done, total) => steps.push([done, total]), async (missing) => {
    skipped.push(...missing.papers)
    return true
  })
  assert.deepEqual(skipped, ['Broken.pdf'])
  assert.deepEqual(steps, [0, 1, 2, 3].map((n) => [n, 4]))
  assert.deepEqual(await names(run), ['robotics/Known.pdf', 'robotics/Planning/Graphs.pdf'])
  assert.deepEqual((await run('states', { key })).map((state) => state.progress.index), [5])
  assert.equal(google.inside(google.path('Folio/_Folio/Reading/' + key).id).length, 1)
  assert.deepEqual(await run('read', { rel: 'robotics/Planning/Graphs.pdf' }), bytes)
  // The local library is still there after disconnecting.
  await lib.select(null)
  assert.deepEqual(lib.status(), local)
  assert.equal((await run('list')).files.length, 3)
  assert.equal(lib.form().secret, false)
})

test('Papers and progress without a connection are sent later, also after a restart', async (t) => {
  const { google, lib, run, told, start } = await setup(t)
  await connect(lib)
  await run('create', { folder: '', name: 'Lab' })
  assert.deepEqual((await run('list')).folders, ['Lab'])
  google.offline = true
  const add = (folder, data, was) => run('import', { folder, name: 'Birds.pdf', was, bytes: data })
  assert.equal(await add('Lab', bytes, '1234.5.pdf'), 'Lab/Birds.pdf')
  assert.equal(await add('Lab', bytes, '1234.5 (1).pdf'), 'Lab/Birds.pdf')
  assert.equal(await add('Lab', other, 'x.pdf'), 'Lab/Birds (2).pdf')
  await run('publish', { key, state: record(3, 20) })
  await run('publish', { key, state: record(4, 30) })
  const { files } = await run('list')
  assert.deepEqual(files.map((f) => [f.path, f.waiting]), [
    ['Lab/Birds (2).pdf', 'Waiting for upload'],
    ['Lab/Birds.pdf', 'Waiting for upload'],
  ])
  assert.deepEqual(await run('read', { rel: 'Lab/Birds (2).pdf' }), other)
  assert.equal((await run('states', { key }))[0].progress.index, 4)
  await assert.rejects(run('move', { rel: 'Lab/Birds.pdf', kind: 'file', folder: '', name: 'B.pdf' }), /not in Google/)
  await assert.rejects(run('create', { folder: '', name: 'New' }), /out of reach/)
  assert.equal(told.length, 1)
  assert.match(told[0], /out of reach.*saved on this computer/)
  await lib.close()
  assert.equal(lib.status().waiting, 3)

  const next = await start()
  assert.equal(next.lib.status().waiting, 3)
  assert.equal((await next.run('list')).files.length, 2)
  google.offline = false
  await next.run('list')
  assert.equal(next.lib.status().problem, '')
  await next.lib.close()
  assert.equal(next.lib.status().waiting, 0)
  assert.deepEqual((await next.run('list')).files.map((f) => [f.path, f.waiting]), [
    ['Lab/Birds (2).pdf', undefined],
    ['Lab/Birds.pdf', undefined],
  ])
  const lab = google.path('Folio/Lab')
  assert.deepEqual(google.inside(lab.id).map((f) => f.name), ['Birds.pdf', 'Birds (2).pdf'])
  const saved = google.inside(google.path('Folio/_Folio/Reading/' + key).id)
  assert.deepEqual(saved.map((f) => f.name), [next.lib.status().device + '.json'])
  assert.equal(JSON.parse(new TextDecoder().decode(saved[0].data)).progress.index, 4)
  // An opened paper needs no connection.
  google.offline = true
  assert.deepEqual(await next.run('read', { rel: 'Lab/Birds.pdf' }), bytes)
  await assert.rejects(next.run('read', { rel: 'Lab/Other.pdf' }), /out of reach/)
})

test('Tidying up spares a paper that is being added', async (t) => {
  const { google, lib, run } = await setup(t)
  await connect(lib)
  await run('list')
  google.offline = true
  let tidied
  const { savePDF } = lib
  lib.savePDF = async (...paper) => {
    await savePDF.apply(lib, paper)
    tidied = lib.clean([])
    await new Promise((done) => setTimeout(done, 100))
  }
  const rel = await run('import', { folder: '', name: 'New', bytes })
  await tidied
  assert.deepEqual(await run('read', { rel }), bytes)
  await lib.clean([])
  assert.deepEqual(await run('read', { rel }), bytes)
})

test('Works with equal names, renamed copies and changes of other devices', async (t) => {
  const { google, lib, run, told } = await setup(t)
  const root = google.add('Folio', 'drive-root')
  google.add('Graphs.pdf', root.id, { data: bytes })
  google.add('Graphs.pdf', root.id, { data: other })
  google.add('1234.56789v3.pdf', google.add('Lab', root.id).id, { data: bytes })
  await connect(lib)
  assert.deepEqual(await names(run), ['Graphs (1).pdf', 'Graphs.pdf', 'Lab/1234.56789v3.pdf'])
  assert.deepEqual(await run('read', { rel: 'Graphs (1).pdf' }), other)
  // A copy gets the title when it still has the name of the download.
  const add = (was) => run('import', { folder: 'Lab', name: 'Counting birds.pdf', was, bytes })
  assert.equal(await add('1234.56789v3.pdf'), 'Lab/Counting birds.pdf')
  await lib.send()
  assert.deepEqual(await names(run), ['Graphs (1).pdf', 'Graphs.pdf', 'Lab/Counting birds.pdf'])
  assert.equal(await add('again.pdf'), 'Lab/Counting birds.pdf')
  assert.equal(lib.status().waiting, 0)
  // Rename, move, and remove.
  const move = (rel, folder, name, kind) => run('move', { rel, folder, name, kind })
  assert.equal(await move('Graphs (1).pdf', 'Lab', 'Trees.pdf', 'file'), 'Lab/Trees.pdf')
  await assert.rejects(move('Graphs.pdf', 'Lab', 'trees.PDF', 'file'), /in use/)
  await assert.rejects(move('Graphs.pdf', '', 'Graphs', 'file'), /extension/)
  await assert.rejects(move('Lab', 'Lab', 'Loop'), /itself/)
  await assert.rejects(run('trash', { rel: 'Lab' }), /empty/)
  assert.equal(await move('Lab', '', 'Field'), 'Field')
  await run('trash', { rel: 'Field/Trees.pdf', kind: 'file' })
  await assert.rejects(run('read', { rel: 'Field/Trees.pdf' }), /unavailable/)
  assert.deepEqual(await names(run), ['Field/Counting birds.pdf', 'Graphs.pdf'])
  assert.equal(google.inside(google.path('Folio/_Folio/Trash').id).length, 1)
  assert.equal(lib.status().problem, '')
  // Another device removes the folder that a paper is on its way to.
  google.offline = true
  assert.equal(await run('import', { folder: 'Field', name: 'Late', bytes: other }), 'Field/Late.pdf')
  await lib.send()
  google.offline = false
  google.path('Folio/Field').trashed = true
  await lib.send()
  assert.deepEqual(await names(run), ['Graphs.pdf', 'Late.pdf'])
  // Reading data of another device.
  const home = await lib.drive.folder('_Folio/Reading/' + key)
  const data = (state) => new TextEncoder().encode(JSON.stringify(state))
  google.add('phone.json', home, { data: data(record(9, 50)), mimeType: 'application/json' })
  google.add('broken.json', home, { data: new Uint8Array([1]), mimeType: 'application/json' })
  assert.deepEqual((await run('states', { key })).map((state) => state.progress.index), [9])
  await assert.rejects(run('states', { key: '../x' }), /identifier/)
  await assert.rejects(run('publish', { key, state: { version: 2 } }), /reading data/)
  assert.equal(told.length, 1)
})

test('A network that never answers does not block Folio', async (t) => {
  const { google, lib, run, told } = await setup(t)
  google.add('Late.pdf', google.add('Folio', 'drive-root').id, { data: other })
  await connect(lib)
  await run('list')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let requests = 0
  globalThis.fetch = limited((_url, { signal }) => {
    requests++
    return new Promise((_ok, no) => signal.addEventListener('abort', () => no(Error())))
  })
  const until = async (check) => {
    const end = performance.now() + 5000
    while (!check() && performance.now() < end) await new Promise(setImmediate)
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
  }
  // The result after exactly this time without an answer to the first request.
  const after = async (start, ms) => {
    const before = requests
    let result
    start().then(
      (value) => (result = value ?? null),
      (e) => (result = e.message),
    )
    await until(() => requests > before)
    t.mock.timers.tick(ms - 1)
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
    assert.equal(result, undefined)
    t.mock.timers.tick(1)
    await until(() => result !== undefined)
    return result
  }
  assert.deepEqual(await after(() => run('states', { key }), 6000), [])
  assert.match(lib.status().problem, /out of reach/)
  assert.equal(told.length, 1)
  assert.match(await after(() => run('read', { rel: 'Late.pdf' }), 10000), /out of reach/)
  assert.match(await after(() => run('create', { folder: '', name: 'New' }), 60000), /out of reach/)
  await run('publish', { key, state: record(1, 5) })
  await after(() => lib.send(), 60000)
  globalThis.fetch = google.fetch
  t.mock.timers.reset()
  await lib.send()
  assert.equal(lib.status().waiting, 0)
  assert.equal(lib.status().problem, '')
})

test('A full Google Drive is reported and does not stop the rest', async (t) => {
  const { google, lib, run, told } = await setup(t)
  await connect(lib)
  await run('list')
  google.failures.push({
    test: (method, path) => method === 'POST' && path.startsWith('/upload/'),
    status: 403,
    reason: 'storageQuotaExceeded',
  })
  await run('import', { folder: '', name: 'Large', bytes })
  await run('import', { folder: '', name: 'Small', bytes: other })
  await lib.send()
  assert.deepEqual((await run('list')).files.map((f) => [f.path, f.waiting]), [
    ['Large.pdf', 'Google Drive is full.'],
    ['Small.pdf', undefined],
  ])
  assert.deepEqual(told, ['“Large” is not in Google Drive yet. Google Drive is full.'])
  assert.equal(lib.status().waiting, 1)
  // After disconnecting, only what Google Drive does not have stays on this computer.
  const { scope } = lib.status()
  const { home } = lib
  await lib.select(null)
  assert.deepEqual((await readdir(join(home, 'files'))).length, 1)
  await assert.rejects(run('list', { scope }), /changed/)
  await connect(lib)
  lib.uploads[0].again = 0
  await lib.send()
  assert.deepEqual(await names(run), ['Large.pdf', 'Small.pdf'])
  assert.equal(lib.status().waiting, 0)
})
