// The steps of pages.mjs, the same in both projects. They need the sample paper, not yet played.
import assert from 'node:assert/strict'

export async function paging(page, { finger, pinch, sound = true, resize }) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const position = () => page.getByLabel('Narration position').inputValue()
  const near = (a, b, by = 4) => assert.ok(Math.abs(a - b) <= by, a + ' should be about ' + b)
  // What the view shows once it has come to rest.
  const view = () =>
    page.evaluate(async () => {
      const root = document.querySelector('.scroll.pdf')
      for (let last; last !== root.scrollTop + ' ' + root.scrollLeft; ) {
        last = root.scrollTop + ' ' + root.scrollLeft
        await new Promise((done) => setTimeout(done, 130))
      }
      const { left: x, top: y, bottom, right } = root.getBoundingClientRect()
      const sheets = [...root.querySelectorAll('.sheet')]
      const at = (node) => {
        const { left, top, right, bottom } = node.getBoundingClientRect()
        return { left: left - x, top: top - y, right: right - x, bottom: bottom - y }
      }
      const lines = [...root.querySelectorAll('.line')].map((l) => ({ id: +l.dataset.line, ...at(l) }))
      return {
        x,
        y,
        bottom,
        right,
        left: root.scrollLeft,
        top: root.scrollTop,
        width: root.clientWidth,
        height: root.clientHeight,
        hidden: root.scrollWidth - root.clientWidth,
        bar: root.offsetHeight - root.clientHeight,
        player: document.querySelector('.narrator').getBoundingClientRect().top,
        tools: document.querySelector('.pdfTools').getBoundingClientRect().left,
        page: Number(document.querySelector('[aria-label="Page"]').value),
        drawn: sheets.flatMap((s, i) => (s.querySelector('canvas') ? [i + 1] : [])),
        sheets: sheets.map(at),
        lines,
        spoken: lines[[...root.querySelectorAll('.line')].findIndex((l) => l.matches('.spoken'))],
      }
    })
  const line = ({ lines }, id) => lines.find((l) => l.id === id)
  // With the wheel or a finger, then wait.
  const move = async (dx, dy) => {
    const { x, y, width, height } = await view()
    const middle = [x + width / 2, y + height / 2]
    if (finger) await finger.scroll(...middle, dx, dy)
    else {
      await page.mouse.move(...middle)
      await page.mouse.wheel(dx, dy)
    }
    return view()
  }
  const drag = async (from, to) => {
    if (finger?.drag) return finger.drag(from, to)
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 6 })
    await page.mouse.up()
  }
  const zoom = async (name, times) => {
    for (let i = 0; i < times; i++) await click(name)
  }

  // The pages end above the player, so nothing of them is hidden.
  await click('PDF')
  await page.locator('.sheet canvas').first().waitFor()
  let now = await view()
  assert.equal(now.page, 1)
  assert.ok(now.bottom <= now.player, 'The player covers the pages')
  assert.equal(now.hidden, 0)

  // Scrolling goes on with the next page. It does not move the narrator.
  const before = await position()
  for (let i = 0; now.page === 1; i++) {
    assert.ok(i < 9, 'Page 2 does not follow')
    now = await move(0, 300)
  }
  assert.equal(now.page, 2)
  assert.ok(now.drawn.includes(2))
  for (let last; last !== now.top; now = await move(0, 700)) last = now.top
  assert.equal(now.page, 3)
  near(now.sheets[2].bottom, now.height - 24, 14)
  assert.equal(await position(), before)

  // The buttons and the list show a page from its top, even while the pages are still moving.
  await click('Previous page')
  now = await view()
  assert.equal(now.page, 2)
  near(now.sheets[1].top, 8)
  await page.evaluate(async () => {
    const root = document.querySelector('.scroll.pdf')
    root.scrollTo({ top: root.scrollHeight, behavior: 'smooth' })
    await new Promise((done) => setTimeout(done, 100))
    root.scrollBy(0, 9)
    document.querySelector('[aria-label="Previous page"]').click()
  })
  now = await view()
  near(now.sheets[now.page - 1].top, 8)
  await page.getByLabel('Page', { exact: true }).selectOption('1')
  near((await view()).sheets[0].top, 8)
  await click('Next page')
  // The number is the one of the page that fills most of the view.
  now = await move(0, -100)
  assert.ok(now.sheets[0].bottom > 40)
  assert.equal(now.page, 2)

  // Zooming keeps the place at the top, and shows the text from its left edge.
  now = await move(0, 270)
  const seen = now.lines.find((l) => l.top > 0 && l.id > 14)
  const { tools } = now
  await zoom('Zoom in', 4)
  now = await view()
  near(line(now, seen.id).top, seen.top * 2, 8)
  assert.ok(line(now, 19).left > 0 && line(now, 19).left < 60)
  assert.equal(now.page, 2)
  assert.ok(now.hidden > 200)

  // To the side with the wheel or a finger, and with the bar, which nothing covers.
  const { left } = now
  now = await move(120, 0)
  assert.ok(now.left > left + 80)
  now = await move(2 * now.hidden, 0)
  near(now.left, now.hidden, 1)
  assert.ok(now.sheets[1].right <= now.width)
  assert.equal(now.tools, tools)
  assert.equal(await page.locator('.sideBar').count(), now.bar ? 0 : 1)
  const share = (now.left + now.width / 2) / (now.width + now.hidden)
  const grip = now.bar
    ? [now.x + 16 + share * (now.width - 32), now.bottom - now.bar / 2]
    : await page.evaluate(() => {
        const { x, y, width, height } = document.querySelector('.sideBar b').getBoundingClientRect()
        return [x + width / 2, y + height / 2]
      })
  assert.ok(grip[1] < now.player && grip[1] < (await page.evaluate(() => innerHeight)))
  await drag(grip, [grip[0] - 60, grip[1]])
  const pulled = await view()
  near(now.left - pulled.left, (60 * (now.width + now.hidden)) / now.width, 30)
  assert.equal(pulled.top, now.top)

  // Back to the whole page, the place is still the same.
  await click('200%')
  now = await view()
  assert.equal(now.hidden, 0)
  assert.equal(await page.locator('.sideBar').count(), 0)
  near(line(now, seen.id).top, seen.top, 6)

  // Two fingers enlarge what is between them, and not the whole app. Then one finger can move it.
  if (pinch) {
    const spot = [now.x + now.width / 2, now.y + 200]
    const [near1, near2] = [seen, now.lines.filter((l) => l.top > 250).at(0)]
    const scaled = (l) => 200 + (line(now, l.id).top - 200) * 1.8
    const wanted = [scaled(near1), scaled(near2)]
    await pinch(spot, 100, 180)
    now = await view()
    await button('180%').waitFor()
    near(line(now, near1.id).top, wanted[0], 8)
    near(line(now, near2.id).top, wanted[1], 8)
    near(now.left, now.hidden / 2, 3)
    assert.equal(await page.evaluate(() => visualViewport.scale), 1)
    now = await move(-100, 0)
    assert.ok(now.left < now.hidden / 2 - 60)
    await click('Zoom in')
    await button('200%').waitFor()
    await pinch(spot, 200, 90)
    await button('100%').waitFor()
    assert.equal((await view()).hidden, 0)
  }

  // Only pages near the view are kept.
  await zoom('Zoom in', 8)
  await page.getByLabel('Page', { exact: true }).selectOption('1')
  now = await view()
  assert.deepEqual(now.drawn, [1])
  await click('300%')
  now = await view()
  near(now.sheets[0].top, 8)
  assert.equal(now.page, 1)

  // In a window of another size, the same place is at the top.
  await click('Next page')
  now = await move(0, 200)
  const { top } = line(now, 21)
  const { bottom: end, top: start } = now.sheets[1]
  await resize(true)
  now = await view()
  const ratio = (now.sheets[1].bottom - now.sheets[1].top) / (end - start)
  assert.ok(Math.abs(ratio - 1) > 0.1)
  near(line(now, 21).top, top * ratio, 6)
  await resize(false)
  near(line(await view(), 21).top, top, 6)

  // Both views show the same passage.
  const block = (id) =>
    page.evaluate((id) => {
      const root = document.querySelector('.scroll')
      return root.querySelector(`[data-block="${id}"]`).getBoundingClientRect().top - root.offsetTop
    }, id)
  await zoom('Zoom in', 4)
  await page.getByLabel('Page', { exact: true }).selectOption('2')
  now = await view()
  const spoken = await position()
  for (let i = 0; line(now, 18).top > 80; i++) {
    assert.ok(i < 9)
    now = await move(0, Math.min(200, line(now, 18).top - 40))
  }
  await click('Reader')
  await page.waitForTimeout(200)
  near(await block(line(now, 18).top > 60 ? 18 : 19), 75, 60)
  await page.evaluate(() => document.querySelector('[data-block="15"]').scrollIntoView())
  await page.waitForTimeout(200)
  await click('PDF')
  now = await view()
  assert.equal(now.page, 2)
  near(line(now, 15).top, 75, 8)
  assert.equal(await position(), spoken)

  // Contents lead to a heading in the pages, too.
  const menu = button('Menu')
  if (await menu.isVisible()) await menu.click()
  await page.locator('.chapter', { hasText: 'Conclusion' }).click()
  await page.waitForTimeout(100)
  if (await menu.isVisible()) await menu.click()
  await page.locator('.chapter', { hasText: 'Cultural transmission' }).click()
  now = await view()
  near(line(now, 18).top, 75, 6)
  if (await menu.isVisible()) await menu.click()
  assert.match(await page.locator('.chapter.chosen').innerText(), /Cultural transmission/)
  if (await menu.isVisible()) await click('Close sidebar')
  assert.equal(await page.locator('.chapter.chosen').count(), 1)

  // Lines of two pages can be marked without turning the page.
  await page.getByLabel('Page', { exact: true }).selectOption('2')
  await click('Highlighter')
  await page.locator('[data-line="20"]').first().click()
  await page.locator('[data-line="25"]').first().click()
  assert.equal(await page.locator('.sheet:nth-child(2) [data-mark]').count(), 1)
  assert.equal(await page.locator('.sheet:nth-child(3) [data-mark]').count(), 1)
  await click('Done highlighting')

  if (!sound) return
  // The narrator turns the page, and finds its line on a large one.
  await page.getByLabel('Page', { exact: true }).selectOption('1')
  await zoom('Zoom in', 4)
  await page.locator('[data-line="10"]').nth(2).click()
  await page.locator('.line.ready').first().waitFor()
  await move(3000, 0)
  await click('Play')
  await page.locator('.sheet:nth-child(2) .spoken').first().waitFor({ timeout: 60000 })
  await page.waitForFunction(() => document.querySelector('[aria-label="Page"]').value === '2')
  now = await view()
  assert.ok(now.spoken.top > 0 && now.spoken.bottom < now.height)
  assert.ok(now.spoken.left >= 0 && now.spoken.left < 80)
  await click('Pause')
}
