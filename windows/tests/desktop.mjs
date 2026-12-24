import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve, join } from 'node:path'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { fileName } from '../src/titles.js'
import { command, entry, environment, launch } from './app.mjs'

const profile = await mkdtemp(join(tmpdir(), 'folio-profile-'))
const paper = resolve(process.env.TEST_PDF || 'public/sample.pdf')
let app
const errors = []
async function start(file, folder = entry) {
  app = await launch(profile, { args: file ? [file] : [], folder })
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Network request ' + r.url())
  })
  assert.ok((await app.evaluate(({ app }) => app.getPath('userData'))).startsWith(profile))
  await page.waitForSelector('article .body').catch(async (e) => {
    console.error('Could not start', errors, await page.locator('body').innerText())
    throw e
  })
  assert.equal(await page.evaluate(() => location.origin), 'folio://reader')
  return page
}
try {
  let page = await start(null, process.env.PREVIOUS_ENTRY || entry)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press('Control+' + key)
  const click = (name) => button(name).click()
  const title = () => page.locator('h1').innerText()
  await press('Space')
  await page.waitForSelector('.moving', { state: 'attached', timeout: 40000 })
  await page.waitForFunction(
    () => document.querySelector('.details small')?.textContent === 'Abstract',
    null,
    { timeout: 30000 },
  )
  await press('Space')
  await button('Play').waitFor()
  await click('Narrator settings')
  assert.match(await page.locator('.dialog').innerText(), /included with Folio/)
  await click('Close')
  await click('Using Folio')
  assert.match(await page.locator('.dialog').innerText(), /Keyboard shortcuts/)
  await click('Close')
  console.log('Offline AI and desktop controls passed')
  const chooser = page.waitForEvent('filechooser')
  await press('o')
  await (await chooser).setFiles(paper)
  await page.waitForFunction(
    () => document.querySelector('.eyebrow')?.innerText.toLowerCase() === 'research paper',
  )
  const name = await title()
  await press('f')
  await page.getByPlaceholder('Find in paper').fill('abstract')
  await page.locator('article .found').first().waitFor()
  await click('Close search')
  await press('h')
  await click('green highlight')
  await page
    .locator('p.body')
    .first()
    .click({ position: { x: 30, y: 10 } })
  await click('Done highlighting')
  const text = await page.locator('article .green').first().innerText()
  assert.ok(text.length > 6)
  await click('PDF')
  await page.waitForSelector('.sheet canvas[width]')
  await page.waitForSelector('.line .green')
  await click('Reader')
  await page.getByRole('button', { name: /^Highlights/ }).click()
  const target = join(profile, 'saved.txt')
  await app.evaluate(({ session }, file) => {
    session.defaultSession.once('will-download', (event, item) => item.setSavePath(file))
  }, target)
  await click('Export highlights')
  let exported = ''
  for (let i = 0; i < 50 && !exported; i++) {
    await page.waitForTimeout(100)
    exported = await readFile(target, 'utf8').catch(() => '')
  }
  assert.ok(exported.includes(text), 'Export should include the highlighted passage')
  await app.close()
  page = await start()
  assert.equal(await title(), name)
  assert.equal(await page.locator('article .green').first().innerText(), text)
  console.log('PDF import, search, cross-view highlights, text export and restart passed', name)
  await press('l')
  if (process.env.PREVIOUS_ENTRY) {
    await page.locator('.cloudStrip').waitFor()
    const status = await page.evaluate(() => window.folio.library('status'))
    const { files } = await page.evaluate(
      (scope) => window.folio.library('list', { scope }),
      status.scope,
    )
    assert.equal(files.length, 1)
    assert.deepEqual(await readFile(join(status.root, files[0].path)), await readFile(paper))
    console.log('Upgraded legacy library, PDF contents and highlight passed')
  }
  await page.locator('.libraryitem').last().locator('button').first().click()
  await page.waitForFunction(
    () => document.querySelector('.eyebrow')?.innerText.toLowerCase() === 'sample paper',
  )
  const pdf = await readFile('public/sample.pdf', 'base64')
  await page.evaluate((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'A dropped paper.pdf', { type: 'application/pdf' }))
    window.dispatchEvent(new DragEvent('dragover', { dataTransfer: transfer }))
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
  }, pdf)
  await page.waitForFunction(
    () => document.querySelector('.eyebrow')?.innerText.toLowerCase() === 'research paper',
  )
  const dropped = await title()
  assert.match(dropped, /Whale Song/)
  await app.close()
  page = await start(paper)
  await page.waitForFunction((name) => document.querySelector('h1')?.innerText === name, name)
  assert.equal(await page.locator('article .green').first().innerText(), text)
  // The files have the titles of the papers. Opening one again has not added it twice.
  const names = await page.evaluate(async () => {
    const { scope } = await window.folio.library('status')
    return (await window.folio.library('list', { scope })).files.map((f) => f.path)
  })
  assert.deepEqual(names.sort(), [...new Set([name, dropped].map((s) => fileName(s)))].sort())
  // A second start hands its file to the window that is open, and ends.
  await press('l')
  await page.locator('.libraryitem').last().locator('button').first().click()
  await page.locator('.eyebrow').filter({ hasText: 'Sample paper' }).waitFor()
  const [program, args] = command(profile, { args: [paper] })
  await promisify(execFile)(program, args, { env: environment(), timeout: 20000 })
  await page.locator('.eyebrow').filter({ hasText: 'Research paper' }).waitFor()
  assert.equal(await title(), name)
  assert.deepEqual(errors, [])
  console.log('Library, drag-and-drop, opening a PDF on launch and names of files passed')
} finally {
  if (app) await app.close().catch(() => {})
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
