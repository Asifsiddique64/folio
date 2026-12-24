// A click on a sentence moves the narrator there, in the Windows app with its own voices.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { tapping } from './tapping.js'
import { launch } from './app.mjs'
const dir = await mkdtemp(join(tmpdir(), 'folio-tap-test-'))
const app = await launch(dir)
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.locator('article .body').first().waitFor()
  await tapping(page)
  assert.deepEqual(errors, [])
  console.log('Clicks in Reader and PDF passed')
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
