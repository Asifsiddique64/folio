// The steps of tap.mjs, the same in both projects. They need the sample paper, not yet played.
import assert from 'node:assert/strict'

// `swipe` moves a finger from one height to another, if the phone can do that itself.
export async function tapping(page, { touch = false, sound = true, swipe } = {}) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const position = () => page.getByLabel('Narration position').inputValue()
  // Where the text is once it has stopped moving.
  const top = () =>
    page.evaluate(async () => {
      const root = document.querySelector('.scroll')
      let last
      while (last !== root.scrollTop) {
        last = root.scrollTop
        await new Promise((done) => setTimeout(done, 150))
      }
      return last
    })
  // The middle of a word in Reader, after scrolling to it.
  const spot = async (word) => {
    await top()
    return page.evaluate((word) => {
      const node = [...document.querySelectorAll('[data-block] span')]
        .flatMap((s) => [...s.childNodes])
        .find((n) => n.data.includes(word))
      node.parentElement.scrollIntoView({ block: 'center' })
      const range = document.createRange()
      range.setStart(node, node.data.indexOf(word))
      range.setEnd(node, node.data.indexOf(word) + word.length)
      const { x, y, width, height } = range.getClientRects()[0]
      return [x + width / 2, y + height / 2]
    }, word)
  }
  const press = (at) => (touch ? page.touchscreen : page.mouse)[touch ? 'tap' : 'click'](...at)
  const tap = async (word) => press(await spot(word))
  // Wait until the narrator is at a sentence. It is "spoken" or, while paused, "ready".
  const shown = (look, sentence, timeout = 30000) =>
    page.waitForFunction(
      ([look, sentence]) => {
        const nodes = [...document.querySelectorAll('article .' + look)]
        return nodes.map((n) => n.textContent).join('').trim() === sentence
      },
      [look, sentence],
      { timeout },
    )
  const passage = async () => {
    await click('Narrator settings')
    const text = await page.locator('.now p').innerText()
    await click('Close')
    return text
  }
  const stays = async (action) => {
    const before = await position()
    await action()
    await page.waitForTimeout(400)
    assert.equal(await position(), before)
  }
  const researchers =
    'For researchers listening to male humpback whales, the puzzle has a geographic dimension.'
  const orchestra =
    'Imagine listening to an orchestra in which every musician plays the same tune, but nobody has a written score.'
  const later = 'Come back a year later and the tune has changed.'
  const puzzle = 'The puzzle is how the musicians manage to stay together.'
  const matters = 'The timing matters.'

  // Paused: the sentence is marked, and Play starts there.
  assert.equal(await page.locator('article .ready').count(), 0)
  await tap('geographic')
  // A finger does not have to wait for a second tap.
  if (touch) assert.ok(await page.locator('article .ready').count())
  await shown('ready', researchers)
  assert.equal(await button('Play').count(), 1)
  assert.equal(await passage(), researchers)

  // Clicks that are not meant for the narrator: one that removes a selection, a double click
  // and one that brings the window to the front.
  const selected = () => page.evaluate(() => window.getSelection().toString().trim())
  await stays(async () => {
    await page.evaluate(() => window.getSelection().selectAllChildren(document.querySelector('article h2')))
    assert.equal(await selected(), 'Abstract')
    await tap('orchestra')
  })
  assert.equal(await selected(), '')
  if (!touch) {
    await stays(async () => page.mouse.dblclick(...(await spot('orchestra'))))
    assert.equal(await selected(), 'orchestra')
    await stays(() => tap('neighbors'))
    await stays(async () => {
      await page.evaluate(() => {
        const front = () => window.dispatchEvent(new Event('focus'))
        window.addEventListener('pointerdown', front, { capture: true, once: true })
      })
      await tap('orchestra')
    })
  }
  // Text that is not read aloud, and the highlighter.
  await stays(() => tap('Garland'))
  await page.locator('.notice').filter({ hasText: 'The narrator skips this part.' }).click()
  await click('Highlighter')
  await stays(() => tap('timing'))
  await click('Done highlighting')
  assert.equal(await page.locator('article span[data-mark]', { hasText: matters }).count(), 1)
  await shown('ready', researchers)

  // In PDF, one line can have parts of several sentences.
  await tap('orchestra')
  await shown('ready', orchestra)
  await click('PDF')
  await page.locator('.line.ready').first().waitFor()
  const line = page.locator('.line[data-line="9"]').nth(1)
  for (const [share, sentence] of [
    [0.9, puzzle],
    [0.5, later],
    [0.1, orchestra],
    [0.6, later],
  ]) {
    await line.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await line.boundingBox()
    await press([x + width * share, y + height / 2])
    await page.waitForTimeout(400)
    assert.equal(await passage(), sentence)
    assert.match(await line.getAttribute('class'), /ready/)
  }
  await click('Reader')
  await shown('ready', later)

  if (!sound) return
  // Playing: the narrator goes on from the tapped sentence.
  await page.evaluate(() => {
    window.played = []
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.played.push(this.buffer)
      return start.apply(this, args)
    }
  })
  const played = () => page.evaluate(() => window.played.length)
  await tap('orchestra')
  await click('Play')
  await shown('spoken', orchestra)
  await page.waitForFunction(() => window.played.length === 1, null, { timeout: 40000 })
  await shown('spoken', later)
  await tap('orchestra')
  await shown('spoken', orchestra, 1000)
  // What was just heard is played again, not prepared again. Another sentence may already wait after it.
  await page.waitForFunction(() => window.played.lastIndexOf(window.played[0]) > 0, null, { timeout: 1000 })
  assert.equal(await button('Pause').count(), 1)

  // Whoever scrolls away to look for a sentence is left alone, until they use the narrator.
  const start = await top()
  if (swipe) await swipe(480, 100)
  else if (touch) {
    const finger = await page.context().newCDPSession(page)
    const move = (type, ...ys) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints: ys.map((y) => ({ x: 190, y })) })
    await move('touchStart', 480)
    for (let y = 460; y >= 100; y -= 40) await move('touchMove', y)
    await move('touchEnd')
  } else await page.mouse.wheel(0, 1200)
  await page.waitForTimeout(100)
  const place = await top()
  assert.ok(place > start + 1000)
  await shown('spoken', later)
  await page.waitForTimeout(700)
  assert.equal(await top(), place)
  await page.keyboard.press('ArrowDown')
  await click('Next sentence')
  const back = (place) => document.querySelector('.scroll').scrollTop < place - 300
  await page.waitForFunction(back, place, { timeout: 2000 })

  // A highlight offers to listen from there.
  await click('Pause')
  assert.equal(await page.locator('article .spoken, article .ready').count(), 0)
  const count = await played()
  await tap('timing')
  await click('Listen from here')
  await shown('spoken', matters)
  await page.waitForFunction((n) => window.played.length > n, count, { timeout: 30000 })
  await click('Pause')
}
