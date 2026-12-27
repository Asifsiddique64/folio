import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'
import { tabs } from './tabs.js'

const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
try {
  for (const mobile of [true, false]) {
    const page = await browser.newPage(
      mobile
        ? { ...devices['iPhone 13'], deviceScaleFactor: 1, viewport: { width: 320, height: 568 } }
        : { viewport: { width: 1280, height: 860 } },
    )
    const errors = []
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
    // Exercise the fallback when Safari or a site setting disallows native full screen.
    if (mobile || safari)
      await page.addInitScript(() => {
        Element.prototype.requestFullscreen = () => Promise.reject(Error('Unavailable'))
      })
    await page.goto(process.env.URL || 'http://127.0.0.1:4437/')
    await page.waitForSelector('article .body')
    await tabs(page, !mobile && !safari)
    assert.deepEqual(errors, [])
    console.log('Tabs and full screen passed on', mobile ? 'phone' : 'wide screen')
    await page.close()
  }
} finally {
  await browser.close()
}
