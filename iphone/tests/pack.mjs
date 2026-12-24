import { webkit, chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT })
  : await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })
const p = await ctx.newPage()
const click = (name) => p.getByRole('button', { name, exact: true }).click()
p.on('pageerror', (e) => console.error(String(e)))
p.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(-160))
})
p.on('requestfailed', (r) => console.log(r.url().slice(0, 80), r.failure()?.errorText))
try {
  await p.goto(process.env.URL || 'http://127.0.0.1:4437')
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await click('Narrator settings')
  await click('Download US voices')
  await p.getByText('US voices installed').or(p.getByRole('alert')).first().waitFor({ timeout: 120000 })
  assert.equal(await p.locator('.dialog select').first().inputValue(), 'sarah')
  console.log('Voice pack downloaded and verified')
  await click('Close')
  await p.reload()
  await p.locator('h1').waitFor()
  await ctx.setOffline(true)
  for (const voice of ['sarah', 'heart', 'michael']) {
    await click('Narrator settings')
    await p.locator('.dialog select').first().selectOption(voice)
    await click('Back to title')
    await click('Close')
    const t = Date.now()
    await click('Play')
    await p.locator('.moving,.notice').first().waitFor({ state: 'attached', timeout: 100000 })
    assert.equal(await p.locator('.notice').count(), 0)
    console.log('Started offline', voice, (Date.now() - t) / 1000)
    await click('Pause')
  }
} catch (e) {
  console.error((await p.locator('body').innerText()).slice(-380))
  throw e
} finally {
  await browser.close()
}
