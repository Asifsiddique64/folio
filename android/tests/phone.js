// Connects a test to Folio on an emulated phone that is already running, see docs/DEVELOPMENT.md.
// PHONE selects one of several, APP=io.github.asifsiddique64.folio the real app instead of the test version.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { _android } = createRequire(new URL('../../iphone/package.json', import.meta.url))('playwright')
const tool = join(process.env.ANDROID_HOME, 'platform-tools/adb')
const run = (...args) => execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 1e9 }).replaceAll('\r', '').trim()
const serial = process.env.PHONE || run('devices').match(/^(emulator-\d+)\tdevice$/m)?.[1]
// The tests delete the papers of the app.
if (!serial?.startsWith('emulator-')) throw Error('Start an emulated phone. The tests do not use a real one.')

export const app = process.env.APP || 'io.github.asifsiddique64.folio.test'
export const activity = 'io.github.asifsiddique64.folio.MainActivity'
const origin = 'https://appassets.androidplatform.net/'
export const adb = (...args) => run('-s', serial, ...args)
export const shell = (command) => adb('shell', command)
export const wait = (ms) => new Promise((done) => setTimeout(done, ms))
export async function until(check, ms = 10000) {
  for (const end = Date.now() + ms; ; await wait(150)) {
    const found = await check()
    if (found) return found
    if (Date.now() > end) throw Error('Timed out: ' + check)
  }
}
// Puts the paper into the downloads of the phone, or another `text`. Android gives other apps an
// address of the file in its list of media.
export const paper = fileURLToPath(new URL('../../examples/Test-paper.pdf', import.meta.url))
export const downloads = '/sdcard/Download/'
export async function publish(name, text) {
  if (text) shell(`echo ${text} > ${downloads}${name}`)
  else adb('push', paper, downloads + name)
  shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${downloads}${name}`)
  const list = `content query --uri content://media/external/file --projection _id --where "_data LIKE '%/${name}'"`
  const [, id] = await until(() => shell(list).match(/_id=(\d+)/))
  return 'content://media/external/file/' + id
}
// The keyboard may still hold the last word of a field. Then the first try replaces only that.
export async function write(field, text) {
  for (let i = 0; i < 3 && (await field.inputValue()) !== text; i++) await field.fill(text)
}
// A folder inside of the app
export const files = (folder) => shell(`su 0 ls /data/data/${app}/files/${folder}`)
export const press = (...keys) => shell('input keyevent ' + keys.map((key) => 'KEYCODE_' + key).join(' '))
// Where Android itself shows something, by a part of its text or ID.
export async function seen(what) {
  const node = await until(() => {
    const screen = shell('uiautomator dump /data/local/tmp/screen.xml > /dev/null 2>&1; cat /data/local/tmp/screen.xml')
    return screen.match(/<node [^>]*>/g)?.find((node) => node.includes(what))
  })
  return node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number)
}
// Touches it and returns how to touch the same place again.
export async function touch(what) {
  const [left, top, right, bottom] = await seen(what)
  const again = () => shell(`input tap ${(left + right) >> 1} ${(top + bottom) >> 1}`)
  again()
  return again
}
export const front = () => shell('dumpsys activity activities').match(/ResumedActivity[:=] ?ActivityRecord\{\S+ \S+ (\S+)/)?.[1] || ''
export const inFront = () => front().startsWith(app + '/')

const results = new URL('../test-results/', import.meta.url)
mkdirSync(results, { recursive: true })
export const errors = []
let device
export const version = Number(shell('getprop ro.build.version.release'))
export function picture(name) {
  const data = execFileSync(tool, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 1e9 })
  writeFileSync(new URL(name + '-' + version + '.png', results), data)
}

// Starts Folio, with an empty library if `fresh`, and returns its page and helpers.
export async function open({ fresh = false, start = `-n ${app}/${activity}` } = {}) {
  if (device) {
    // Android writes the storage of a page about one second later.
    if (!fresh) await wait(2000)
    await device.close().catch(() => {})
  }
  press('WAKEUP')
  shell('wm dismiss-keyguard')
  shell(fresh ? 'pm clear ' + app : 'am force-stop ' + app)
  shell('am start -W ' + start)
  return connect()
}
export async function connect() {
  // Playwright knows the page only if it exists before the connection.
  await until(() => shell('cat /proc/net/unix').includes('webview_devtools_remote_' + shell('pidof ' + app + ' || true')))
  device = (await _android.devices()).find((each) => each.serial() === serial)
  const id = Number(shell('pidof ' + app))
  const view = await until(() => device.webViews().find((each) => each.pid() === id))
  const page = await view.page()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  // The tests of the cloud let some requests to other servers fail.
  const failed = (m) => /^Failed to load/.test(m.text()) && !m.location().url.startsWith(origin)
  page.on('console', (m) => m.type() === 'error' && !failed(m) && errors.push(m.text()))
  // A tap through Android itself. WebView waits with an imitated one for a second tap.
  const scale = await page.evaluate(() => devicePixelRatio)
  const tap = async (x, y) => {
    const at = [x, y].map((n) => String(Math.round(n * scale)))
    // The command of older versions does not say that it is a finger. The screen itself does.
    if (version < 15) for (const down of ['1', '0']) adb('emu', 'event', 'mouse', ...at, '0', down)
    else shell('input tap ' + at.join(' '))
    await wait(100) // until the page has it
  }
  Object.defineProperty(page, 'touchscreen', { value: { tap } })
  const swipe = async (from, to) =>
    void shell(`input swipe ${[190, from, 190, to].map((n) => Math.round(n * scale)).join(' ')} 90`)
  await page.locator('h1').first().waitFor()
  // The first moments after the start are slower than the rest.
  await wait(1200)
  const button = (name) => page.getByRole('button', { name, exact: true })
  return { device, page, button, swipe, click: (name) => button(name).click() }
}
// One part of a test. `node reader.mjs pages` runs only the part with this name. Without a name all of
// them run, except those that are marked with `alone`. `after` tidies up in any case.
export async function test(part, name, steps, { after, seconds = 90, alone } = {}) {
  const wanted = process.argv[2]
  if (wanted ? wanted !== part : alone) return
  let timer
  const late = new Promise((_, stop) => (timer = setTimeout(() => stop(Error('Took too long')), seconds * 1000)))
  errors.length = 0
  try {
    await Promise.race([steps(), late])
    if (errors.length) throw Error('Errors in the page: ' + errors.join(' | '))
    console.log(name + ' passed')
  } catch (e) {
    console.error(name + ' failed', e, errors)
    process.exitCode = 1
    picture('failed')
  }
  clearTimeout(timer)
  after?.()
}
