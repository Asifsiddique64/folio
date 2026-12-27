import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

// Run against a fresh library with the sample already open.
export async function tabs(page, native) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const strip = page.getByRole('tab')
  const selected = page.getByRole('tab', { selected: true })
  const number = page.getByLabel('Page', { exact: true })
  const scroll = page.locator('.scroll')
  const position = () => scroll.evaluate((el) => [el.scrollTop, el.scrollLeft])
  const choose = async (...files) => {
    // WebKit on Windows can lose access to a file passed by path.
    const data = await Promise.all(
      files.map(async (file) => ({
        name: basename(file),
        mimeType: 'application/pdf',
        buffer: await readFile(file),
      })),
    )
    await page.getByLabel('Choose PDF').setInputFiles(data)
    await page.locator('.loading').waitFor({ state: 'detached' })
  }
  await click('PDF')
  await click('Next page')
  await click('Zoom in')
  await click('Zoom in')
  await page.locator('.sheet:nth-child(2) canvas').waitFor()
  await scroll.evaluate((el) => el.scrollBy(45, 120))
  await page.waitForTimeout(200)
  const pdf = await position()
  await choose('../examples/Test-paper.pdf', 'public/sample.pdf')
  assert.equal(await strip.count(), 3)
  assert.match(await selected.innerText(), /Whale/)
  assert.equal(await scroll.count(), 1)
  await strip.nth(1).click()
  await click('Highlighter')
  await click('green highlight')
  await page
    .locator('article p.body')
    .first()
    .click({ position: { x: 28, y: 10 } })
  await click('Done highlighting')
  const marked = await page.locator('article .green').first().innerText()
  await click('Next sentence')
  const spoken = await page.getByLabel('Narration position').inputValue()
  await scroll.evaluate((el) => (el.scrollTop = 418))
  await page.waitForTimeout(150)
  const reader = await position()
  await strip.first().click()
  await button('150%').waitFor()
  assert.equal(await page.locator('.sheet .green').count(), 0)
  assert.equal(await number.inputValue(), '2')
  assert.deepEqual(await position(), pdf)
  const normal = await scroll.boundingBox()
  await click('Full screen')
  await button('Exit full screen').waitFor()
  if (native) await page.waitForFunction(() => !!document.fullscreenElement)
  assert.equal(
    await page.locator('.toolbar,.narrator,.paperStrip,aside').filter({ visible: true }).count(),
    0,
  )
  assert.ok((await scroll.boundingBox()).height > normal.height + 80)
  await click('Zoom out')
  await click('Exit full screen')
  await button('Full screen').waitFor()
  await button('125%').waitFor()
  assert.equal(await number.inputValue(), '2')
  await click('Full screen')
  await button('Exit full screen').waitFor()
  if (native) {
    await page.waitForFunction(() => !!document.fullscreenElement)
    await page.evaluate(() => document.exitFullscreen())
  } else await page.keyboard.press('Escape')
  await button('Full screen').waitFor()
  await selected.press('ArrowRight')
  await page.locator('article').waitFor()
  assert.deepEqual(await position(), reader)
  assert.equal(await page.locator('article .green').first().innerText(), marked)
  assert.equal(await page.getByLabel('Narration position').inputValue(), spoken)
  await choose('../examples/Test-paper.pdf')
  assert.equal(await strip.count(), 3)
  assert.deepEqual(await position(), reader)
  await click('Close tab Sample paper')
  assert.equal(await strip.count(), 2)
  assert.deepEqual(await position(), reader)
  await page.locator('.current .closePaper').click()
  assert.equal(await strip.count(), 1)
  assert.match(await selected.innerText(), /Whale/)
  await page.locator('.closePaper').click()
  await click('My library')
  await page
    .locator('.libraryitem')
    .filter({ hasText: 'Recognizing Patterns' })
    .locator('button')
    .first()
    .click()
  await page.locator('article').waitFor()
  assert.equal(await page.locator('article .green').first().innerText(), marked)
  assert.equal(await page.getByLabel('Narration position').inputValue(), spoken)
}
