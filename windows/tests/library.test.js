import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { mkdtemp, mkdir, rm, readFile, writeFile, readdir, symlink, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Library } from '../desktop/library.cjs'
import { mergeRecords, changeRecord, snapshot } from '../src/records.js'

const bytes = Buffer.from('%PDF-1.6\nPaper A')
const key = createHash('sha256').update(bytes).digest('hex')
const other = Buffer.from('%PDF-1.6\nPaper B')
const position = { index: 2, anchor: 1, page: 2, highlights: [] }
const green = { id: 1, start: 2, end: 7, color: 'green' }
const pink = { id: 0, start: 1, end: 5, color: 'pink' }
const paper = { pages: [{}, {}], blocks: [{ text: 'First line' }, { text: 'Second line' }] }
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'folio-library-'))
  t.after(() => rm(root, { force: true, recursive: true, maxRetries: 3 }))
  const cloud = join(root, 'OneDrive')
  const profile = join(root, 'Profile')
  await mkdir(profile)
  await mkdir(cloud)
  const lib = new Library(profile)
  await lib.init()
  const run = (action, params = {}) => lib.run(action, { scope: lib.status().scope, ...params })
  return { cloud, lib, run, profile }
}
test('Merges independent edits, recolors, progress and deletions regardless of arrival order', () => {
  const base = changeRecord(mergeRecords([]), null, { ...position, highlights: [green] }, 10)
  const before = snapshot(base, paper)
  const laptop = changeRecord(base, before, { ...position, highlights: [green, pink], index: 5 }, 15)
  const desktop = changeRecord(base, before, position, 18)
  const combined = mergeRecords([desktop, laptop, base])
  assert.deepEqual(mergeRecords([base, laptop, desktop, combined]), combined)
  assert.deepEqual(snapshot(combined, paper), { ...position, index: 5, highlights: [pink] })
  const recolor = changeRecord(
    base,
    before,
    { ...position, highlights: [{ ...green, color: 'blue' }] },
    20,
  )
  assert.equal(snapshot(mergeRecords([recolor, combined]), paper).highlights[1].color, 'blue')
})
test('Local copy keeps subfolders, protects collisions, can be repeated, and disconnect preserves both libraries', async (t) => {
  const { cloud, lib, run, profile } = await setup(t)
  const local = lib.status()
  const folder = await run('create', { folder: '', name: 'Papers' })
  const name = 'Graphs.pdf'
  await run('import', { folder, name, bytes })
  const state = changeRecord(mergeRecords([]), null, { ...position, highlights: [green] }, 12)
  await run('publish', { key, state })
  const dest = join(cloud, 'Folio', folder)
  await mkdir(dest, { recursive: true })
  await writeFile(join(dest, name), other)
  const info = await lib.connect(cloud, true)
  await assert.rejects(run('publish', { key, state, scope: local.scope }), /changed/)
  assert.deepEqual(await readFile(join(dest, name)), other)
  assert.deepEqual(await readFile(join(dest, 'Graphs (2).pdf')), bytes)
  assert.deepEqual(await run('states', { key }), [state])
  const restart = new Library(profile)
  await restart.init()
  assert.deepEqual(restart.status(), info)
  await lib.select(null)
  assert.deepEqual(lib.status(), local)
  await lib.connect(info.root, true)
  assert.equal((await run('list')).files.length, 2)
  assert.equal((await run('states', { key })).length, 1)
  await rename(info.root, info.root + '-unavailable')
  await assert.rejects(run('list'), /unavailable/)
  await lib.select(null)
  assert.deepEqual(await run('read', { rel: 'Papers/Graphs.pdf' }), bytes)
})
test('Edits use real paths, prevent cycles, protect existing files and keep a recoverable trash', async (t) => {
  const { lib, run } = await setup(t)
  const root = lib.status().root
  await run('create', { folder: '', name: 'Lab' })
  const folder = await run('create', { folder: 'Lab', name: 'Study' })
  const rel = await run('import', { folder, name: 'Handout.pdf', bytes })
  assert.equal(
    await run('import', { folder: '', name: 'Handout.pdf', source: join(root, rel), bytes }),
    rel,
  )
  await assert.rejects(run('trash', { rel: folder }), /empty/)
  await assert.rejects(run('move', { rel: 'Lab', folder, name: 'Loop' }), /itself/)
  await run('import', { folder: 'Lab', name: 'Other.pdf', bytes: other })
  await assert.rejects(run('move', { rel, kind: 'file', folder: 'Lab', name: 'Other.pdf' }), /in use/)
  const next = await run('move', { rel, kind: 'file', folder: 'Lab', name: 'Part I.pdf' })
  await run('trash', { rel: next, kind: 'file' })
  await run('trash', { rel: folder })
  const listing = await run('list')
  assert.deepEqual(listing.folders, ['Lab'])
  assert.equal(listing.files[0].path, 'Lab/Other.pdf')
  assert.equal(listing.files.length, 1)
  const deleted = join(root, '_Folio', 'Trash')
  assert.equal((await readdir(deleted)).length, 2)
})
test('A PDF gets the title of the paper, and a copy that still has its old file name as well', async (t) => {
  const { lib, run } = await setup(t)
  const root = lib.status().root
  const files = async () => (await run('list')).files.map((f) => f.path)
  const add = (folder, data, was, source) =>
    run('import', { folder, name: 'Counting birds - A survey', was, source, bytes: data })
  // Folio 1.4 used the name of the file.
  await run('import', { folder: '', name: '1234.56789v3.pdf', bytes })
  assert.equal(await add('', bytes, '1234.56789V3.pdf'), 'Counting birds - A survey.pdf')
  assert.deepEqual(await files(), ['Counting birds - A survey.pdf'])
  // Once more, from another download.
  assert.equal(await add('', bytes, '1234.56789v3 (1).pdf'), 'Counting birds - A survey.pdf')
  // Another version of the paper.
  assert.equal(await add('', other, 'survey.pdf'), 'Counting birds - A survey (2).pdf')
  assert.equal((await files()).length, 2)
  // A name that was chosen in the library stays, and each folder can have a copy.
  await run('create', { folder: '', name: 'Lab' })
  assert.equal(await add('Lab', bytes, 'x.pdf'), 'Lab/Counting birds - A survey.pdf')
  await run('move', { rel: 'Lab/Counting birds - A survey.pdf', kind: 'file', folder: 'Lab', name: 'My birds.pdf' })
  assert.equal(await add('Lab', bytes, '1234.56789v3.pdf'), 'Lab/My birds.pdf')
  assert.equal(await add('', bytes, 'My birds.pdf', join(root, 'Lab', 'My birds.pdf')), 'Lab/My birds.pdf')
  assert.equal((await files()).length, 3)
  assert.deepEqual(await run('read', { rel: 'Lab/My birds.pdf' }), bytes)
  // A long title from the reader is not cut again.
  const long = 'A very long title '.repeat(8) + 'end'
  assert.equal(await run('import', { folder: 'Lab', name: long, was: 'b.pdf', bytes: other }), 'Lab/' + long + '.pdf')
})
test('Invalid names, escaping paths and linked directories are excluded', async (t) => {
  const { lib, run, cloud } = await setup(t)
  for (const name of ['..', '../Other', 'X:\\', 'a/b', '_Folio', 'NUL', 'a.', ''])
    await assert.rejects(run('create', { folder: '', name }))
  await assert.rejects(run('read', { rel: '../user.pdf' }))
  await assert.rejects(run('import', { folder: '', bytes: Buffer.from('bad'), name: 'Other.pdf' }))
  await assert.rejects(run('states', { key: '../test' }))
  await assert.rejects(lib.connect(lib.status().root, false))
  await symlink(cloud, join(lib.status().root, 'Outside'), 'junction')
  await assert.rejects(run('import', { folder: 'Outside', name: 'file.pdf', bytes }))
  assert.deepEqual(await readdir(cloud), [])
  assert.deepEqual((await run('list')).folders, [])
})

// A paper with the reading data of two devices in a OneDrive library, and an empty Google Drive.
async function connected(t) {
  const made = await setup(t)
  const { cloud, lib, run } = made
  const google = join(cloud, '..', 'My Drive')
  await mkdir(google)
  await lib.connect(cloud, false, 'OneDrive')
  await run('create', { folder: '', name: 'Vision' })
  await run('create', { folder: 'Vision', name: 'Empty' })
  const long = 'A title that is longer than Folio makes names, '.repeat(4) + 'v2.PDF'
  await writeFile(join(cloud, 'Folio', 'Vision', long), bytes)
  await run('import', { folder: '', name: 'Other', bytes: other })
  const state = (at) =>
    changeRecord(mergeRecords([]), null, { ...position, index: at, highlights: [green] }, at)
  await run('publish', { key, state: state(5) })
  await writeFile(join(cloud, 'Folio', '_Folio', 'Reading', key, 'phone.json'), JSON.stringify(state(9)))
  return { ...made, google, long, state }
}
const times = (states) => states.map((s) => s.progress.at).sort((a, b) => a - b)
const everything = async (dir) => {
  const names = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
  const read = async (f) => [join(f.parentPath, f.name), await readFile(join(f.parentPath, f.name), 'hex')]
  return Object.fromEntries(await Promise.all(names.map(read)))
}
test('Switching to Google Drive copies the connected library and leaves OneDrive alone', async (t) => {
  const { cloud, google, lib, run, long } = await connected(t)
  const before = await everything(cloud)
  await assert.rejects(lib.connect(cloud, true, 'OneDrive'), /open now/)
  await assert.rejects(lib.connect(join(cloud, 'Folio', 'Vision'), true, 'Google Drive'), /open now/)
  assert.equal(lib.status().service, 'OneDrive')
  const steps = []
  const info = await lib.connect(google, true, 'Google Drive', (...step) => steps.push(step))
  assert.equal(info.service, 'Google Drive')
  assert.equal(info.root, join(google, 'Folio'))
  assert.deepEqual(steps, [
    [0, 2],
    [1, 2],
  ])
  const { folders, files } = await run('list')
  assert.deepEqual(folders, ['Vision', 'Vision/Empty'])
  assert.deepEqual(
    files.map((f) => f.path.toLowerCase()).sort(),
    ['other.pdf', 'vision/' + long.toLowerCase()],
  )
  assert.deepEqual(times(await run('states', { key })), [5, 9])
  assert.deepEqual(await everything(cloud), before)
  // Again, after more reading on the old side
  await lib.select(null)
  await lib.connect(cloud, false, 'OneDrive')
  await lib.connect(google, true, 'Google Drive')
  assert.equal((await run('list')).files.length, 2)
  assert.equal((await run('states', { key })).length, 2)
})
test('Files that OneDrive cannot open are reported before the library changes', async (t) => {
  const { cloud, google, lib, run } = await connected(t)
  await writeFile(join(cloud, 'Folio', 'Vision', 'Online only.pdf'), 'placeholder')
  const data = await fs.open(join(cloud, 'Folio', '_Folio', 'Reading', key, 'laptop.json'), 'w')
  await data.truncate(17 * 1024 * 1024)
  await data.close()
  let seen
  const stay = await lib.connect(google, true, 'Google Drive', undefined, async (skipped) => {
    seen = skipped
    return false
  })
  assert.deepEqual(seen, { papers: ['Vision/Online only.pdf'], states: 1 })
  assert.equal(stay, null)
  assert.equal(lib.status().service, 'OneDrive')
  const stop = () => {
    throw Error('stopped')
  }
  await assert.rejects(lib.connect(google, true, 'Google Drive', stop), /stopped/)
  assert.equal(lib.status().service, 'OneDrive')
  await lib.connect(google, true, 'Google Drive')
  assert.equal((await run('list')).files.length, 2)
  assert.deepEqual(times(await run('states', { key })), [5, 9])
  // A library that is gone cannot be copied, but another one can still be used.
  await rename(join(google, 'Folio'), join(google, 'Moved'))
  await assert.rejects(lib.connect(cloud, true, 'OneDrive'), /unavailable. Check Google Drive/)
  assert.equal((await lib.connect(cloud, false, 'OneDrive')).service, 'OneDrive')
})
test('Google Drive keeps one file per device and may show a folder twice', async (t) => {
  const { google, lib, run, state } = await connected(t)
  // Its disk does not support every way to look up a path.
  t.mock.method(fs, 'realpath', async () => {
    throw Object.assign(Error('EISDIR'), { code: 'EISDIR' })
  })
  await lib.connect(google, false, 'Google Drive')
  const root = join(google, 'Folio')
  assert.equal(lib.status().root, root)
  await run('publish', { key, state: state(20) })
  const own = join(root, '_Folio', 'Reading', key, lib.status().device + '.json')
  const { ino } = await fs.stat(own)
  await run('publish', { key, state: state(21) })
  assert.equal((await fs.stat(own)).ino, ino)
  for (const [at, dir] of [
    [22, join('_Folio', 'Reading', key + ' (1)')],
    [23, join('_Folio (1)', 'Reading', key)],
  ]) {
    await mkdir(join(root, dir), { recursive: true })
    await writeFile(join(root, dir, 'phone.json'), JSON.stringify(state(at)))
  }
  assert.deepEqual(times(await run('states', { key })), [21, 22, 23])
  await mkdir(join(root, '.tmp.driveupload'))
  assert.deepEqual((await run('list')).folders, [])
  await run('import', { folder: '', name: 'Other', bytes: other })
  assert.deepEqual((await readdir(root)).sort(), ['.tmp.driveupload', 'Other.pdf', '_Folio', '_Folio (1)'])
})
test('A connection made by Folio 1.2 keeps its place and gets the name of its service', async (t) => {
  const { cloud, lib, profile } = await setup(t)
  const google = join(cloud, '..', 'My Drive', 'Folio')
  const { device } = lib.status()
  for (const [location, service] of [
    [join(cloud, 'Folio'), 'OneDrive'],
    [google, 'Google Drive'],
  ]) {
    await writeFile(join(profile, 'library.json'), JSON.stringify({ device, location }))
    const next = new Library(profile)
    await next.init()
    assert.deepEqual([next.status().root, next.status().service], [location, service])
    assert.equal(next.status().device, device)
  }
})
