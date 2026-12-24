import { createServer } from 'node:http'
import { resolve, extname, sep } from 'node:path'
import { readFile } from 'node:fs/promises'
import { webkit, chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
let root = resolve(process.env.PREVIOUS_DIST)
const types = {
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname
    // Match the production host. Caching the response to /index.html used to break relaunch.
    if (name === '/index.html') return res.writeHead(307, { Location: '/' }).end()
    const file = resolve(root, name === '/' ? 'index.html' : name.slice(1))
    if (!file.startsWith(root + sep)) throw Error()
    const data = await readFile(file)
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.end(data)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT })
  : await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const data = () =>
  page.evaluate(() => {
    const key = JSON.parse(localStorage['folio:last'])
    return {
      key,
      settings: localStorage['folio:settings'],
      names: JSON.parse(localStorage['folio:list']).map((f) => f.name),
      reading: JSON.parse(localStorage['folio:' + key]),
    }
  })
try {
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('article p.body')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.locator('input[type=file]').setInputFiles({
    name: 'Test-paper.pdf',
    mimeType: 'application/pdf',
    buffer: await readFile(process.env.TEST_PDF),
  })
  await page.waitForFunction(() => !document.querySelector('h1').textContent.includes('Whale'))
  const title = await page.locator('h1').innerText()
  await click('Highlighter')
  await click('green highlight')
  await page
    .locator('article .body')
    .first()
    .click({ position: { x: 23, y: 12 } })
  await click('Done highlighting')
  await click('Next sentence')
  await click('Next sentence')
  await click('Playback speed')
  await click('1.25×')
  await page.waitForTimeout(150)
  const old = await data()
  assert.equal(old.reading.highlights.length, 1)
  assert.equal(old.reading.index, 2)
  root = resolve(process.env.DIST || 'dist')
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    const done = new Promise((r) =>
      navigator.serviceWorker.addEventListener('controllerchange', () => r(true), { once: true }),
    )
    await reg.update()
    return Promise.race([done, new Promise((r) => setTimeout(() => r(false), 17000))])
  })
  await page.reload()
  await page.waitForSelector('h1')
  assert.equal(await page.locator('h1').innerText(), title)
  assert.equal((await page.locator('article .green').count()) > 0, true)
  const next = await data()
  // The exact position is new in 1.3. Coming from there, it must be the same.
  if (!old.reading.place) delete next.reading.place
  assert.deepEqual(next, old)
  await click('Menu')
  await click('My library')
  await page.getByRole('button', { name: 'New folder' }).waitFor()
  console.log('Service worker update kept old PDF, name, highlight, progress, and settings.')
} finally {
  await browser.close()
  server.close()
}
