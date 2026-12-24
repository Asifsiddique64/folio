// Run with the simulated Google in google-fake.js. No Google sign-in or cloud data required.
import { webkit, chromium, devices } from 'playwright'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { FakeGoogle } from './google-fake.js'
import { fileName } from '../src/titles.js'
const data = await readFile(process.env.TEST_PDF)
const key = createHash('sha256').update(data).digest('hex')
const origin = process.env.URL || 'http://127.0.0.1:4437/'
const mark = (id, start, end, color, at) => ({ id, start, end, color, at })
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT })
  : await chromium.launch({ channel: 'chrome' })
const errors = []
const pages = []

function cloud(marks) {
  const google = new FakeGoogle()
  const root = google.add('Folio', 'drive-root').id
  google.add('Research.pdf', google.add('Vision', root).id, { data })
  const reading = google.add('Reading', google.add('_Folio', root).id).id
  const progress = { index: 2, page: 1, anchor: 0, at: 100 }
  google.add('pc.json', google.add(key, reading).id, {
    data: Buffer.from(JSON.stringify({ version: 1, progress, marks })),
    mimeType: 'application/json',
  })
  return google
}
// WebKit can skip Playwright's request interception once the worker controls the app.
// Keep the worker active and send test API requests, including Blob uploads, to loopback.
async function serveDrive(p, google) {
  const cors = {
    'Access-Control-Allow-Origin': new URL(origin).origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT',
    'Access-Control-Allow-Headers':
      'authorization,content-type,x-upload-content-type,x-upload-content-length',
    'Access-Control-Expose-Headers': 'Location',
  }
  const server = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return res.writeHead(200, cors).end()
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const [status, body, headers] = google.handle({
        method: req.method,
        url: 'https://' + req.url.slice(1),
        headers: req.headers,
        data: Buffer.concat(chunks),
      })
      res.writeHead(status, { ...cors, ...headers })
      res.end(body instanceof Uint8Array ? body : JSON.stringify(body))
    } catch (e) {
      errors.push(e.message)
      res.writeHead(500, cors).end()
    }
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  p.once('close', () => server.close())
  await p.addInitScript((local) => {
    const send = window.fetch.bind(window)
    window.fetch = (input, options) => {
      if (typeof input === 'string' && /^https:\/\/(www|oauth2)\.googleapis\.com\//.test(input))
        return send(local + input.slice('https://'.length), options)
      return send(input, options)
    }
  }, 'http://127.0.0.1:' + server.address().port + '/')
}

async function device(google, { blocked } = {}) {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    deviceScaleFactor: 1,
    serviceWorkers: 'allow',
  })
  const p = await context.newPage()
  p.setDefaultTimeout(6000)
  pages.push(p)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    const host = new URL(r.url()).hostname
    if (host && !/^(127\.0\.0\.1|localhost|(accounts\.google|.*\.googleapis|graph\.microsoft)\.com)$/.test(host))
      errors.push('Unexpected request to ' + host)
  })
  await serveDrive(p, google)
  await p.route('https://graph.microsoft.com/**', (route) => route.abort())
  await p.route('https://accounts.google.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: blocked
        ? 'Error 403: disallowed_useragent'
        : `<script>location.replace(${JSON.stringify(google.consent(route.request().url()))})</script>`,
    }),
  )
  const button = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const library = async () => {
    await click('Menu')
    await click('My library')
  }
  const signIn = async () => {
    await p.getByLabel('Client ID').fill(google.clientId)
    await p.getByLabel('Client secret').fill(google.secret)
    await click('Sign in with Google')
  }
  const item = (text) => p.locator('.libraryitem').filter({ hasText: text })
  const read = (name) => p.evaluate((name) => JSON.parse(localStorage['folio:' + name] || 'null'), name)
  return { p, context, button, click, library, signIn, item, read }
}
const mine = async (google, { read }) => {
  const name = (await read('phone-id')) + '.json'
  const file = google.inside(google.path('Folio/_Folio/Reading/' + key).id).find((f) => f.name === name)
  return file && JSON.parse(Buffer.from(file.data))
}
const until = async (check) => {
  for (let i = 0; i < 60; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw Error('Timed out: ' + check)
}

async function connects() {
  const google = cloud([mark(8, 0, 51, 'pink', 100)])
  const phone = await device(google)
  const { p, button, click, library, signIn, item, read } = phone
  await p.goto(origin)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 })
  const home = await p.evaluate(async () => {
    const response = await caches.match('/')
    return response?.ok && !response.redirected
  })
  assert.ok(home, 'The cached home page must be usable for a navigation after Google sign-in')
  await library()
  await click('Google Drive')
  await p.getByText('One-time Google setup').click()
  const site = new URL(origin).origin
  assert.deepEqual(await p.locator('.setup code').allInnerTexts(), [site, site + '/auth.html'])
  await p.screenshot({ path: 'test-results/folio-mobile/google.png' })
  await signIn()
  await item('Research').waitFor()
  assert.equal(new URL(p.url()).search + new URL(p.url()).hash, '')
  assert.ok(!JSON.stringify(await read('drive')).includes(google.secret))
  assert.equal(await read('google-request'), null)
  await p.screenshot({ path: 'test-results/folio-mobile/google-library.png' })
  // Folders and files
  await click('New folder')
  await p.locator('.bookEdit input').fill('New topic')
  await click('Create folder')
  await p.locator('.branch').filter({ hasText: 'New topic' }).waitFor()
  assert.ok(google.path('Folio/New topic'))
  await p.locator('.branch.all button').click()
  await click('Edit paper Research.pdf')
  await p.locator('.bookEdit input').fill('Residual networks')
  await p.locator('.bookEdit select').selectOption('New topic')
  await click('Save')
  await item('Residual networks').waitFor()
  assert.ok(google.path('Folio/New topic/Residual networks.pdf'))
  // Highlights from the PC, a removal and the position
  await item('Residual networks').locator('button').first().click()
  await p.locator('article .pink').first().waitFor()
  assert.match(await p.locator('article .pink').first().innerText(), /Deeper neural networks/)
  await click('Next sentence')
  await p.locator('article .pink').first().click()
  await click('Remove')
  await until(async () => (await mine(google, phone))?.marks[0]?.color === null)
  assert.equal((await mine(google, phone)).progress.index, 3)
  // An upload gets the title of the paper. A PDF that is in the folder already is used instead.
  const title = fileName(await p.locator('h1').innerText())
  const names = (folder) => google.inside(google.path('Folio/' + folder).id).map((f) => f.name)
  const show = async (folder) => {
    await library()
    await p.locator('.branch').filter({ hasText: folder }).locator('button').first().click()
  }
  const upload = async (folder, name) => {
    await show(folder)
    const picker = p.waitForEvent('filechooser')
    await click('Upload PDF')
    await (await picker).setFiles({ name, mimeType: 'application/pdf', buffer: data })
    await p.locator('.bookDialog').waitFor({ state: 'detached' })
    await p.locator('.loading').waitFor({ state: 'detached' })
  }
  await upload('Vision', 'Copy.pdf')
  assert.deepEqual(names('Vision'), [title])
  await upload('Vision', 'Another copy.pdf')
  assert.deepEqual(names('Vision'), [title])
  await upload('New topic', 'Copy.pdf')
  assert.deepEqual(names('New topic'), ['Residual networks.pdf'])
  await show('Vision')
  await click('Edit paper ' + title)
  await click('Remove')
  await click('Remove')
  await until(() => !names('Vision').length)
  assert.equal(google.inside(google.path('Folio/_Folio/Trash').id).length, 1)
  // Folio 1.4 has uploaded this one with the name of the download.
  google.add('Copy.pdf', google.path('Folio/Vision').id, { data })
  await click('Close')
  await upload('Vision', 'Copy.pdf')
  assert.deepEqual(names('Vision'), [title])
  // Change the folder without another sign-in, then disconnect
  await library()
  await click('Google Drive')
  await click('Google Drive settings')
  await p.getByLabel('Folder in My Drive').fill('Other')
  await click('Use this folder')
  await p.getByText('No papers here yet').waitFor()
  assert.ok(google.path('Other/Folio'))
  await click('Google Drive settings')
  await click('Disconnect and keep files in Google Drive')
  await button('Google Drive').waitFor()
  assert.equal(await read('drive'), null)
  assert.equal(await read('google'), null)
  await phone.context.close()
}

// OneDrive does not answer any more. Its highlights on this device must reach Google Drive.
async function switches() {
  const google = cloud([mark(8, 0, 51, 'pink', 100)])
  const phone = await device(google)
  const { p, click, library, signIn, item, read } = phone
  await p.goto(origin)
  // The OneDrive paper that was open last is on this device.
  await p.evaluate(
    async ([key, pdf, record]) => {
      const set = (name, value) => localStorage.setItem('folio:' + name, JSON.stringify(value))
      set('drive', { clientId: 'x', user: 'u', username: 'old', folder: 'Folio', rootId: 'r' })
      set('data:drive:u:r:' + key, { record, dirty: true })
      set('pdf:drive:u:r:1', { key, etag: 'e' })
      set('last-drive', { scope: 'drive:u:r', id: '1', etag: 'e', name: 'Research.pdf', dir: '' })
      await new Promise((done) => {
        const request = indexedDB.open('folio-papers', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('files')
        request.onsuccess = () => {
          const tx = request.result.transaction('files', 'readwrite')
          tx.objectStore('files').put(new Uint8Array(pdf).buffer, key)
          tx.oncomplete = () => done(request.result.close())
        }
      })
    },
    [
      key,
      [...data],
      {
        version: 1,
        progress: { index: 5, page: 1, anchor: 0, at: 200 },
        marks: [mark(8, 60, 90, 'green', 200)],
      },
    ],
  )
  await p.reload()
  await p.locator('article .green').first().waitFor()
  await library()
  await click('OneDrive settings')
  await click('Google Drive')
  await p.getByText('This replaces the OneDrive connection').waitFor()
  await signIn()
  await item('Research').locator('button').first().click()
  await p.locator('article .green').first().waitFor()
  await p.locator('article .pink').first().waitFor()
  await until(async () => (await mine(google, phone))?.marks.length === 2)
  assert.equal((await mine(google, phone)).progress.index, 5)
  // The next start opens the paper from this device, also without a connection to Google.
  const downloads = () => google.log.filter((line) => line === 'GET files/' + google.path('Folio/Vision/Research.pdf').id)
  const before = downloads().length
  google.failures.push(...Array(9).fill({ test: () => true, status: 404 }))
  await p.reload()
  await p.locator('article .green').first().waitFor()
  assert.equal(downloads().length, before)
  assert.equal((await read('drive')).provider, 'google')
  await phone.context.close()
}

// The sign-in has run out. After a new one the same paper is still open.
async function renews() {
  const google = cloud([mark(8, 0, 51, 'pink', 100)])
  const phone = await device(google)
  const { p, click, library, signIn, item, read } = phone
  await p.goto(origin)
  await library()
  await click('Google Drive')
  await signIn()
  await item('Research').locator('button').first().click()
  await p.locator('article .pink').first().waitFor()
  google.refresh.clear()
  google.access.clear()
  await library()
  await p.getByRole('alert').filter({ hasText: 'Reconnect Google Drive' }).waitFor()
  await click('Google Drive settings')
  await click('Sign in with Google')
  await item('Research').locator('.lucide-check').waitFor()
  await p.getByText('Checked').waitFor()
  assert.equal((await read('last-drive')).name, 'Research.pdf')
  await click('Close')
  await p.locator('article .pink').first().waitFor()
  await phone.context.close()
}

// Google refuses to open inside of the installed app. The sign-in is finished in another browser.
async function copies() {
  const google = cloud([])
  const app = await device(google, { blocked: true })
  const { p, click, library, signIn, item } = app
  await p.goto(origin)
  await library()
  await click('Google Drive')
  await signIn()
  await p.getByText('disallowed_useragent').waitFor()
  await p.goto(origin)
  await library()
  await click('Google Drive')
  await p.getByText('did not return here').click()
  const url = await p.getByRole('link', { name: 'Google sign-in in the browser' }).getAttribute('href')
  const safari = await device(google)
  await safari.p.goto(url)
  await safari.p.getByText('Almost done').waitFor()
  await safari.p.screenshot({ path: 'test-results/folio-mobile/google-code.png' })
  const code = await safari.p.getByLabel('Sign-in code').inputValue()
  await safari.context.close()
  await p.getByLabel('Sign-in code').fill(code)
  await click('Finish sign-in')
  await item('Research').waitFor()
  await app.context.close()
}
const results = await Promise.allSettled([connects(), switches(), renews(), copies()])
for (const { reason } of results) if (reason) console.error(reason)
if (results.some((r) => r.reason))
  for (const p of pages)
    if (!p.isClosed()) console.error((await p.locator('body').innerText()).slice(-420) + '\n-----')
await browser.close()
assert.ok(results.every((r) => r.status === 'fulfilled'))
assert.deepEqual(errors, [])
console.log(
  'Simulated Google sign-in, folders, Windows highlights, upload with titles, trash, switching from OneDrive, a second sign-in and sign-in in another browser passed.',
)
