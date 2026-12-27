import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './app.mjs'
import { tabs } from '../../iphone/tests/tabs.js'

const profile = await mkdtemp(join(tmpdir(), 'folio-tabs-'))
let app = await launch(profile)
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.waitForSelector('article .body')
  await tabs(page, true)
  await app.close()
  const args = [resolve('../examples/Test-paper.pdf'), resolve('public/sample.pdf')]
  app = await launch(profile, { args })
  const next = await app.firstWindow()
  next.on('pageerror', (e) => errors.push(e.message))
  next.setDefaultTimeout(8000)
  await next.getByRole('tab').nth(1).waitFor()
  const active = next.getByRole('tab', { selected: true })
  assert.match(await active.innerText(), /Whale/)
  await next.keyboard.press('Control+Tab')
  assert.match(await active.innerText(), /Recognizing Patterns/)
  await next.keyboard.press('Control+Shift+Tab')
  assert.match(await active.innerText(), /Whale/)
  await next.keyboard.press('Control+w')
  assert.match(await active.innerText(), /Recognizing Patterns/)
  // A damaged file in the middle of a drop should not prevent later files from opening.
  await next.evaluate(async () => {
    const pdf = await (await fetch('/sample.pdf')).blob()
    const dataTransfer = new DataTransfer()
    for (const [name, parts] of [
      ['one', [pdf]],
      ['bad', ['broken']],
      ['two', [pdf, '\n% copy']],
    ]) {
      dataTransfer.items.add(new File(parts, name + '.pdf', { type: 'application/pdf' }))
    }
    window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
  })
  await next.getByRole('tab').nth(2).waitFor()
  assert.match(await next.locator('.notice').innerText(), /bad.pdf/)
  assert.deepEqual(errors, [])
  console.log('Desktop tabs, full screen, launch with several PDFs, shortcuts and drop passed')
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
