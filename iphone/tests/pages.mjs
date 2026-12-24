// The pages of the PDF view: scrolling, zooming and what they have to do with the narrator.
import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { paging } from './paging.js'
const safari = process.env.WEBKIT
const browser = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
const phone = { ...devices['iPhone 13'], deviceScaleFactor: 1 }
async function touches(page) {
  // Playwright cannot move a finger in WebKit.
  if (safari)
    return {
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
    }
  const session = await page.context().newCDPSession(page)
  const touch = (type, ...at) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y })) })
  async function drag([x, y], [endX, endY]) {
    await touch('touchStart', [x, y])
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', [x + ((endX - x) * i) / 6, y + ((endY - y) * i) / 6])
      await page.waitForTimeout(16)
    }
    // A finger that rests at the end does not throw the page.
    await page.waitForTimeout(60)
    await touch('touchEnd')
  }
  async function scroll(x, y, dx, dy) {
    const times = Math.ceil(Math.hypot(dx, dy) / 160)
    for (let i = 0; i < times; i++) await drag([x, y], [x - dx / times, y - dy / times])
  }
  async function pinch([x, y], from, to) {
    const fingers = (size) => [
      [x - size / 2, y],
      [x + size / 2, y],
    ]
    await touch('touchStart', fingers(from)[0])
    await touch('touchStart', ...fingers(from))
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', ...fingers(from + ((to - from) * i) / 6))
      await page.waitForTimeout(16)
    }
    await touch('touchEnd')
  }
  return { finger: { drag, scroll }, pinch }
}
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
      ...(view.isMobile && (await touches(page))),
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
