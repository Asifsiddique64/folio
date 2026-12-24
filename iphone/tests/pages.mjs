// The pages of the PDF view: scrolling, zooming and what they have to do with the narrator.
import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { paging } from './paging.js'
import { touches } from './touches.js'
const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
const phone = { ...devices['iPhone 13'], deviceScaleFactor: 1 }
// Playwright cannot move a finger in WebKit.
const imitated = (page) => ({
  finger: {
    scroll: (x, y, dx, dy) =>
      page.evaluate((by) => document.querySelector('.scroll').scrollBy(...by), [dx, dy]),
  },
  pinch: (at, from, to) =>
    page.evaluate(
      ([[x, y], from, to]) => {
        const target = document.elementFromPoint(x, y)
        const send = (type, size) => {
          const event = new Event(type, { bubbles: true, cancelable: true })
          event.touches = [-size / 2, size / 2].map((by) => ({ clientX: x + by, clientY: y }))
          if (target.dispatchEvent(event)) throw Error(type + ' not handled')
        }
        send('touchstart', from)
        for (let i = 1; i <= 6; i++) send('touchmove', from + ((to - from) * i) / 6)
      },
      [at, from, to],
    ),
})
async function check(name, view) {
  const page = await (await browser.newContext(view)).newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  const { width, height } = page.viewportSize()
  const other = view.isMobile ? { width: height, height: width } : { width: 960, height }
  try {
    await page.goto(process.env.URL || 'http://127.0.0.1:4437/')
    await page.waitForSelector('article .body')
    await paging(page, {
      ...(view.isMobile && (safari ? imitated(page) : await touches(page))),
      sound: !safari,
      resize: (on) => page.setViewportSize(on ? other : { width, height }),
    })
    assert.deepEqual(errors, [])
    console.log('Scrolling and zooming pages passed,', name)
  } catch (e) {
    await page.screenshot({ path: 'test-results/pages-' + name + '.png' })
    console.error(name, 'failed', e, errors)
    process.exitCode = 1
  }
}
try {
  const runs = [check('phone', phone)]
  if (!safari) runs.push(check('mouse', { viewport: { width: 1280, height: 860 } }))
  await Promise.all(runs)
} finally {
  await browser.close()
}
