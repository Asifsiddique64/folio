// Folio on Ubuntu signs in to Google Drive by itself. Two computers share a simulated Google Drive
// here. Nothing reaches the real one. With FOLIO=/opt/Folio/folio this tests the installed program.
import http from 'node:http'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { fileName } from '../src/titles.js'
import { FakeGoogle } from './google-fake.js'
import { launch } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'folio-ubuntu-'))
const pictures = process.env.PICTURES
const bytes = await readFile(resolve(process.env.TEST_PDF || 'public/sample.pdf'))
// The same paper with another file content.
const second = Buffer.concat([bytes, Buffer.from('\n% second copy\n')])
const key = createHash('sha256').update(bytes).digest('hex')
const google = new FakeGoogle()
const server = http.createServer(async (request, reply) => {
  const data = new Uint8Array(Buffer.concat(await request.toArray()))
  if (google.offline) return request.socket.destroy()
  const { method, headers } = request
  const [status, body, more] = google.handle({ method, headers, url: headers['x-url'], data })
  reply.writeHead(status, { 'Content-Type': 'application/json', ...more })
  reply.end(body instanceof Uint8Array ? body : JSON.stringify(body))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const running = []
const errors = []
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const strip = (p, text) => p.locator('.cloudStrip').filter({ hasText: text }).waitFor()
// The built-in sample has the same title and is there before the list of Google Drive.
const row = (p, text) => p.locator('.paperRows .libraryitem:not(.sampleItem)').filter({ hasText: text }).first()
async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((done) => setTimeout(done, 100))
  }
  throw Error('Not seen: ' + what)
}
async function start(name) {
  const app = await launch(join(root, name), {
    hook: 'tests/ubuntu.cjs',
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  running.push(app)
  await app.evaluate(({ protocol, net, shell, dialog }, port) => {
    protocol.handle('https', async (request) => {
      const headers = new Headers(request.headers)
      headers.set('x-url', request.url)
      const { method, body } = request
      const options = { method, headers, body, duplex: 'half', bypassCustomProtocolHandlers: true }
      return net.fetch('http://127.0.0.1:' + port, options).catch(() => Response.error())
    })
    globalThis.opened = []
    shell.openExternal = async (url) => globalThis.opened.push(url)
    dialog.showMessageBox = async (win, options) => {
      globalThis.opened.push(options.detail)
      return { response: 0 }
    }
  }, server.address().port)
  const p = await app.firstWindow()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  p.on('request', (r) => /^https?:/.test(r.url()) && errors.push('Network request ' + r.url()))
  p.setDefaultTimeout(10000)
  await p.locator('article p.body').first().waitFor()
  const opened = () => app.evaluate(() => globalThis.opened)
  const library = async () => {
    await p.keyboard.press('Control+l')
    await p.locator('.cloudStrip strong').waitFor()
  }
  // The reader agrees in the browser, which goes back to Folio.
  const agree = async () => {
    const at = (await opened()).length
    await click(p, 'Sign in with Google')
    await until(async () => (await opened()).length > at, 'the sign-in page')
    const back = google.consent((await opened()).at(-1))
    const page = await (await fetch(back)).text()
    assert.match(page, /Go back to Folio/)
  }
  const add = async (name, buffer) => {
    await p.locator('.importBtn input').setInputFiles({ name, mimeType: 'application/pdf', buffer })
    await p.locator('.importBtn').waitFor({ state: 'detached' })
    await p.locator('.loading').waitFor({ state: 'detached' })
  }
  const open = async (text) => {
    await row(p, text).locator('button').first().click()
    await p.locator('.importBtn').waitFor({ state: 'detached' })
    await p.locator('.loading').waitFor({ state: 'detached' })
  }
  const mark = async (colour, index) => {
    await click(p, 'Highlighter')
    await click(p, colour + ' highlight')
    await p.locator('p.body').nth(index).click({ position: { x: 25, y: 12 } })
    await click(p, 'Done highlighting')
    await p.locator('article .' + colour).first().waitFor()
  }
  const refresh = () => p.evaluate(() => window.dispatchEvent(new Event('folio-refresh')))
  const picture = (name) => pictures && p.screenshot({ path: join(pictures, name + '.png') })
  return { app, p, opened, library, agree, add, open, mark, refresh, picture }
}
const names = (path) => google.inside(google.path(path).id).map((file) => file.name)
const stored = (colour) =>
  google
    .inside(google.path('Folio/_Folio/Reading/' + key)?.id)
    .some((file) => new TextDecoder().decode(file.data).includes(colour))

try {
  let [a, b] = await Promise.all([start('a'), start('b')])
  // A library on this computer, with a folder, a paper and a highlight.
  await a.library()
  await strip(a.p, 'On this computer')
  await a.p.getByRole('button', { name: 'Show library in Files' }).waitFor()
  await a.p.getByRole('button', { name: 'Use a synced folder' }).waitFor()
  await click(a.p, 'New folder')
  await a.p.locator('.shelfEditor input').fill('Whales')
  await click(a.p, 'Create folder')
  await a.p.locator('.shelfTrail strong').filter({ hasText: 'Whales' }).waitFor()
  await a.add('1234.56789v3.pdf', bytes)
  const name = fileName(await a.p.locator('h1').innerText())
  const title = name.slice(0, -4)
  await a.mark('green', 0)

  // The form explains the setup and opens the pages of Google in the browser.
  await a.library()
  await click(a.p, 'Connect Google Drive')
  await a.p.getByText('Google Cloud, Personal mode').click()
  await until(async () => (await a.opened()).length === 1, 'the setup page')
  assert.match((await a.opened())[0], /^https:\/\/console\.cloud\.google\.com\/auth\/overview\/personal$/)
  await a.picture('setup')
  await a.p.getByLabel('Client ID').fill('nothing')
  await a.p.getByLabel('Client secret').fill('GOCSPX-test')
  await click(a.p, 'Sign in with Google')
  await a.p.locator('.notice').filter({ hasText: 'Enter the Client ID' }).waitFor()
  await a.p.getByLabel('Client ID').fill('1-a.apps.googleusercontent.com')
  await click(a.p, 'Sign in with Google')
  await a.p.getByText('Continue in your browser').waitFor()
  await a.picture('waiting')
  await a.p.locator('.googleSetup .actions').getByRole('button', { name: 'Cancel' }).click()
  await a.p.getByText('Continue in your browser').waitFor({ state: 'detached' })
  await a.agree()
  await strip(a.p, 'My Drive/Folio · reader@example.com')
  await row(a.p, title).waitFor()
  assert.deepEqual(names('Folio/Whales'), [name])
  assert.deepEqual(Buffer.from(google.path('Folio/Whales/' + name).data), bytes)
  assert.ok(stored('green'))
  await a.picture('connected')
  console.log('Signed in with the browser and copied the library of this computer')

  // Another computer uses the same folder.
  await b.library()
  await click(b.p, 'Connect Google Drive')
  assert.equal(await b.p.getByText('Copy the papers').count(), 0)
  await b.p.getByLabel('Client ID').fill('1-a.apps.googleusercontent.com')
  await b.p.getByLabel('Client secret').fill('GOCSPX-test')
  await b.agree()
  await strip(b.p, 'reader@example.com')
  await b.open(title)
  await b.p.locator('article .green').first().waitFor()
  await b.mark('pink', 1)
  await until(() => stored('pink'), 'the pink highlight in Google Drive')
  await a.open(title)
  await a.refresh()
  await a.p.locator('article .pink').first().waitFor()
  console.log('Papers, highlights and progress reach the other computer')

  // No connection: read what was opened, add another paper, mark it, and close Folio.
  google.offline = true
  await b.mark('blue', 2)
  await b.p.locator('.notice').filter({ hasText: 'Your changes are saved on this computer' }).waitFor()
  await b.library()
  await strip(b.p, 'out of reach')
  await b.p.locator('nav button').filter({ hasText: 'Whales' }).click()
  await b.add('Another download.pdf', second)
  await b.library()
  await row(b.p, title + ' (2)').filter({ hasText: 'Waiting for upload' }).waitFor()
  await b.picture('offline')
  await b.open(title + ' (2)')
  await b.mark('blue', 0)
  await b.app.close()
  b = await start('b')
  assert.ok(await b.p.locator('article .blue').first().isVisible())
  assert.deepEqual(names('Folio/Whales'), [name])
  google.offline = false
  await b.refresh()
  await until(() => names('Folio/Whales').length === 2 && stored('blue'), 'the changes in Google Drive')
  assert.deepEqual(names('Folio/Whales'), [name, title + ' (2).pdf'])
  await b.library()
  await strip(b.p, 'Checked')
  assert.equal(await b.p.getByText('Waiting for upload').count(), 0)
  console.log('Changes without a connection are sent later, also after a restart')

  // Organize on one computer and see it on the other.
  await a.library()
  await row(a.p, title + ' (2)').locator('button').last().click()
  await a.p.locator('.shelfEditor input').fill('My copy')
  await a.p.locator('.shelfEditor select').selectOption('')
  await click(a.p, 'Save')
  await a.p.locator('.shelfEditor').waitFor({ state: 'detached' })
  assert.deepEqual(names('Folio').sort(), ['My copy.pdf', 'Whales', '_Folio'])
  await click(b.p, 'Refresh library')
  await b.p.locator('nav button').filter({ hasText: 'All papers' }).click()
  await row(b.p, 'My copy').locator('button').last().click()
  await click(b.p, 'Remove')
  await b.p.getByText('You can restore it in Google Drive.').waitFor()
  await click(b.p, 'Move to trash')
  await b.p.locator('.shelfEditor').waitFor({ state: 'detached' })
  assert.deepEqual(names('Folio').sort(), ['Whales', '_Folio'])
  assert.equal(names('Folio/_Folio/Trash').length, 1)
  await click(b.p, 'Show library in Google Drive')
  await until(async () => (await b.opened()).length > 0, 'the folder in the browser')
  assert.equal(
    (await b.opened()).at(-1),
    'https://drive.google.com/drive/folders/' + google.path('Folio').id,
  )
  console.log('Renaming, moving, removing and showing the folder passed')

  // The sign-in is no longer valid. Signing in again continues with the same library.
  google.refresh.clear()
  google.access.clear()
  await click(a.p, 'Refresh library')
  await strip(a.p, 'Reconnect Google Drive')
  await a.picture('expired')
  await click(a.p, 'Sign in again')
  assert.equal(await a.p.getByLabel('Client ID').inputValue(), '1-a.apps.googleusercontent.com')
  assert.equal(await a.p.getByLabel('Client secret').inputValue(), '')
  await a.agree()
  await strip(a.p, 'Checked')
  assert.equal(await a.p.getByRole('button', { name: 'Sign in again' }).count(), 0)
  await click(a.p, 'Disconnect')
  await strip(a.p, 'On this computer')
  await row(a.p, title).waitFor()
  assert.deepEqual(names('Folio/Whales'), [name])
  assert.deepEqual(errors, [])
  console.log('Signing in again and disconnecting passed')
} catch (e) {
  for (const [i, app] of running.entries()) {
    const file = join(tmpdir(), 'folio-ubuntu-' + i + '.png')
    const page = app.windows()[0]
    await page?.screenshot({ path: file, timeout: 3000 }).then(() => console.error('See ' + file), () => {})
  }
  if (errors.length) console.error(errors)
  throw e
} finally {
  await Promise.all(running.map((app) => app.close().catch(() => {})))
  server.close()
  server.closeAllConnections()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
