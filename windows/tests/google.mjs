// Google Drive for desktop is only a folder to Folio. This test uses temporary folders in its place.
import { resolve, join } from 'node:path'
import { mkdtemp, rm, mkdir, readFile, writeFile, readdir, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { fileName } from '../src/titles.js'
import { launch } from './app.mjs'
const root = await mkdtemp(join(tmpdir(), 'folio-google-'))
const one = join(root, 'OneDrive')
const drive = join(root, 'home', 'My Drive')
const bytes = await readFile(resolve(process.env.TEST_PDF || 'public/sample.pdf'))
const key = createHash('sha256').update(bytes).digest('hex')
await mkdir(one)
await mkdir(drive, { recursive: true })
await mkdir(join(root, 'empty'))
const running = []
const errors = []
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const strip = (p, text) => p.locator('.cloudStrip strong').filter({ hasText: text }).waitFor()
const states = (base) => join(base, 'Folio', '_Folio', 'Reading', key)

// `folder` is picked in the folder dialog and `answer` pressed in the last question.
async function start(name, home = 'home') {
  const env = { OneDrive: one, USERPROFILE: join(root, home) }
  Object.assign(env, { OneDriveConsumer: '', OneDriveCommercial: '' })
  const app = await launch(join(root, name), { env })
  running.push(app)
  // A real Google Drive on this PC must not be found.
  await app.evaluate(() => {
    const files = process.getBuiltinModule('node:fs/promises')
    const { stat } = files
    files.stat = async (path, ...more) => {
      if (/^\w:\\My Drive$/.test(path)) throw Error('Hidden by the test')
      return stat(path, ...more)
    }
  })
  const p = await app.firstWindow()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  p.setDefaultTimeout(10000)
  await p.locator('article p.body').first().waitFor()
  const connect = async (button, folder, answer) => {
    await app.evaluate(
      ({ dialog, shell }, { folder, answer }) => {
        globalThis.asked = []
        shell.openExternal = async (url) => globalThis.asked.push(url)
        dialog.showOpenDialog = async (win, options) => {
          globalThis.asked.push(options.defaultPath)
          return { filePaths: [folder], canceled: false }
        }
        dialog.showMessageBox = async (win, options) => {
          globalThis.asked.push(options.message, options.detail)
          return { response: options.buttons.indexOf(answer) }
        }
      },
      { folder, answer },
    )
    await click(p, button)
  }
  const asked = () => app.evaluate(() => globalThis.asked)
  const library = async () => {
    await p.keyboard.press('Control+l')
    await p.locator('.cloudStrip strong').waitFor()
  }
  const open = (name) =>
    p.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: name }).first().click()
  return { app, p, connect, asked, library, open }
}
async function mark(p, colour, index) {
  await click(p, 'Highlighter')
  await click(p, colour + ' highlight')
  await p
    .locator('p.body')
    .nth(index)
    .click({ position: { x: 25, y: 12 } })
  await click(p, 'Done highlighting')
  await p
    .locator('article .' + colour)
    .first()
    .waitFor()
}
const saved = async (dir, colour) => {
  for (let i = 0; i < 50; i++) {
    const files = await readdir(dir).catch(() => [])
    const found = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8').catch(() => '')))
    if (found.some((text) => text.includes(colour))) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw Error('No ' + colour + ' highlight in ' + dir)
}
try {
  const [a, c, d] = await Promise.all([start('a'), start('c'), start('d', 'empty')])
  // Google Drive for desktop is not installed.
  await d.library()
  await d.connect('Connect Google Drive', drive, 'Open download page')
  await d.p.waitForTimeout(300)
  const [message, , page] = await d.asked()
  assert.match(message, /was not found/)
  assert.match(page, /^https:\/\/www\.google\.com\/drive\/download/)
  await strip(d.p, 'On this PC')
  await d.connect('Connect Google Drive', drive, 'Cancel')
  await strip(d.p, 'On this PC')
  console.log('Explains what is missing when Google Drive for desktop is not installed')

  // A library in OneDrive, with highlights of this PC and of a phone.
  await a.library()
  await a.p
    .locator('.importBtn input')
    .setInputFiles({ name: 'Robots.pdf', mimeType: 'application/pdf', buffer: bytes })
  await a.p.locator('.eyebrow').filter({ hasText: 'Research paper' }).waitFor()
  // The library has it under the title of the paper.
  const name = fileName(await a.p.locator('h1').innerText())
  const title = name.slice(0, -4)
  await mark(a.p, 'green', 0)
  await a.library()
  await a.connect('Connect OneDrive', one, 'Copy local library')
  await strip(a.p, 'OneDrive folder')
  await saved(states(one), 'green')
  await a.open(title)
  await a.p.locator('article .green').first().waitFor()
  const progress = { index: 1, page: 1, anchor: 0, at: 5 }
  const marks = [{ id: 2, start: 0, end: 12, color: 'blue', at: 5 }]
  await writeFile(join(states(one), 'phone.json'), JSON.stringify({ version: 1, progress, marks }))

  // Another PC reads the same library until its OneDrive folder is gone.
  await c.library()
  await c.connect('Connect OneDrive', one, 'Use folder only')
  await strip(c.p, 'OneDrive folder')
  await c.open(title)
  await mark(c.p, 'pink', 1)
  await saved(states(one), 'pink')

  await a.library()
  await a.p.screenshot({ path: join(tmpdir(), 'folio13-onedrive.png') })
  await a.connect('Switch to Google Drive', drive, 'Copy library')
  await strip(a.p, 'Google Drive folder')
  const [suggested, question, detail] = await a.asked()
  assert.equal(suggested, drive)
  assert.match(question, /Use this folder/)
  assert.match(detail, /Everything in OneDrive stays as it is/)
  assert.ok(!/could not verify/.test(detail))
  await a.p.screenshot({ path: join(tmpdir(), 'folio13-google.png') })
  // The same paper is open again, now from Google Drive.
  assert.match(await a.p.locator('.eyebrow').innerText(), /research paper/i)
  for (const colour of ['green', 'blue', 'pink'])
    assert.ok(await a.p.locator('article .' + colour).count(), colour + ' highlight is missing')
  assert.deepEqual(await readFile(join(drive, 'Folio', name)), bytes)
  assert.deepEqual(await readFile(join(one, 'Folio', name)), bytes)
  await click(a.p, 'Close')
  await mark(a.p, 'yellow', 3)
  await saved(states(drive), 'yellow')
  await assert.rejects(saved(states(one), 'yellow'))
  assert.ok(!(await readdir(states(drive))).some((name) => name.endsWith('.tmp')))
  console.log('Switched from OneDrive with the open paper and the highlights of every device')

  // The other PC cannot copy its library any more. What it had read is still there.
  await rename(join(one, 'Folio'), join(one, 'Gone'))
  await rm(states(drive), { recursive: true })
  await c.library()
  await c.p.locator('.shelfEmpty').filter({ hasText: 'Check OneDrive' }).waitFor()
  await c.connect('Switch to Google Drive', drive, 'Copy library')
  await c.p.locator('.notice').filter({ hasText: 'Check OneDrive' }).waitFor()
  await c.connect('Switch to Google Drive', drive, 'Use folder only')
  await strip(c.p, 'Google Drive folder')
  await c.open(title)
  await c.p.locator('article .pink').first().waitFor()
  await saved(states(drive), 'pink')
  await c.library()
  await c.connect('Disconnect', '', 'Disconnect')
  await strip(c.p, 'On this PC')
  assert.match((await c.asked())[1], /stay in Google Drive/)
  assert.deepEqual(errors, [])
  console.log('Highlights kept on a PC survive the loss of its OneDrive folder')
} catch (e) {
  for (const [i, app] of running.entries()) {
    const p = app.windows()[0]
    await p?.screenshot({ path: join(tmpdir(), 'folio13-fail' + i + '.png') })
    console.error((await p?.locator('body').innerText())?.slice(-320) + '\n-----')
  }
  console.error(errors)
  throw e
} finally {
  await Promise.all(running.map((app) => app.close().catch(() => {})))
  await rm(root, { force: true, recursive: true, maxRetries: 3 })
}
