// The narrator: its buttons outside of Folio, the sound of other apps, the screen off, and all voices.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { command, prepare, restore, tab } from './browser.js'
import { activity, adb, app, files, inFront, open, picture, press, shell, test, touch, until, wait } from './phone.js'

// The buttons of a headset
const media = (action) => press('MEDIA_' + action.toUpperCase())
// What Android knows about the narrator: PLAYING, PAUSED or nothing. Older versions say it with a number.
function session() {
  const all = shell('dumpsys media_session')
  const at = all.indexOf('package=' + app + '\n')
  const state = at < 0 ? '' : all.slice(at).match(/state=PlaybackState \{state=(\w+)/)?.[1] || ''
  return { 2: 'PAUSED', 3: 'PLAYING' }[state] || state
}
const serving = () => /isForeground=true/.test(shell(`dumpsys activity services ${app}/${activity.replace('MainActivity', 'Narration')}`))
const awake = () => shell('dumpsys power | grep -c "PARTIAL_WAKE_LOCK.*Folio:narrator" || true') !== '0'
const back = () => shell(`am start -n ${app}/${activity}`)
const plays = (page) => page.locator('button[aria-label=Pause]').waitFor()
const pauses = (page) => page.locator('button[aria-label=Play]').waitFor()
const spoken = (page) => page.evaluate(() => [...document.querySelectorAll('article .spoken')].map((n) => n.innerText).join(' '))

await test('buttons', 'Narrator buttons, notification, headset and swiping Folio away', async () => {
  const { page, click } = await open({ fresh: true })
  assert.ok(!serving())
  await click('Play')
  await plays(page)
  await until(() => session() === 'PLAYING')
  assert.ok(serving() && awake())
  // A headset
  media('pause')
  await pauses(page)
  await until(() => session() === 'PAUSED' && !awake())
  assert.ok(serving())
  media('play')
  await plays(page)
  await until(() => session() === 'PLAYING' && awake())
  const first = await until(() => spoken(page))
  media('next')
  const second = await until(async () => ((text) => text && text !== first && text)(await spoken(page)))
  media('previous')
  await until(async () => ![second, ''].includes(await spoken(page)))
  // The headset is unplugged.
  shell('su 0 am broadcast -a android.media.AUDIO_BECOMING_NOISY')
  await pauses(page)
  // The notification
  shell('cmd statusbar expand-notifications')
  await wait(1200)
  picture('notification')
  const again = await touch('content-desc="Play"')
  await until(() => session() === 'PLAYING')
  await wait(800)
  again()
  await until(() => session() === 'PAUSED')
  shell('cmd statusbar collapse')
  // The lock screen
  shell('locksettings set-disabled false')
  press('SLEEP')
  await wait(800)
  press('WAKEUP')
  await wait(1200)
  picture('lock-screen')
  media('play')
  await until(() => session() === 'PLAYING')
  shell('wm dismiss-keyguard')
  await until(() => !/isKeyguardShowing=true|mKeyguardShowing=true/.test(shell('dumpsys activity activities')) && inFront())
  await wait(1500)
  // Swiping Folio away ends the narrator.
  press('APP_SWITCH')
  await wait(2500)
  picture('recents')
  const [width, height] = shell('wm size').match(/\d+/g).map(Number)
  shell(`input swipe ${width / 2} ${height * 0.55} ${width / 2} ${height * 0.05} 120`)
  await until(() => session() === '' && !serving() && !awake())
})

await test('others', 'Sound of another app', async () => {
  prepare()
  // Two sounds: a short one, after which the narrator goes on, and a long one that takes over.
  const sound = (seconds) => {
    const wav = Buffer.alloc(44 + seconds * 16000)
    wav.write('RIFF', 0)
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    ;[1, 1].forEach((n, i) => wav.writeUInt16LE(n, 20 + 2 * i))
    wav.writeUInt32LE(8000, 24)
    wav.writeUInt32LE(16000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(wav.length - 44, 40)
    for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(Math.sin(i / 8) * 900, i)
    return wav
  }
  const server = createServer((request, response) => {
    const [, seconds] = request.url.match(/^\/(\d+)\.wav/) || []
    if (seconds) return response.writeHead(200, { 'Content-Type': 'audio/wav' }).end(sound(Number(seconds)))
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Sound</title>Sound')
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  const port = server.address().port
  adb('reverse', 'tcp:' + port, 'tcp:' + port)
  const { page, click } = await open({ fresh: true })
  await click('Play')
  await until(() => session() === 'PLAYING')
  shell(`am start -a android.intent.action.VIEW -d http://localhost:${port}/ com.android.chrome`)
  const other = await tab('http://localhost:' + port)
  assert.equal(session(), 'PLAYING')
  const play = (seconds) =>
    command(other, 'Runtime.evaluate', { expression: `new Audio('/${seconds}.wav').play()`, userGesture: true })
  await play(3)
  await until(() => session() === 'PAUSED')
  await until(() => session() === 'PLAYING')
  await play(20)
  await until(() => session() === 'PAUSED')
  await wait(3000)
  assert.equal(session(), 'PAUSED')
  // The reader comes back and goes on.
  back()
  await until(() => inFront())
  await click('Play')
  await until(() => session() === 'PLAYING')
  await plays(page)
}, { after: restore })

// Needs more than two minutes, so it runs only on request.
await test('whole', 'A whole paper with the screen off', async () => {
  const { page, click } = await open({ fresh: true })
  await click('Playback speed')
  await click('2×')
  await page.evaluate(() => {
    window.heard = []
    window.gaps = []
    let end
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      if (end) window.gaps.push(when - end)
      end = when + this.buffer.duration - offset
      return start.call(this, when, offset)
    }
    new MutationObserver(() => {
      const text = [...document.querySelectorAll('article .spoken')].map((n) => n.innerText).join(' ')
      if (text && window.heard.at(-1) !== text) window.heard.push(text)
    }).observe(document.querySelector('article'), { subtree: true, childList: true, attributes: true })
  })
  await click('Play')
  await until(() => session() === 'PLAYING')
  // The phone lies on the table, without its charger and in its deepest sleep.
  shell('dumpsys battery unplug')
  press('SLEEP')
  await wait(3000)
  shell('dumpsys deviceidle force-idle')
  await until(() => session() === 'PAUSED', 220000)
  assert.match(shell('dumpsys power | grep -m1 mWakefulness='), /Asleep|Dozing/)
  const { heard, gaps } = await page.evaluate(() => ({ heard: window.heard, gaps: window.gaps }))
  console.log(heard.length + ' segments, longest pause between two ' + Math.max(...gaps).toFixed(2) + ' s')
  assert.match(heard.at(-1), /Listening at both scales/)
  assert.equal(heard.length, 44)
  assert.ok(Math.max(...gaps) < 0.3)
}, {
  alone: true,
  seconds: 280,
  after: () => shell('dumpsys deviceidle unforce; dumpsys battery reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard'),
})

const offline = (on) => shell('cmd connectivity airplane-mode ' + (on ? 'enable' : 'disable'))
async function tries(page, click, voices) {
  for (const voice of voices) {
    await click('Narrator settings')
    await page.locator('.dialog select').first().selectOption(voice)
    await click('Back to title')
    await click('Close')
    const start = Date.now()
    await click('Play')
    await page.locator('.moving, .notice').first().waitFor({ state: 'attached', timeout: 30000 })
    assert.equal(await page.locator('.notice').count(), 0)
    console.log(voice + ' speaks after ' + ((Date.now() - start) / 1000).toFixed(1) + ' s')
    await click('Pause')
  }
}
await test('pack', 'US voices, downloaded once and used without internet', async () => {
  let { page, click } = await open({ fresh: true })
  await click('Narrator settings')
  await click('Download US voices')
  // Android repeats a download that was interrupted, but it takes its time.
  await page.getByText('US voices installed').or(page.getByRole('alert')).first().waitFor({ timeout: 240000 })
  assert.equal(await page.locator('.dialog select').first().inputValue(), 'sarah')
  await click('Close')
  ;({ page, click } = await open())
  offline(true)
  await tries(page, click, ['sarah', 'heart', 'michael', 'ai'])
  // Removing them frees the space.
  assert.match(files('voices'), /\.onnx$/)
  await click('Narrator settings')
  await click('Remove voice download')
  await until(() => files('voices') === '')
}, { alone: true, seconds: 330, after: () => offline(false) })

await test('device', 'Voices of the phone', async () => {
  const { page, click } = await open({ fresh: true })
  offline(true)
  await click('Narrator settings')
  const list = page.locator('.dialog select').first()
  const names = await until(async () => {
    const all = await list.locator('option').evaluateAll((all) => all.map((each) => [each.value, each.textContent]))
    return all.some(([, name]) => /^Device voice \d/.test(name)) && all
  })
  console.log(names.map(([, name]) => name).join(', '))
  await click('Close')
  await tries(page, click, ['device', names.at(-1)[0]])
}, { after: () => offline(false) })
process.exit()
