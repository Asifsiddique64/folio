import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { chromium, webkit, devices } from 'playwright'
const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 })
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const folder = async (name) => {
  await click('New folder')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await click('Create folder')
  await page.locator('.bookScroll h3').filter({ hasText: name }).waitFor()
}
const open = async () => {
  await click('Menu')
  await click('My library')
}
const add = async () => {
  const picker = page.waitForEvent('filechooser')
  await click('Add PDF')
  await (await picker).setFiles(process.env.TEST_PDF)
  await page.locator('.bookDialog').waitFor({ state: 'detached' })
  await page.locator('.loading').waitFor({ state: 'detached' })
}
const names = () => page.evaluate(() => JSON.parse(localStorage['folio:list']).map((f) => f.name))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(7000)
try {
  await page.goto(process.env.URL || 'http://127.0.0.1:4437')
  await page.waitForSelector('article p.body')
  await open()
  await folder('Machine learning')
  await folder('Computer vision')
  await add()
  assert.ok(!(await page.locator('h1').innerText()).includes('Whale'))
  const title = await page.locator('h1').innerText()
  await open()
  await page.locator('.branch').filter({ hasText: 'Computer vision' }).locator('button').first().click()
  await page.locator('.libraryitem').filter({ hasText: title }).waitFor()
  await page.screenshot({ path: 'test-results/folio-mobile/library.png' })
  await click('Collapse Machine learning')
  assert.equal(await page.locator('.branch').filter({ hasText: 'Computer vision' }).count(), 0)
  await click('Expand Machine learning')
  await click('Edit folder Machine learning')
  await page.locator('.bookEdit input').fill('Research')
  await click('Save')
  await page.locator('.bookScroll h3').filter({ hasText: 'Research' }).waitFor()
  await page.getByLabel('Search papers').fill('vision')
  await click('Edit paper ' + title)
  await page.locator('.bookEdit input').fill('Residual networks')
  await page.locator('.bookEdit select').selectOption('Research')
  await click('Save')
  await page.getByText('Residual networks', { exact: false }).first().waitFor()
  await page.reload()
  await page.locator('h1').filter({ hasText: title }).waitFor()
  await open()
  await page.locator('.libraryitem').filter({ hasText: 'Residual networks' }).waitFor()
  // The name that was typed stays when the same PDF is added again. One that Folio itself had
  // taken from the file gives way to the title.
  await add()
  assert.deepEqual(await names(), ['Residual networks'])
  await page.evaluate((name) => {
    const [paper] = JSON.parse(localStorage['folio:list'])
    localStorage['folio:list'] = JSON.stringify([{ ...paper, name }])
  }, basename(process.env.TEST_PDF, '.pdf'))
  await page.reload()
  await page.locator('h1').filter({ hasText: title }).waitFor()
  await open()
  await add()
  assert.deepEqual(await names(), [title])
  await open()
  await click('Google Drive')
  await page.getByText('One-time Google setup').click()
  await click('OneDrive')
  await page.getByText('One-time Microsoft setup').click()
  await page.screenshot({ path: 'test-results/folio-mobile/setup.png' })
  const chooser = page.waitForEvent('filechooser')
  await click('Choose from Files')
  await chooser
  await click('Back to library')
  await click('Close')
  await click('Narrator settings')
  await page.screenshot({ path: 'test-results/folio-mobile/narration.png' })
  await click('Close')
  assert.deepEqual(errors, [])
  console.log('Folder hierarchy, import, names, search, rename, move, restore and cloud setup passed.')
} catch (e) {
  await page.screenshot({ path: 'test-results/folio-mobile/oops.png' })
  throw e
} finally {
  await browser.close()
}
