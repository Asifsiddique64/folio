// The library on the phone: PDFs from the file picker and from other apps, names, folders, saving and
// sharing, and restarts. The Google and Microsoft sign-ins have tests of their own.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { adb, app, connect, downloads, files, front, inFront, open, paper, picture, press, publish, seen, shell, test, touch, until, wait, write } from './phone.js'

const key = createHash('sha256').update(readFileSync(paper)).digest('hex')
// The intent of an app that opens or shares a PDF with Folio
const give = (action, extra) =>
  `-a android.intent.action.${action} -t application/pdf ${extra} --grant-read-uri-permission -n ${app}/io.github.asifsiddique64.folio.OpenActivity`

await test('files', 'File picker, names, folders, saving and sharing', async () => {
  shell(`rm -f ${downloads}*.pdf`)
  await publish('1234.56789v3.pdf')
  let { page, click } = await open({ fresh: true })
  const names = () => page.evaluate(() => JSON.parse(localStorage['folio:list'] || '[]').map((f) => f.name))
  const library = async () => {
    await click('Menu')
    await click('My library')
  }
  await click('Open PDF')
  await until(() => /documentsui/.test(front()))
  await touch('text="1234.56789v3.pdf"')
  await page.waitForFunction(() => !document.querySelector('h1').textContent.includes('Whale'))
  const title = await page.locator('h1').innerText()
  assert.deepEqual(await names(), [title])
  // Nothing happens when the reader comes back without a file, and the button works again.
  await click('Open PDF')
  await until(() => /documentsui/.test(front()))
  press('BACK')
  await until(() => inFront())
  await library()
  await click('New folder')
  await page.getByLabel('Name', { exact: true }).fill('Vision')
  await click('Create folder')
  await page.locator('.branch.all button').click()
  await click('Edit paper ' + title)
  await write(page.locator('.bookEdit input'), 'Residual networks')
  await page.locator('.bookEdit select').selectOption('Vision')
  await click('Save')
  await click('Edit paper Residual networks')
  // A copy for the reader
  await click('Save a copy of the PDF')
  await until(() => /documentsui/.test(front()))
  await touch('resource-id="android:id/button1"')
  await until(() => inFront())
  await until(() => shell(`sha256sum "${downloads}Residual networks.pdf" || true`).startsWith(key))
  // Another app gets the file and its name.
  await click('Share the PDF')
  await until(() => /(resolver|chooser)/i.test(front()))
  await seen('Residual networks.pdf')
  picture('share')
  press('BACK')
  await until(() => inFront())
  // The PDF is a file of the app. It is still there after a restart, and gone when it is removed.
  assert.equal(files('papers'), key + '.pdf')
  ;({ page, click } = await open())
  assert.equal(await page.locator('h1').innerText(), title)
  await library()
  await page.locator('.libraryitem').filter({ hasText: 'Residual networks' }).waitFor()
  await click('Edit paper Residual networks')
  await click('Remove')
  await click('Remove')
  await until(() => files('papers') === '')
})

await test('tabs', 'Select several PDFs in the Android file picker', async () => {
  await publish('Patterns.pdf')
  const whale = downloads + 'Whale.pdf'
  adb('push', fileURLToPath(new URL('../../iphone/public/sample.pdf', import.meta.url)), whale)
  shell('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://' + whale)
  const { page, click } = await open({ fresh: true })
  await click('PDF')
  await click('Next page')
  await click('Open PDF')
  await until(() => /documentsui/.test(front()))
  const [l, t, r, b] = await seen('text="Patterns.pdf"')
  const point = ((l + r) >> 1) + ' ' + ((t + b) >> 1)
  shell('input swipe ' + point + ' ' + point + ' 750')
  await touch('text="Whale.pdf"')
  await touch('resource-id="com.google.android.documentsui:id/action_menu_select"')
  await page.getByRole('tab').nth(2).waitFor()
  await page.getByRole('tab', { name: 'Sample paper' }).click()
  assert.equal(await page.getByLabel('Page', { exact: true }).inputValue(), '2')
  await click('Close tab Sample paper')
  assert.equal(await page.getByRole('tab').count(), 2)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['folio:list']).length), 2)
})

await test('apps', 'PDFs from other apps', async () => {
  shell(`rm -f ${downloads}*.pdf`)
  const address = await publish('From-mail.pdf')
  // Folio is not running. It must open with this paper and not with the sample.
  const { page, click } = await open({ fresh: true, start: give('VIEW', '-d ' + address) })
  await page.waitForFunction(() => !document.querySelector('h1').textContent.includes('Whale'))
  const title = await page.locator('h1').innerText()
  await click('Menu')
  await page.locator('.chapter').first().click()
  // Folio is running. The same paper again keeps its place in the list.
  shell('am start ' + give('SEND', `--eu android.intent.extra.STREAM ${address}`))
  await wait(1500)
  assert.equal(await page.locator('h1').innerText(), title)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['folio:list']).length), 1)
  assert.equal(shell(`dumpsys activity activities | grep -c "Hist .*${app}/.*MainActivity"`), '1')
  // A file that is not a PDF
  shell('am start ' + give('VIEW', '-d ' + (await publish('wrong.pdf', 'hello'))))
  await page.locator('.notice').filter({ hasText: 'This file is not a PDF.' }).waitFor()
  assert.equal(await page.locator('h1').innerText(), title)
  // An address that another app may not pass on
  shell('am start ' + give('VIEW', '-d content://com.example.nothing/1'))
  await page.locator('.notice').filter({ hasText: 'Folio could not read this PDF.' }).waitFor()
})

await test('crash', 'Android ends the page', async () => {
  let { device, page, click } = await open({ fresh: true })
  const title = () => page.locator('h1').innerText()
  const place = () => page.evaluate(() => document.querySelector('.scroll').scrollTop)
  const running = shell('pidof ' + app)
  const end = async () => {
    await device.close()
    // Newer versions of Android say to which app the process of a page belongs.
    const all = shell('ps -A -o PID,NAME | grep sandboxed_process').split('\n')
    const own = all.filter((line) => line.includes(app + ':'))
    shell('su 0 kill -9 ' + (own.length ? own : all).map((line) => parseInt(line)).join(' '))
    await wait(2000)
    ;({ device, page, click } = await connect())
  }
  // It comes back by itself, at the same place.
  await page.locator('article h2').filter({ hasText: 'Discussion' }).scrollIntoViewIfNeeded()
  await wait(700)
  const before = await place()
  await wait(9000)
  await end()
  assert.ok(Math.abs((await place()) - before) < 500)
  await click('Play')
  await page.locator('.moving').first().waitFor({ state: 'attached' })
  await click('Pause')
  // When it stops again right after that, the paper may be the reason.
  const sample = await title()
  shell('am start ' + give('VIEW', '-d ' + (await publish('From-mail.pdf'))))
  await until(async () => (await title()) !== sample)
  const last = await title()
  await wait(8000)
  await end()
  assert.equal(await title(), last)
  await end()
  assert.equal(await title(), sample)
  await page.locator('.notice').filter({ hasText: 'Android has stopped Folio twice.' }).waitFor()
  assert.equal(shell('pidof ' + app), running)
})
process.exit()
