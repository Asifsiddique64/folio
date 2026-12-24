import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
const who = safari ? 'mobile' : 'wide'
const timeout = 35000
const ctx = await browser.newContext(
  safari
    ? { ...devices['iPhone 13'], deviceScaleFactor: 1 }
    : { viewport: { width: 1280, height: 860 } },
)
const p = await ctx.newPage()
const errors = []
const snap = async (name) => p.screenshot({ path: 'test-results/folio-' + who + '-' + name + '.png' })
p.on('console', (m) => {
  if (m.type() === 'error') {
    console.error(m.text())
    errors.push(m.text())
  }
})
p.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
const btn = (name) => p.getByRole('button', { name, exact: true })
const click = async (name) => btn(name).click()
const text = async (s) => p.locator(s).first().innerText()
p.setDefaultTimeout(6500)
try {
  await p.goto(process.env.URL || 'http://127.0.0.1:4335/')
  await p.waitForSelector('article .body')
  assert.match(await text('h1'), /Humpback Whale/)
  await p.evaluate(() => navigator.serviceWorker.ready)
  await click('Play')
  await p.waitForSelector('.moving', { state: 'attached', timeout })
  await click('Pause')
  await click('Play')
  await p.waitForFunction(
    () => document.querySelector('.details small')?.textContent === 'Abstract',
    null,
    { timeout },
  )
  await click('Pause')
  console.log('AI audio started, paused, resumed and advanced')
  await click('Narrator settings')
  const figure = p.getByRole('switch', { name: 'Read figure titles' })
  await figure.check()
  await click('Back to title')
  await click('Close')
  await click('Playback speed')
  await click('1.25×')
  await p.locator('article .yellow').click()
  await click('Remove')
  assert.equal(await p.locator('article .yellow').count(), 0)
  await click('Highlighter')
  await click('green highlight')
  await p
    .locator('article .body')
    .first()
    .click({ position: { x: 35, y: 12 } })
  assert.match(await text('article .green'), /^Humpback whales/)
  await click('Done highlighting')
  await p.reload()
  await p.waitForSelector('article .green')
  await click('PDF')
  await p.waitForSelector('.sheet canvas[width]')
  await p.waitForTimeout(300)
  assert.ok(
    await p
      .locator('.sheet canvas')
      .first()
      .evaluate((c) => c.width > 500 && c.getContext('2d').getImageData(1, 1, 1, 1).data[3] === 255),
  )
  await click('Next page')
  await click('Highlighter')
  await click('pink highlight')
  await p.locator('.sheet:nth-child(2) .canMark').nth(4).click()
  await p.waitForSelector('.sheet:nth-child(2) .pink')
  await click('Done highlighting')
  await snap('pdf')
  await click('Reader')
  await p.waitForSelector('article .pink')
  await p
    .locator('article .body')
    .first()
    .evaluate((el) => {
      const node = el.querySelector('span:last-child').firstChild
      const range = document.createRange()
      range.setStart(node, 1)
      range.setEnd(node, 13)
      const s = window.getSelection()
      s.removeAllRanges()
      s.addRange(range)
    })
  await click('blue highlight')
  assert.equal((await text('article .blue')).length, 12)
  if (safari) await click('Menu')
  await p.getByRole('button', { name: /^Highlights/ }).click()
  assert.equal(await p.locator('.quote').count(), 3)
  await snap('highlights')
  await click('Contents')
  await p.locator('.chapter').filter({ hasText: 'Discussion' }).click()
  assert.equal(await text('.details small'), 'Discussion')
  console.log('Highlight, color, delete, persist, PDF line, text selection, section jump passed')
  if (process.env.TEST_PDF) {
    await p.locator('input[type=file]').setInputFiles(process.env.TEST_PDF)
    await p.waitForFunction(() => !document.querySelector('h1')?.textContent.includes('Whale'), null, {
      timeout,
    })
    await p.waitForSelector('article h1')
    await snap('import')
    const title = await text('article h1')
    console.log('Imported', title)
    assert.ok((await p.locator('article h2').count()) >= 5)
    await p.reload()
    await p.waitForSelector('article h1')
    assert.equal(await text('h1'), title)
    if (safari) await click('Menu')
    await click('Find in paper')
    await p.getByPlaceholder('Find in paper').fill('model')
    await p.waitForSelector('article .found')
    await click('Next result')
    await click('Close search')
    if (safari) await click('Menu')
    await click('My library')
    await p.locator('.libraryitem').filter({ hasText: 'Whale' }).locator('button').first().click()
    await p.waitForSelector('article .green')
    console.log('Import, restore, search and switching papers passed')
  }
  if (!safari) {
    await ctx.setOffline(true)
    await p.reload()
    await p.waitForSelector('article .green')
    await click('Play')
    await p.waitForSelector('.moving', { state: 'attached', timeout })
    await click('Pause')
    console.log('Offline reader and neural audio passed')
  }
  assert.deepEqual(errors, [])
  console.log(who, 'passed')
} catch (e) {
  await snap('failure')
  console.log((await text('body')).slice(0, 450))
  throw e
} finally {
  await browser.close()
}
