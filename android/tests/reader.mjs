// Reading: taps on sentences, the pages of the PDF, turning the phone, the back button and the keyboard.
import assert from 'node:assert/strict'
import { paging } from '../../iphone/tests/paging.js'
import { tapping } from '../../iphone/tests/tapping.js'
import { touches } from '../../iphone/tests/touches.js'
import { activity, app, inFront, open, picture, press, shell, test, until, version, wait } from './phone.js'

const turn = (side) => shell('settings put system accelerometer_rotation 0; settings put system user_rotation ' + side)
await test('taps', 'Taps in Reader and PDF', async () => {
  const { page, swipe } = await open({ fresh: true })
  await tapping(page, { touch: true, swipe })
})
await test('pages', 'Scrolling, zooming and turning the phone', async () => {
  const { page } = await open({ fresh: true })
  await paging(page, {
    ...(await touches(page)),
    resize: async (on) => {
      turn(on ? 1 : 0)
      await page.waitForFunction((on) => innerWidth > innerHeight === on, on)
    },
  }).finally(() => turn(0))
})
const bars = (kind) =>
  shell('cmd overlay enable-exclusive --user 0 --category com.android.internal.systemui.navbar.' + kind)
const usual = shell('settings get secure navigation_mode') === '0' ? 'threebutton' : 'gestural'
const space = (page) => page.evaluate(() => {
  const style = getComputedStyle(document.documentElement)
  return ['--safe-top', '--safe'].map((name) => parseFloat(style.getPropertyValue(name)))
})
await test('fullscreen', 'Full screen PDF, system bars and Back', async () => {
  const { page, click } = await open({ fresh: true })
  const before = await space(page)
  await click('PDF')
  await click('Next page')
  await click('Zoom in')
  await click('Full screen')
  await until(async () => (await space(page)).every((n) => n === 0))
  assert.equal(await page.locator('.toolbar').isVisible(), false)
  assert.equal(await page.locator('.narrator').isVisible(), false)
  assert.equal(await page.evaluate(() => document.querySelector('.pdf').clientHeight), await page.evaluate(() => innerHeight))
  press('BACK')
  await until(async () => String(await space(page)) === String(before))
  assert.ok(inFront())
  assert.equal(await page.getByLabel('Page', { exact: true }).inputValue(), '2')
  await page.getByText('125%', { exact: true }).waitFor()
  await click('Full screen')
  await click('Exit full screen')
  await until(async () => String(await space(page)) === String(before))
})
// Android 10 starts every window again then, whatever the app says.
if (version > 10) await test('system', 'A change of the whole system', async () => {
  bars('gestural')
  const { page, click } = await open({ fresh: true })
  const gestures = (await space(page))[1]
  await click('Play')
  await page.locator('.moving').first().waitFor({ state: 'attached' })
  // Buttons at the bottom of the screen, as after a new wallpaper, reach all windows that are open.
  bars('threebutton')
  await until(async () => (await space(page))[1] > gestures + 10)
  await wait(1500)
  picture('buttons')
  assert.equal(await page.locator('button[aria-label=Pause]').count(), 1)
  bars('gestural')
  await until(async () => (await space(page))[1] === gestures)
}, { after: () => bars(usual) })
await test('window', 'Back button, keyboard, theme and restart', async () => {
  let { page, click, button } = await open({ fresh: true })
  assert.ok((await space(page)).every((n) => n > 10 && n < 80), 'no space for the bars of the system')
  // Back closes what lies on top, one after the other, and then leaves Folio.
  await click('Menu')
  await click('My library')
  await page.locator('.bookDialog').waitFor()
  press('BACK')
  await page.locator('.bookDialog').waitFor({ state: 'detached' })
  assert.ok(inFront())
  press('BACK')
  await until(() => !inFront())
  shell(`am start -n ${app}/${activity}`)
  await until(() => inFront())
  // The keyboard makes the page smaller and does not cover it.
  const height = await page.evaluate(() => innerHeight)
  await click('Menu')
  await click('Find in paper')
  const field = await page.getByPlaceholder('Find in paper').boundingBox()
  const scale = await page.evaluate(() => devicePixelRatio)
  shell(`input tap ${Math.round((field.x + 60) * scale)} ${Math.round((field.y + field.height / 2) * scale)}`)
  await page.waitForFunction((height) => innerHeight < height - 150, height)
  assert.equal((await space(page))[1], 0)
  shell('input text whale')
  await page.waitForSelector('article .found')
  picture('keyboard')
  press('BACK')
  await page.waitForFunction((height) => innerHeight === height, height)
  press('BACK')
  await page.getByPlaceholder('Find in paper').waitFor({ state: 'detached' })
  // The theme and the place survive a restart.
  await click('Reading settings')
  await click('Dark')
  await click('Close')
  await page.locator('article h2').filter({ hasText: 'Discussion' }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  const place = await page.evaluate(() => document.querySelector('.scroll').scrollTop)
  assert.ok(place > 1000)
  ;({ page, click, button } = await open())
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
  await page.waitForFunction((place) => Math.abs(document.querySelector('.scroll').scrollTop - place) < 500, place)
  picture('dark')
})
process.exit()
