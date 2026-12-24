import { chromium, webkit, devices } from 'playwright'
const safari = process.env.WEBKIT
const b = safari
  ? await webkit.launch({ executablePath: safari })
  : await chromium.launch({ channel: 'chrome' })
try {
  const p = await b.newPage(
    safari
      ? { ...devices['iPhone 13'], deviceScaleFactor: 1 }
      : { viewport: { width: 1400, height: 925 } },
  )
  p.on('console', (msg) => console.log(msg.type(), msg.text().slice(0, 300)))
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  p.on('requestfailed', (r) => console.log('failed', r.url()))
  await p.goto('http://127.0.0.1:4335/')
  await p.waitForTimeout(1250)
  const path = 'test-results/folio-' + (safari ? 'ios' : 'desktop')
  await p.screenshot({ path: path + '.png' })
  console.log((await p.locator('body').innerText()).slice(0, 300))
  await p.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 3000 })
  for (let i = 0; i < 15; i++) {
    await p.waitForTimeout(1000)
    const v = await p.locator('.narrator').innerText()
    console.log(v.replaceAll('\n', ' '))
    if (await p.locator('.notice').count()) break
    if (v.includes('Abstract')) break
  }
  await p.screenshot({ path: path + '-play.png' })
} finally {
  await b.close()
}
