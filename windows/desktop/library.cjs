const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')

const dataDir = '_Folio'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const compare = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
const combine = (dir, name) => (dir ? dir + '/' + name : name)
const pdf = (name) => /\.pdf$/i.test(name)
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const isPDF = (bytes) =>
  bytes instanceof Uint8Array &&
  Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(1024, bytes.byteLength)).includes('%PDF-')
const systemName = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)|^desktop\.ini$|^_vti_|^~\$/i
const serviceName = /^_Folio(?: \(\d+\))?$|^\.tmp\.drive/i
function valid(name) {
  return (
    typeof name === 'string' &&
    name &&
    name.length <= 255 &&
    !/[\x00-\x1f<>:"/\\|?*]|[. ]$|^ /.test(name) &&
    !systemName.test(name) &&
    !serviceName.test(name)
  )
}
function checkName(name) {
  if (!valid(name))
    throw Error('Choose a valid name without slashes, trailing dots or words that Windows reserves.')
  return name
}
async function exists(file) {
  try {
    return await fs.lstat(file)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return null
  }
}
// Only descend through real folders. Never follow a junction or symlink in a synced library.
async function under(root, rel = '', kind = 'dir', create = false) {
  if (typeof rel !== 'string') throw Error('Invalid path.')
  if (kind === 'file' && !pdf(rel)) throw Error('Choose a PDF file.')
  let here = root
  const parts = rel === '' ? [] : rel.split('/')
  for (const [i, name] of parts.entries()) {
    checkName(name)
    here = path.join(here, name)
    if (create) await makeFolder(here)
    const st = await fs.lstat(here)
    if (
      st.isSymbolicLink() ||
      (kind === 'file' && i === parts.length - 1 ? !st.isFile() : !st.isDirectory())
    )
      throw Error('Choose a file or folder directly in the library.')
  }
  return here
}
async function makeFolder(p) {
  try {
    await fs.mkdir(p)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  const s = await fs.lstat(p)
  if (!s.isDirectory() || s.isSymbolicLink()) throw Error('A library folder is not accessible.')
}
async function readJSON(p) {
  const s = await exists(p)
  if (!s) return null
  if (!s.isFile() || s.size > 16 * 1024 * 1024) throw Error('Invalid library data file.')
  return JSON.parse(await fs.readFile(p, 'utf8'))
}
async function atomic(p, value) {
  const temp = path.join(path.dirname(p), '.' + randomUUID() + '.tmp')
  try {
    await fs.writeFile(temp, JSON.stringify(value), { flag: 'wx' })
    await fs.rename(temp, p)
  } finally {
    await fs.unlink(temp).catch(() => {})
  }
}
async function list(root) {
  const folders = [],
    files = []
  async function walk(dir) {
    const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true })
    entries.sort((a, b) => compare(a.name, b.name))
    for (let entry of entries) {
      const { name } = entry
      if (!valid(name)) continue
      const rel = combine(dir, name)
      // Files of a cloud service can look like links here. Only skip real ones.
      if (entry.isSymbolicLink()) entry = await fs.lstat(path.join(root, rel)).catch(() => entry)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        folders.push(rel)
        await walk(rel)
      } else if (entry.isFile() && pdf(name)) {
        files.push({ path: rel, folder: dir, name })
      }
    }
  }
  await walk('')
  return { folders, files }
}
function safeTitle(title) {
  let name = title
    .replace(/\.pdf$/i, '')
    .replace(/[\x00-\x1f<>:"/\\|?*]+/g, ' ')
    .trim()
    .slice(0, 150)
    .replace(/[. ]+$/, '')
  if (!valid(name)) name = 'Paper'
  return name
}
// No temporary file in a shared folder, because Google Drive would upload it as well.
async function addFile(p, bytes) {
  const file = await fs.open(p, 'wx')
  try {
    await file.writeFile(bytes).finally(() => file.close())
  } catch (e) {
    await fs.unlink(p).catch(() => {})
    throw e
  }
}
// The name of this PDF in the folder, if it is there already.
async function findCopy(dir, bytes) {
  const digest = hash(bytes)
  for (const name of await fs.readdir(dir)) {
    if (!pdf(name) || !valid(name)) continue
    const p = path.join(dir, name)
    const s = await exists(p)
    if (!s?.isFile() || s.size !== bytes.byteLength) continue
    // A cloud service may not have this file here at the moment.
    const found = await fs.readFile(p).catch(() => null)
    if (found && hash(found) === digest) return name
  }
}
// `old` is the name of a copy in the folder that gets the new name.
async function importFile(root, folder, title, bytes, base = safeTitle(title), old) {
  if (!isPDF(bytes)) throw Error('This file is not a PDF.')
  const dir = await under(root, folder)
  const digest = hash(bytes)
  for (let i = 1; i <= 1000; i++) {
    const name = base + (i === 1 ? '' : ' (' + i + ')') + '.pdf'
    const p = path.join(dir, name)
    const s = await exists(p)
    if (s) {
      if (s.isFile() && s.size === bytes.byteLength && hash(await fs.readFile(p)) === digest)
        return combine(folder, name)
      continue
    }
    try {
      if (old) await fs.rename(path.join(dir, old), p)
      else await addFile(p, bytes)
      return combine(folder, name)
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  throw Error('Too many files with this name. Rename the PDF and try again.')
}
const paperKey = /^[0-9a-f]{64}$/
function checkState(state) {
  if (state?.version !== 1 || JSON.stringify(state).length > 8 * 1024 * 1024)
    throw Error('Invalid reading data.')
}
async function readingDir(root, key) {
  if (!paperKey.test(key)) throw Error('Invalid paper identifier.')
  let dir = root
  for (const name of [dataDir, 'Reading', key]) {
    dir = path.join(dir, name)
    await makeFolder(dir)
  }
  return dir
}
// Two devices can make the same folder in Google Drive while one of them is offline. Windows then
// shows the second one as "name (1)". Read them all.
async function readingDirs(root, names) {
  let dirs = [root]
  for (const name of names) {
    const next = []
    for (const dir of dirs) {
      for (const copy of ['', ' (1)', ' (2)', ' (3)']) {
        const p = path.join(dir, name + copy)
        const s = await exists(p)
        if (!s) continue
        if (!s.isDirectory() || s.isSymbolicLink()) throw Error('Reading data folder is unavailable.')
        next.push(p)
      }
    }
    dirs = next
  }
  return dirs
}
async function readStates(root, key, unreadable) {
  if (!paperKey.test(key)) throw Error('Invalid paper identifier.')
  const states = []
  for (const dir of await readingDirs(root, [dataDir, 'Reading', key])) {
    for (const file of await fs.readdir(dir, { withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith('.json')) {
        const value = await readJSON(path.join(dir, file.name)).catch((e) => {
          if (e instanceof SyntaxError || e.code === 'ENOENT') return null
          if (!unreadable) throw e
          unreadable(key)
        })
        if (value?.version === 1) states.push(value)
      }
    }
  }
  return states
}
// All reading data of a library, for a copy in another one. The copy does not overwrite the reading
// history of another PC, even on reconnect, because its name depends on the content.
async function* savedStates(from, skipped) {
  const keys = new Set()
  for (const dir of await readingDirs(from, [dataDir, 'Reading']))
    for (const name of await fs.readdir(dir)) keys.add(name.split(' ')[0])
  for (const key of keys) {
    if (!paperKey.test(key)) continue
    for (const state of await readStates(from, key, (key) => skipped.add(key))) {
      const text = JSON.stringify(state)
      yield { key, name: 'import-' + hash(Buffer.from(text)).slice(0, 24) + '.json', text }
    }
  }
}
async function copyStates(from, to) {
  const skipped = new Set()
  for await (const { key, name, text } of savedStates(from, skipped)) {
    const p = path.join(await readingDir(to, key), name)
    // A file that differs is an earlier copy that stopped halfway.
    if ((await fs.readFile(p, 'utf8').catch(() => '')) !== text) await fs.writeFile(p, text)
  }
  return skipped.size
}
// Add everything to another library without overwriting what is there. Returns what could not be
// read, for example because OneDrive has not downloaded it.
async function copyLibrary(from, to, report) {
  const { folders, files } = await list(from)
  for (const rel of folders) await under(to, rel, 'dir', true)
  const papers = []
  for (const [i, { path: rel, folder, name }] of files.entries()) {
    report(i, files.length)
    const bytes = await fs.readFile(await under(from, rel, 'file')).catch(() => null)
    if (isPDF(bytes)) await importFile(to, folder, name, bytes, name.slice(0, -4))
    else papers.push(rel)
  }
  return { papers, states: await copyStates(from, to) }
}
const inside = (dir, base) => {
  const rel = path.relative(base, dir)
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}
// Folio 1.2 did not save the name of the service.
const serviceOf = (dir) =>
  /[\\/](?:My|Google) Drive(?:[\\/]| \()/i.test(dir) ? 'Google Drive' : 'OneDrive'

class Library {
  constructor(profile) {
    this.profile = profile
    this.local = path.join(profile, 'Papers')
    this.config = path.join(profile, 'library.json')
  }
  async init() {
    await makeFolder(this.local)
    this.settings = await readJSON(this.config)
    if (!this.settings) {
      this.settings = { device: randomUUID(), location: null }
      await atomic(this.config, this.settings)
    }
    if (!/^[0-9a-f-]{36}$/.test(this.settings.device)) throw Error('Invalid profile.')
  }
  status() {
    const { location, service, device } = this.settings
    const root = location || this.local
    const scope = (dir) => hash(Buffer.from(dir)).slice(0, 24)
    return {
      root,
      connected: !!location,
      service: location ? service || serviceOf(location) : null,
      scope: scope(root),
      localScope: scope(this.local),
      device,
    }
  }
  async available() {
    const { root, service } = this.status()
    const s = await exists(root)
    if (!s?.isDirectory() || s.isSymbolicLink())
      throw Error('Library folder unavailable. Check ' + (service || 'the disk') + ' and try again.')
    return root
  }
  async current(scope) {
    if (scope !== this.status().scope) throw Error('The library changed. Reopen the paper.')
    return this.available()
  }
  // Works from the local library and from a connected one. `proceed` decides whether to go on when
  // something could not be copied.
  async connect(selected, copy, service, report = () => {}, proceed = async () => true) {
    const before = this.status().root
    // The disk of Google Drive may not support looking up the real path.
    const chosen = await fs.realpath(selected).catch(() => path.resolve(selected))
    const root = path.basename(chosen).toLowerCase() === 'folio' ? chosen : path.join(chosen, 'Folio')
    if (inside(root, this.profile) || inside(this.profile, root))
      throw Error('Choose a folder outside the app profile.')
    if (inside(root, before) || inside(before, root))
      throw Error('This folder belongs to the library that is open now. Choose another one.')
    if (copy) await this.available()
    await makeFolder(root)
    if (copy) {
      const skipped = await copyLibrary(before, root, report)
      if ((skipped.papers.length || skipped.states) && !(await proceed(skipped))) return null
    }
    await this.select(root, service)
    return this.status()
  }
  async select(location, service, google) {
    const settings = { ...this.settings, location, service, google }
    await atomic(this.config, settings)
    this.settings = settings
  }
  async run(action, args) {
    if (action === 'status') return this.status()
    const root = await this.current(args.scope)
    const { folder, name, rel, key } = args
    if (action === 'list') return list(root)
    if (action === 'read') return fs.readFile(await under(root, rel, 'file'))
    if (action === 'import') {
      // Opening a PDF from a nested library folder should not create a duplicate in the root.
      if (args.source && path.isAbsolute(args.source)) {
        const local = path.relative(root, args.source)
        if (!path.isAbsolute(local) && !local.startsWith('..' + path.sep) && pdf(local)) {
          const rel = local.split(path.sep).join('/')
          if (rel.split('/').every(valid)) {
            await under(root, rel, 'file')
            return rel
          }
        }
      }
      // A copy keeps its name, unless it still has the one of the download.
      const { bytes, was } = args
      const copy = isPDF(bytes) && (await findCopy(await under(root, folder), bytes))
      if (copy && !(was && same(copy, was))) return combine(folder, copy)
      return importFile(root, folder, name, bytes, undefined, copy).catch((e) => {
        if (!copy) throw e
        return combine(folder, copy)
      })
    }
    if (action === 'create') {
      const dir = await under(root, folder)
      await fs.mkdir(path.join(dir, checkName(name)))
      return combine(folder, name)
    }
    if (action === 'move' || action === 'trash') {
      if (!rel) throw Error('Select a paper or folder.')
      const kind = args.kind === 'file' ? 'file' : 'dir'
      const src = await under(root, rel, kind)
      if (action === 'trash') {
        if (kind === 'dir' && (await fs.readdir(src)).length)
          throw Error('Only empty folders can be removed.')
        const dir = path.join(root, dataDir)
        await makeFolder(dir)
        await makeFolder(path.join(dir, 'Trash'))
        const bucket = path.join(dir, 'Trash', randomUUID())
        await fs.mkdir(bucket)
        await fs.rename(src, path.join(bucket, path.basename(src)))
        return null
      }
      const destDir = await under(root, folder)
      if (kind === 'dir' && (folder.toLowerCase() + '/').startsWith(rel.toLowerCase() + '/'))
        throw Error('A folder cannot be moved into itself.')
      const title = checkName(name)
      if (kind === 'file' && !pdf(title)) throw Error('Keep the .pdf extension.')
      const target = path.join(destDir, title)
      if (target === src) return rel
      if (await exists(target)) throw Error('That name is already in use. Choose another name.')
      await fs.rename(src, target)
      return combine(folder, title)
    }
    if (action === 'states') return readStates(root, key)
    if (action === 'publish') {
      checkState(args.state)
      // Each PC writes a separate file. Concurrent edits never rewrite another PC's file.
      const file = path.join(await readingDir(root, key), this.settings.device + '.json')
      // Google Drive treats a file that is renamed over the old one as a new file and keeps the old
      // one in its bin, so there the content is replaced.
      const { service } = this.status()
      if (service && service !== 'OneDrive') await fs.writeFile(file, JSON.stringify(args.state))
      else await atomic(file, args.state)
      return true
    }
    throw Error('Unknown library action.')
  }
}

module.exports = {
  Library,
  atomic,
  checkState,
  combine,
  compare,
  hash,
  isPDF,
  list,
  paperKey,
  pdf,
  readJSON,
  safeTitle,
  same,
  savedStates,
}
