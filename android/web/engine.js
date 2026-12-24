// The voices run in the Java part, which can use several cores of the phone, see Voices.java. The
// worker asks through an address that never leaves the app. The answer has the sample rate and
// then the sound, or 0 and what went wrong.
import { styles } from './voices.js'

async function run(voice, values) {
  const answer = await fetch('/voice/' + voice + '?' + new URLSearchParams(values))
  const bytes = await answer.arrayBuffer()
  const [hz] = new Int32Array(bytes, 0, 1)
  if (!hz) throw Error(new TextDecoder().decode(bytes.slice(4)))
  return { hz, pcm: new Float32Array(bytes, 4) }
}
export const runClassic = async (ids, scales) => (await run('classic', { ids, scales })).pcm
export const runNatural = async (ids, voice, row, speed) =>
  (await run('natural', { ids, style: styles[voice], row, speed })).pcm
export const runDevice = (text, voice, rate) => run('device', { text, voice, rate })
