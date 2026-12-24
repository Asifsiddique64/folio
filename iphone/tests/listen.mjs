import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  page.on('pageerror', console.error)
  page.on('console', (m) => console.log(m.text()))
  await page.goto(process.env.URL || 'http://127.0.0.1:4335/')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('Playback speed')
  await click('2×')
  await page.evaluate(() => {
    window.spoken = []
    const record = () => {
      const sentence = [...document.querySelectorAll('article .spoken')]
        .map((node) => node.innerText)
        .join(' ')
      if (sentence && window.spoken.at(-1) !== sentence) {
        window.spoken.push(sentence)
        console.log(window.spoken.length, sentence.slice(0, 60))
      }
    }
    new MutationObserver(record).observe(document.querySelector('article'), {
      subtree: true,
      childList: true,
      attributes: true,
    })
  })
  await click('Play')
  await page.waitForSelector('button[aria-label=Pause]')
  await page.waitForSelector('button[aria-label=Play]', { timeout: 380000 })
  const spoken = await page.evaluate(() => window.spoken)
  assert.match(spoken.at(-1), /Listening at both scales/)
  assert.equal(spoken.length, 44)
  console.log('All 44 segments played to completion')
} finally {
  await browser.close()
}
