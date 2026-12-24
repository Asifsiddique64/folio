// A tap on a sentence moves the narrator there, with a mouse and on a phone.
import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { tapping } from './tapping.js'
const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
const phone = { ...devices['iPhone 13'], deviceScaleFactor: 1 }
async function check(name, view, options) {
  const page = await (await browser.newContext(view)).newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  try {
    await page.goto(process.env.URL || 'http://127.0.0.1:4437/')
    await page.waitForSelector('article .body')
    await tapping(page, options)
    assert.deepEqual(errors, [])
    console.log('Taps in Reader and PDF passed,', name)
  } catch (e) {
    await page.screenshot({ path: 'test-results/tap-' + name + '.png' })
    console.error(name, 'failed', e)
    process.exitCode = 1
  }
}
try {
  const runs = [check('phone', phone, { touch: true, sound: !safari })]
  if (!safari) runs.push(check('mouse', { viewport: { width: 1280, height: 860 } }))
  await Promise.all(runs)
} finally {
  await browser.close()
}
