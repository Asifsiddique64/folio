import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { launch } from './app.mjs'
const dir = await mkdtemp(join(tmpdir(), 'folio-voice-test-'))
const app = await launch(dir)
try {
  const page = await app.firstWindow()
  await page.locator('article .body').first().waitFor()
  const text = [
    'How does a robot find its way through a building it has never seen before?',
    'At first, it has only a rough idea of where it is.',
    'As it moves, it compares what it sees with what it expected to see, and gradually builds a more accurate map.',
    'In our experiments, this simple change reduced the average error by 12.5 percent.',
  ]
  await page.getByRole('button', { name: 'Narrator settings' }).click()
  const selector = page.locator('.dialog select').first()
  assert.equal(await selector.inputValue(), 'ai')
  for (const [voice, name] of [
    ['ai', 'Sarah'],
    ['heart', 'Heart'],
    ['michael', 'Michael'],
  ]) {
    await selector.selectOption(voice)
    const samples = []
    for (const [i, sentence] of text.entries()) {
      const result = await page.evaluate(
        async (request) => {
          const { pcm, hz, error } = await window.folio.narrate(request)
          if (error) return { error }
          const data = Int16Array.from(pcm, (sample) => Math.round(sample * 32767))
          return {
            hz,
            peak: pcm.reduce((a, b) => Math.max(a, Math.abs(b)), 0),
            data: new Uint8Array(data.buffer).toBase64(),
          }
        },
        { text: sentence, rate: 1, voice, pause: i === 0 ? 'paragraph' : 'sentence' },
      )
      assert.ok(!result.error, result.error)
      assert.equal(result.hz, 24000)
      assert.ok(result.peak > 0.05 && result.peak < 1)
      samples.push(Buffer.from(result.data, 'base64'))
    }
    const clip = Buffer.concat(samples)
    const seconds = clip.length / 48000
    assert.ok(seconds > 14 && seconds < 45)
    console.log(
      name,
      'at 1x',
      seconds.toFixed(2),
      'seconds',
      Math.round((text.join(' ').split(' ').length * 60) / seconds),
      'words/min',
    )
    if (process.env.SAMPLE_DIR)
      await writeFile(join(process.env.SAMPLE_DIR, name + '.pcm'), clip)
  }
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.keyboard.press('Control+Space')
  await page.locator('.moving').first().waitFor({ timeout: 45000 })
  assert.equal(await page.locator('.notice').count(), 0)
  assert.match(await page.locator('.details strong').innerText(), /Michael/)
  await page.keyboard.press('Control+Space')
  console.log('Voice picker and playback passed')
} finally {
  await app.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 3 })
}
