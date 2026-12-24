// The pages of the PDF view in the Windows app, with a mouse and the scroll bars of Windows.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { paging } from './paging.js'
import { launch } from './app.mjs'
const dir = await mkdtemp(join(tmpdir(), 'folio-pages-test-'))
const app = await launch(dir)
const page = await app.firstWindow()
try {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.locator('article .body').first().waitFor()
  const size = await page.evaluate(() => [innerWidth, innerHeight])
  const resize = (on) =>
    app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      on ? [size[0] - 330, size[1]] : size,
    )
  await paging(page, { resize })
  assert.ok(await page.evaluate(() => document.querySelector('.scroll').offsetWidth > document.querySelector('.scroll').clientWidth))
  assert.deepEqual(errors, [])
  console.log('Scrolling and zooming pages passed')
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'folio-pages-fail.png') })
  throw e
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
