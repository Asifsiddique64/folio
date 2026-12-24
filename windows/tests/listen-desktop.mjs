import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { launch } from './app.mjs'
const dir = await mkdtemp(join(tmpdir(), 'folio-play-'))
const browser = await launch(dir)
try {
  const page = await browser.firstWindow()
  await page.locator('article .body').first().waitFor()
  await page.evaluate(() => {
    window.warnings = []
    new MutationObserver(() => {
      const notice = document.querySelector('.notice')
      if (notice) window.warnings.push(notice.innerText)
    }).observe(document.body, { subtree: true, childList: true })
  })
  page.on('console', (m) => console.log(m.text()))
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
  assert.deepEqual(await page.evaluate(() => window.warnings), [])
  const spoken = await page.evaluate(() => window.spoken)
  assert.match(spoken.at(-1), /Listening at both scales/)
  assert.equal(spoken.length, 44)
  console.log('All 44 segments played to completion')
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
