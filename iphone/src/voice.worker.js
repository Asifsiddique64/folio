import { phones, phrases } from './pronunciation'
import { styles } from './voices'
import tokenizer from './kokoro.json'
import { phonemize } from 'phonemizer'
import config from './voice.json'
import { runClassic, runNatural, runDevice } from './engine'

const ids = config.phoneme_id_map
// Adds the silence after a sentence.
function ending(pcm, hz, rate, pause) {
  const seconds = pause === 'section' ? 0.44 : pause === 'paragraph' ? 0.31 : 0.145
  const audio = new Float32Array(pcm.length + Math.round((hz * seconds) / rate))
  audio.set(pcm)
  return audio
}
async function classic(text, rate, pause) {
  const phonemes = await phones(text, phonemize)
  const input = [...ids['^'], ...ids['_']]
  for (const c of phonemes.normalize('NFD')) {
    if (ids[c]) input.push(...ids[c], ...ids['_'])
  }
  input.push(...ids['$'])
  const { noise_scale, length_scale, noise_w } = config.inference
  const pcm = await runClassic(input, [noise_scale * 0.79, (length_scale * 1.105) / rate, noise_w * 0.56])
  let peak = 0.01
  for (const value of pcm) peak = Math.max(peak, Math.abs(value))
  if (!Number.isFinite(peak) || peak < 0.011) throw Error('No speech produced')
  for (let i = 0; i < pcm.length; i++) pcm[i] *= 0.9 / peak
  return ending(pcm, config.audio.sample_rate, rate, pause)
}
const vocab = tokenizer.model.vocab
const sampleRate = 24000
async function render(phrase, voice, speed) {
  const tokens = Array.from(phrase, (c) => vocab[c]).filter((n) => n > 0)
  if (!tokens.length || tokens.length > 510) throw Error('Unsupported text')
  return runNatural([0, ...tokens, 0], voice, Math.min(509, tokens.length), speed)
}
// Leave internal pauses and pitch intact. Normalize only the unused silence at either edge.
function trim(wave) {
  let start = 0,
    end = wave.length
  while (start < end && Math.abs(wave[start]) < 0.002) start++
  while (end > start && Math.abs(wave[end - 1]) < 0.002) end--
  if (end <= start) throw Error('Empty narration')
  return wave.subarray(Math.max(0, start - 960), Math.min(wave.length, end + 1920))
}
async function generate({ text, voice, rate, pause }) {
  const chunks = phrases(await phones(text, phonemize), 250)
  if (!chunks.length) throw Error('No readable text')
  const complex = /\d[.,]\d|\b[A-Z]{2,5}s?\b|\b[a-z]{14,}\b/.test(text)
  const base = voice === 'heart' ? 0.835 : voice === 'sarah' ? 0.84 : 0.92
  const speed = Math.max(0.66, Math.min(1.94, rate * (base - (complex ? 0.035 : 0))))
  const parts = []
  let length = 0,
    peak = 0.01
  for (const [i, phrase] of chunks.entries()) {
    const pcm = trim(await render(phrase, voice, speed))
    for (const sample of pcm) peak = Math.max(peak, Math.abs(sample))
    const gap =
      i < chunks.length - 1
        ? 0.075
        : pause === 'section'
          ? 0.61
          : pause === 'paragraph'
            ? 0.4
            : pause === 'continuation'
              ? 0.08
              : 0.245
    parts.push({ pcm, start: length })
    length += pcm.length + Math.round((sampleRate * gap) / rate)
  }
  if (!Number.isFinite(peak)) throw Error('Invalid audio output')
  const data = new Float32Array(length)
  const gain = Math.min(1.28, 0.94 / peak)
  for (const { pcm, start } of parts) {
    for (let i = 0; i < pcm.length; i++) data[start + i] = pcm[i] * gain
  }
  return data
}
async function speak({ text, rate, voice, pause }) {
  if (Object.hasOwn(styles, voice))
    return { pcm: await generate({ text, rate, voice, pause }), hz: sampleRate }
  if (!runDevice || voice === 'ai' || voice === 'lj')
    return { pcm: await classic(text, rate, pause), hz: config.audio.sample_rate }
  const { pcm, hz } = await runDevice(text, voice, rate)
  return { pcm: ending(pcm, hz, rate, pause), hz }
}
// Serialize inference, dropping obsolete prefetch jobs after a seek.
let next,
  busy = false
self.onmessage = async ({ data }) => {
  next = data
  if (busy) return
  busy = true
  while (next) {
    const { id, ...sentence } = next
    next = null
    try {
      const { pcm, hz } = await speak(sentence)
      self.postMessage({ id, pcm, hz }, [pcm.buffer])
    } catch (e) {
      self.postMessage({ id, error: String(e) })
    }
  }
  busy = false
}
