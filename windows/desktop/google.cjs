// Google Drive without a synced folder, for Ubuntu, because Google has no Drive app for it. Folio
// signs in with a Google client of the reader, like the iPhone app. Papers that were opened stay on
// the disk, and so does everything that Google Drive does not have yet.
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const {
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
} = require('./library.cjs')

const largest = 250000000
const md5 = (bytes) => createHash('md5').update(bytes).digest('hex')
const blob = (data, type) => new Blob([data], { type })
const gone = 'File or folder unavailable. Refresh the library.'
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Folio</title>
<body style="font: 18px/1.5 system-ui; margin: 20vh auto; max-width: 26em; padding: 0 1em; text-align: center">
<h1 style="font-size: 26px">Go back to Folio</h1>
<p>Folio has the answer from Google. You can close this page.</p>`

// Some networks never answer. No request may wait for them forever, because others wait for it.
const limited = (fetch) => (url, options) => {
  const control = new AbortController()
  const ms = /[?&]alt=media/.test(url) ? 600000 : 60000 + (options.body?.size || 0) / 10
  setTimeout(() => control.abort(), ms).unref()
  return fetch(url, { ...options, signal: control.signal })
}
function within(work, ms) {
  let timer
  const late = new Promise((_ok, no) => {
    timer = setTimeout(no, ms, Error('Google Drive is out of reach. Check your connection.'))
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

// Add everything to Google Drive without overwriting what is there, like copyLibrary for folders.
async function copyToDrive(from, drive, report) {
  const { folders, files } = await list(from)
  let catalog = await drive.list()
  const known = (folder) => Object.keys(catalog.folders).find((name) => same(name, folder))
  for (const folder of folders) {
    if (known(folder) !== undefined) continue
    const cut = folder.lastIndexOf('/'),
      name = folder.slice(cut + 1)
    const above = known(folder.slice(0, Math.max(0, cut)))
    catalog.folders[combine(above, name)] = (await drive.make(catalog.folders[above], name)).id
  }
  catalog = await drive.list()
  const skipped = new Set(),
    states = [],
    papers = []
  for await (const state of savedStates(from, skipped)) states.push(state)
  const total = files.length + states.length
  for (const [i, { path: rel, folder, name }] of files.entries()) {
    report(i, total)
    const bytes = await fs.readFile(path.join(from, rel)).catch(() => null)
    if (!isPDF(bytes) || bytes.byteLength > largest) {
      papers.push(rel)
      continue
    }
    const dir = known(folder),
      digest = md5(bytes)
    if (catalog.files.some((file) => file.dir === dir && file.etag === digest)) continue
    const title = name.length > 180 ? safeTitle(name) + '.pdf' : name
    await drive.upload(dir, title, blob(bytes, 'application/pdf'))
  }
  for (const [i, { key, name, text }] of states.entries()) {
    report(files.length + i, total)
    await drive.write(key, name, blob(text, 'application/json'))
  }
  return { papers, states: skipped.size }
}

class GoogleLibrary extends Library {
  // `browse` opens an address in the browser and `tell` shows a message in the window.
  constructor(profile, { browse, tell }) {
    super(profile)
    Object.assign(this, { browse, tell, told: 0, disk: Promise.resolve() })
  }
  async init() {
    await super.init()
    this.storage = await import('./google/storage.js')
    this.storage.use(path.join(this.profile, 'Google'), this.settings.device)
    this.api = await import('./google/google.js')
    await this.open()
  }
  // Take up the connection in the settings, if it is one to Google Drive.
  async open() {
    clearTimeout(this.timer)
    const { google } = this.settings
    Object.assign(this, { drive: null, catalog: null, problem: '', tidy: false })
    Object.assign(this, { unsent: new Map(), uploads: [] })
    if (!google) return
    const drive = new this.api.GoogleDrive(google)
    this.home = path.join(this.profile, 'Google', hash(Buffer.from(drive.scope)).slice(0, 24))
    const saved = async (name) => {
      const folder = path.join(this.home, name)
      await fs.mkdir(folder, { recursive: true })
      const files = (await fs.readdir(folder)).filter((file) => file.endsWith('.json'))
      const read = (file) => readJSON(path.join(folder, file)).catch(() => null)
      return Promise.all(files.map(async (file) => [file.slice(0, -5), await read(file)]))
    }
    await fs.mkdir(path.join(this.home, 'files'), { recursive: true })
    for (const [key, state] of await saved('reading')) if (state) this.unsent.set(key, state)
    for (const [, job] of await saved('uploads')) if (job) this.uploads.push(job)
    this.uploads.sort((a, b) => a.at - b.at)
    this.catalog = this.storage.read('catalog:' + drive.scope, null)
    this.drive = drive
    this.soon(1500)
  }
  status() {
    const status = super.status()
    if (!this.drive) return status
    const { folder, username } = this.settings.google
    return {
      ...status,
      root: 'My Drive/' + folder,
      connected: true,
      service: 'Google Drive',
      direct: true,
      scope: path.basename(this.home),
      user: username,
      signedOut: !this.storage.read('google', null)?.refresh,
      problem: this.problem,
      waiting: this.uploads.length + this.unsent.size,
    }
  }

  // What the window shows in the sign-in form. It does not get the secret back.
  form() {
    const { clientId = '', secret, folder } = this.api.signIn() || {}
    return { clientId, secret: !!secret, folder: folder || this.settings.google?.folder || 'Folio' }
  }
  // Returns the connection, or null after Cancel.
  async signIn({ clientId, secret, folder }) {
    const { api } = this
    const saved = api.signIn()
    const typed = { clientId: clientId.trim(), secret: secret.trim(), folder }
    if (!api.validClient(typed.clientId))
      throw Error('Enter the Client ID from Google. It ends in .apps.googleusercontent.com.')
    // An empty field stands for the secret that is saved.
    if (!typed.secret && saved?.clientId === typed.clientId) typed.secret = saved.secret
    const key = api.signedIn(typed)
    if (key) {
      try {
        return await api.connect(folder, key)
      } catch (e) {
        // Ask Google again when the sign-in is no longer valid.
        if (api.signedIn(typed)) throw e
      }
    }
    const answer = await this.ask(typed)
    return answer && api.finish(answer)
  }
  // Google sends the browser to an address on this computer. Only this sign-in is answered there.
  async ask(typed) {
    this.asking?.cancel()
    const server = http.createServer()
    await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok))
    let timer
    try {
      globalThis.location = { origin: 'http://127.0.0.1:' + server.address().port }
      const address = await this.api.begin(typed)
      const state = new URL(address).searchParams.get('state')
      const answer = new Promise((ok, no) => {
        server.on('request', (request, reply) => {
          const [place, query = ''] = request.url.split('?')
          const mine = place === '/auth.html' && new URLSearchParams(query).get('state') === state
          reply.writeHead(mine ? 200 : 404, {
            'Content-Type': 'text/html; charset=UTF-8',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
            'Cache-Control': 'no-store',
            Connection: 'close',
          })
          reply.end(mine ? page : '')
          if (mine) ok('?' + query)
        })
        timer = setTimeout(no, 600000, Error('Google did not answer. Sign in again.'))
        this.asking = { address, cancel: () => ok(null) }
      })
      // Without a browser here, the address can still be copied from the window.
      this.browse(address).catch(() => {})
      return await answer
    } finally {
      this.asking = null
      clearTimeout(timer)
      server.close()
    }
  }
  // Use this connection from now on. `copy` adds the papers of the library that is open.
  async adopt(config, copy, report = () => {}, proceed = async () => true) {
    if (copy && !this.drive) {
      const drive = new this.api.GoogleDrive(config)
      const skipped = await copyToDrive(await this.available(), drive, report)
      if ((skipped.papers.length || skipped.states) && !(await proceed(skipped))) return null
    }
    await this.select(null, undefined, config)
    return this.status()
  }
  async select(location, service, google) {
    if (this.drive) {
      await this.close()
      // Google Drive has these papers. What it does not have yet waits for the next connection.
      const next = google && new this.api.GoogleDrive(google).scope
      if (next !== this.drive.scope) await this.clean([])
      if (!google) await this.api.forget()
    }
    await super.select(location, service, google)
    await this.open()
  }

  // Note whether Google Drive answers. The library shows the problem, and a message tells it once.
  async reach(work) {
    const { drive } = this
    try {
      const value = await work
      if (drive === this.drive && this.problem) {
        this.problem = ''
        this.soon(0)
      }
      return value
    } catch (e) {
      // A paper that is gone is an answer, too.
      if (drive === this.drive && e.status !== 404) {
        if (!this.problem && Date.now() - this.told > 300000) {
          this.told = Date.now()
          this.tell(e.message + ' Your changes are saved on this computer.')
        }
        this.problem = e.message
      }
      throw e
    }
  }
  soon(ms) {
    clearTimeout(this.timer)
    const now = Date.now()
    const waits = this.uploads.map((job) => (job.again || 0) - now)
    if (this.unsent.size) waits.push(0)
    if (waits.length) this.timer = setTimeout(() => this.send(), Math.max(ms, Math.min(...waits)))
  }
  send() {
    this.sending ??= this.sendAll()
      .catch(() => {})
      .finally(() => {
        this.sending = null
        this.soon(this.problem ? 30000 : 1200)
      })
    return this.sending
  }
  // One after another, and reading data first because it is small.
  async sendAll() {
    const { drive } = this
    const tried = new Set()
    while (drive === this.drive) {
      const key = [...this.unsent.keys()].find((key) => !tried.has(key))
      const job = this.uploads.find((job) => !tried.has(job.id) && !(job.again > Date.now()))
      if (!key && !job) return
      tried.add(key || job.id)
      await (key ? this.sendState(drive, key) : this.sendPaper(drive, job))
    }
  }
  async sendState(drive, key) {
    const state = this.unsent.get(key)
    await this.reach(drive.publish(key, state))
    if (drive !== this.drive || this.unsent.get(key) !== state) return
    this.unsent.delete(key)
    await this.keep('reading', key, null)
  }
  async sendPaper(drive, job) {
    const bytes = await fs.readFile(this.file(job.md5)).catch(() => null)
    if (bytes) {
      await this.refresh()
      const folder = this.folder(job.folder) ? job.folder : ''
      const work = drive.upload(folder, job.title, blob(bytes, 'application/pdf'), job.was)
      const { id, name, etag } = await work.catch((e) => {
        // Without an answer nothing else will work either.
        if (!e.status) return this.reach(work)
        // Google Drive may be full, for example.
        job.again = Date.now() + 300000
        job.problem = e.message
        this.tell('“' + job.title.slice(0, -4) + '” is not in Google Drive yet. ' + e.message)
        return {}
      })
      if (!id || drive !== this.drive) return
      const files = this.catalog.files.filter((file) => file.id !== id)
      this.catalog = { ...this.catalog, files: [...files, { id, name, etag, dir: folder }] }
      this.storage.save('catalog:' + drive.scope, this.catalog)
    }
    this.uploads = this.uploads.filter((other) => other !== job)
    await this.keep('uploads', job.id, null)
  }
  // Send what is left before the window closes, but do not wait long for it.
  async close(ms = 4000) {
    this.asking?.cancel()
    const work = async () => {
      await this.sending
      if (!this.problem) await this.send()
    }
    if (this.drive && (this.unsent.size || this.uploads.length)) await within(work(), ms).catch(() => {})
    clearTimeout(this.timer)
    await this.disk
  }

  file(digest) {
    return path.join(this.home, 'files', digest + '.pdf')
  }
  // Files are written and removed one after another, in the order of the changes.
  inOrder(work) {
    const task = this.disk.then(work)
    this.disk = task.catch(() => {})
    return task
  }
  keep(folder, name, value) {
    const file = path.join(this.home, folder, name + '.json')
    return this.inOrder(() => (value ? atomic(file, value) : fs.rm(file, { force: true })))
  }
  async savePDF(digest, bytes) {
    const temp = this.file(randomUUID())
    try {
      await fs.writeFile(temp, bytes)
      await fs.rename(temp, this.file(digest))
    } finally {
      await fs.rm(temp, { force: true })
    }
  }
  // Remove the PDFs on this computer that are neither in this list nor waiting.
  clean(digests) {
    const folder = path.join(this.home, 'files')
    return this.inOrder(async () => {
      const used = new Set([...digests, ...this.uploads.map((job) => job.md5)])
      for (const name of await fs.readdir(folder))
        if (!used.has(name.slice(0, -4))) await fs.rm(path.join(folder, name), { force: true })
    })
  }

  async refresh() {
    const { drive } = this
    const catalog = await this.reach(drive.list())
    if (drive !== this.drive) throw Error('The library changed. Reopen the paper.')
    this.catalog = catalog
    if (this.tidy) return
    this.tidy = true
    await this.clean(catalog.files.map((file) => file.etag)).catch(() => {})
  }
  // The window finds papers by their path. Google Drive allows equal names in a folder, so a second
  // one gets a number here, as in the folder of Google Drive for desktop.
  papers() {
    const papers = new Map()
    const add = (folder, name, item) => {
      let title = name
      for (let i = 1; papers.has(combine(folder, title)); i++)
        title = name.slice(0, -4) + ' (' + i + ')' + name.slice(-4)
      papers.set(combine(folder, title), { ...item, folder, name: title })
    }
    const replaced = (file) =>
      this.uploads.some((job) => job.folder === file.dir && job.md5 === file.etag)
    for (const file of this.catalog?.files || [])
      if (!replaced(file)) add(file.dir, file.name, { id: file.id, etag: file.etag })
    for (const job of this.uploads) add(job.folder, job.name, { job, etag: job.md5 })
    return papers
  }
  // Its id in Google Drive.
  folder(rel) {
    const { folders } = this.catalog || {}
    return folders && Object.hasOwn(folders, rel) ? folders[rel] : null
  }
  // Look again when another device may have added it.
  async find(look) {
    if (!look()) await this.refresh()
    const item = look()
    if (!item) throw Error(gone)
    return item
  }
  // A paper or folder that is about to change.
  async change(rel, kind) {
    if (!rel) throw Error('Select a paper or folder.')
    if (kind !== 'file') return { id: await this.find(() => this.folder(rel)) }
    const item = await this.find(() => this.papers().get(rel))
    if (item.job) throw Error('This paper is not in Google Drive yet. Try again shortly.')
    return item
  }

  async run(action, args = {}) {
    if (!this.drive || action === 'status') return super.run(action, args)
    if (args.scope !== this.status().scope) throw Error('The library changed. Reopen the paper.')
    const { folder, name, rel, key, kind, bytes } = args
    if (action === 'list') {
      // `saved` asks for the last list, which is there at once.
      if (!args.saved)
        await this.refresh().catch((e) => {
          if (!this.catalog) throw e
        })
      const files = [...this.papers()].map(([path, { folder, name, job }]) => ({
        path,
        folder,
        name,
        waiting: job && (job.problem || 'Waiting for upload'),
      }))
      return {
        folders: Object.keys(this.catalog?.folders || {})
          .filter(Boolean)
          .sort(compare),
        files: files.sort((a, b) => compare(a.path, b.path)),
      }
    }
    if (action === 'read') {
      const { id, etag } = await this.find(() => this.papers().get(rel))
      const saved = etag && (await fs.readFile(this.file(etag)).catch(() => null))
      if (saved) return saved
      // A small request shows quickly whether Google Drive answers.
      await this.reach(within(this.drive.current(id), 10000))
      const data = Buffer.from(await this.reach(this.drive.bytes(id)))
      if (!isPDF(data)) throw Error('This file is not a PDF.')
      if (etag) await this.inOrder(() => this.savePDF(etag, data)).catch(() => {})
      return data
    }
    if (action === 'import') {
      if (!isPDF(bytes)) throw Error('This file is not a PDF.')
      if (bytes.byteLength > largest)
        throw Error('Add PDFs larger than 250 MB on the website of Google Drive.')
      await this.find(() => this.folder(folder))
      const digest = md5(bytes)
      return this.inOrder(async () => {
        const here = [...this.papers().values()].filter((paper) => paper.folder === folder)
        // A copy keeps its name, unless it still has the one of the download.
        const copy = here.find(
          (paper) => paper.etag === digest && (paper.job || !args.was || !same(paper.name, args.was)),
        )
        if (copy) return combine(folder, copy.name)
        const title = safeTitle(name) + '.pdf'
        let next = title
        for (let i = 2; here.some((paper) => same(paper.name, next)); i++)
          next = title.slice(0, -4) + ' (' + i + ').pdf'
        const job = { id: randomUUID(), at: Date.now(), folder, title, name: next, md5: digest }
        if (args.was) job.was = args.was
        await this.savePDF(digest, bytes)
        await atomic(path.join(this.home, 'uploads', job.id + '.json'), job)
        this.uploads.push(job)
        this.soon(0)
        return combine(folder, next)
      })
    }
    if (action === 'create') {
      await this.drive.create(await this.find(() => this.folder(folder)), name)
      await this.refresh()
      return combine(folder, name)
    }
    if (action === 'trash') {
      const { id, etag } = await this.change(rel, kind)
      if (kind !== 'file' && (await this.drive.find("('" + id + "' in parents)")).length)
        throw Error('Only empty folders can be removed.')
      await this.drive.trash(id, etag)
      await this.refresh()
      return null
    }
    if (action === 'move') {
      const { id, etag } = await this.change(rel, kind)
      if (kind !== 'file' && (folder + '/').startsWith(rel + '/'))
        throw Error('A folder cannot be moved into itself.')
      if (kind === 'file' && !pdf(name)) throw Error('Keep the .pdf extension.')
      if (combine(folder, name) === rel) return rel
      await this.drive.move(id, await this.find(() => this.folder(folder)), name, etag)
      await this.refresh()
      return combine(folder, name)
    }
    if (!paperKey.test(key)) throw Error('Invalid paper identifier.')
    if (action === 'states') {
      // Without a connection the paper opens as it was here. The next check gets the rest.
      const states = await this.reach(within(this.drive.states(key), 6000)).catch(() => [])
      return [...states, this.unsent.get(key)].filter((state) => state?.version === 1)
    }
    if (action === 'publish') {
      checkState(args.state)
      this.unsent.set(key, args.state)
      this.soon(1200)
      await this.keep('reading', key, args.state)
      return true
    }
    throw Error('Unknown library action.')
  }
}

module.exports = { GoogleLibrary, limited }
