// Fingers for Chrome and for the Android app. Playwright itself can only tap.
export async function touches(page) {
  const session = await page.context().newCDPSession(page)
  const touch = (type, ...at) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y })) })
  async function drag([x, y], [endX, endY]) {
    await touch('touchStart', [x, y])
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', [x + ((endX - x) * i) / 6, y + ((endY - y) * i) / 6])
      await page.waitForTimeout(16)
    }
    // A finger that rests at the end does not throw the page.
    await page.waitForTimeout(60)
    await touch('touchEnd')
  }
  async function scroll(x, y, dx, dy) {
    const times = Math.ceil(Math.hypot(dx, dy) / 160)
    for (let i = 0; i < times; i++) await drag([x, y], [x - dx / times, y - dy / times])
  }
  async function pinch([x, y], from, to) {
    const fingers = (size) => [
      [x - size / 2, y],
      [x + size / 2, y],
    ]
    await touch('touchStart', fingers(from)[0])
    await touch('touchStart', ...fingers(from))
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', ...fingers(from + ((to - from) * i) / 6))
      await page.waitForTimeout(16)
    }
    await touch('touchEnd')
  }
  return { finger: { drag, scroll }, pinch }
}
