import { resolve, join } from 'node:path'
import { mkdtemp, rm, mkdir, readFile, readdir, copyFile, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { fileName } from '../src/titles.js'
import { launch, ubuntu } from './app.mjs'
const root = await mkdtemp(join(tmpdir(), 'folio-shared-'))
const one = join(root, 'OneDrive')
const source = resolve(process.env.TEST_PDF || 'public/sample.pdf')
const running = []
const errors = []
await mkdir(one)
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const dialog = async (p) => {
  await p.keyboard.press('Control+l')
  await p.locator('.cloudStrip strong').waitFor()
}
async function start(name, copy) {
  const app = await launch(join(root, name), { env: { OneDrive: one } })
  running.push(app)
  const p = await app.firstWindow()
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.setDefaultTimeout(10000)
  await p.locator('article p.body').first().waitFor()
  await app.evaluate(
    ({ dialog }, { one, copy }) => {
      dialog.showOpenDialog = async () => ({ filePaths: [one], canceled: false })
      dialog.showMessageBox = async (win, config) => ({
        response: config.buttons.length === 3 && !copy ? 1 : 0,
      })
    },
    { one, copy },
  )
  return p
}
async function folder(p, name) {
  await click(p, 'New folder')
  await p.locator('.shelfEditor input').fill(name)
  await click(p, 'Create folder')
  await p.locator('.shelfEditor').waitFor({ state: 'hidden' })
  await p.locator('.shelfTrail strong').filter({ hasText: name }).waitFor()
}
async function connect(p) {
  // On Ubuntu any program can sync the folder.
  await click(p, ubuntu ? 'Use a synced folder' : 'Connect OneDrive')
  const place = ubuntu ? 'Synced folder' : 'OneDrive folder'
  await p.locator('.cloudStrip strong').filter({ hasText: place }).waitFor()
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
async function add(p, folder, name, buffer) {
  await dialog(p)
  await p.locator('nav button').filter({ hasText: folder }).click()
  await p.locator('.importBtn input').setInputFiles({ name, mimeType: 'application/pdf', buffer })
  await p.locator('.importBtn').waitFor({ state: 'detached' })
  await p.locator('.loading').waitFor({ state: 'detached' })
}
// A refresh can come before the other computer has saved. Folio looks again after 12 seconds.
const synced = { timeout: 30000 }
async function refresh(p) {
  await p.evaluate(() => window.dispatchEvent(new Event('folio-refresh')))
}
try {
  const a = await start('a', true)
  await dialog(a)
  await folder(a, 'Robotics')
  await folder(a, 'Planning')
  const file = await readFile(source)
  await a
    .locator('.importBtn input')
    .setInputFiles({ name: 'Robot navigation.pdf', mimeType: 'application/pdf', buffer: file })
  await a.locator('.eyebrow').filter({ hasText: 'Research paper' }).waitFor()
  // The library has it under the title of the paper.
  const name = fileName(await a.locator('h1').innerText())
  const title = name.slice(0, -4)
  await mark(a, 'green', 0)
  await dialog(a)
  await connect(a)
  const linked = join(one, 'Folio', 'Robotics', 'Planning', name)
  assert.deepEqual(await readFile(linked), file)
  await a.locator('.libraryitem').filter({ hasText: title }).first().waitFor()
  await a.screenshot({ path: join(tmpdir(), 'folio11-library.png') })
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: title }).first().click()
  await a.locator('article .green').first().waitFor()
  console.log('Local library copied to the selected folder with reading state')
  const b = await start('b', false)
  await dialog(b)
  await connect(b)
  await b.locator('nav button').filter({ hasText: 'Planning' }).click()
  await b.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: title }).first().click()
  await b.locator('article .green').first().waitFor()
  // Leave the first computer on a different tab while the second one adds a mark.
  await dialog(a)
  await a.locator('.sampleItem button').first().click()
  await a.locator('.eyebrow').filter({ hasText: 'Sample paper' }).waitFor()
  await mark(b, 'pink', 1)
  await a.getByRole('tab', { name: title }).click()
  await a.locator('article .pink').first().waitFor(synced)
  await a.locator('article .green').first().click()
  await click(a, 'Remove')
  await refresh(b)
  await b.locator('article .green').waitFor({ state: 'detached', ...synced })
  assert.ok(await b.locator('article .pink').count())
  await click(b, 'Next sentence')
  await click(b, 'Next sentence')
  await refresh(a)
  await a.waitForFunction(
    () => document.querySelector('.details small')?.innerText === 'Abstract',
    null,
    synced,
  )
  console.log('Live highlight additions, removals and narration position passed')
  await dialog(b)
  await click(b, 'Edit paper ' + name)
  await b.locator('.shelfEditor input').fill('Navigation')
  await b.locator('.shelfEditor select').selectOption('Robotics')
  await click(b, 'Save')
  await b.locator('.shelfEditor').waitFor({ state: 'hidden' })
  await click(b, 'Close')
  await click(b, 'PDF')
  await b.locator('.sheet canvas[width]').waitFor()
  await click(b, 'Reader')
  const chooser = b.waitForEvent('filechooser')
  await b.keyboard.press('Control+o')
  await (await chooser).setFiles(join(one, 'Folio', 'Robotics', 'Navigation.pdf'))
  await b.locator('.loading').waitFor({ state: 'hidden' })
  await dialog(b)
  await b.locator('.paperRows').getByText('Navigation').first().waitFor()
  assert.equal(await b.locator('.paperRows .libraryitem:not(.sampleItem)').count(), 1)
  await click(b, 'Close')
  // The name that was typed stays when the same PDF is added again.
  const papers = async (...folder) =>
    (await readdir(join(one, 'Folio', ...folder))).filter((name) => name.endsWith('.pdf'))
  await add(b, 'Robotics', 'Robot navigation.pdf', file)
  assert.deepEqual(await papers('Robotics'), ['Navigation.pdf'])
  assert.ok(await b.locator('article .pink').count())
  await dialog(a)
  await click(a, 'Refresh library')
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: 'Navigation' }).click()
  await a.locator('article .pink').first().waitFor()
  await dialog(a)
  await a.locator('nav button').filter({ hasText: 'Planning' }).click()
  await click(a, 'Edit current folder')
  await a.locator('.shelfEditor input').fill('2026')
  await click(a, 'Save')
  await a.locator('.shelfEditor').waitFor({ state: 'hidden' })
  const extra = join(one, 'Folio', 'Robotics', '2026', 'New from phone.pdf')
  await copyFile(source, extra)
  await click(a, 'Refresh library')
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: 'New from phone' }).waitFor()
  // A copy that still has its old file name gets the title when it is added again.
  await click(a, 'Close')
  await add(a, '2026', 'New from phone.pdf', file)
  assert.deepEqual(await papers('Robotics', '2026'), [name])
  await dialog(a)
  await a.locator('nav button').filter({ hasText: '2026' }).click()
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: title }).waitFor()
  const renamed = join(one, 'Folio', 'Robotics', '2026', name)
  await rename(renamed, renamed + '.moved')
  await click(a, 'Refresh library')
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: title }).waitFor({ state: 'hidden' })
  await click(a, 'Disconnect')
  const here = ubuntu ? 'On this computer' : 'On this PC'
  await a.locator('.cloudStrip strong').filter({ hasText: here }).waitFor()
  assert.deepEqual(await papers('Robotics'), ['Navigation.pdf'])
  await a.locator('.paperRows .libraryitem:not(.sampleItem) button').filter({ hasText: title }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Titles, rename, moves, external changes, disconnect and account separation passed')
} catch (e) {
  for (const [i, app] of running.entries()) {
    const p = app.windows()[0]
    await p?.screenshot({ path: join(tmpdir(), 'folio11-fail' + i + '.png') })
    console.error((await p?.locator('body').innerText())?.slice(-320))
  }
  throw e
} finally {
  for (const app of running) await app.close().catch(() => {})
  await rm(root, { force: true, recursive: true, maxRetries: 3 })
}
