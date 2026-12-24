import { phones, phrases } from './pronunciation'
import { styles, loadModel } from './voices'
import tokenizer from './kokoro.json'
import { phonemize } from 'phonemizer'
import * as ort from 'onnxruntime-web/wasm'
import config from './voice.json'

const root = new URL('/vendor/', self.location.origin)
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = {
  mjs: new URL('ort-wasm-simd-threaded.js', root).href,
  wasm: new URL('ort-wasm-simd-threaded.wasm', root).href,
}
let session
async function load() {
  const parts = await Promise.all(
    [0, 1, 2, 3].map(async (n) => {
      const res = await fetch(new URL('voice-' + n + '.bin', root))
      if (!res.ok) throw Error('Unable to load voice')
      return res.arrayBuffer()
    }),
  )
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
  return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], enableCpuMemArena: false })
}
const ids = config.phoneme_id_map
async function classic(text, rate, pause) {
  session ??= await load()
  const phonemes = await phones(text, phonemize)
  const input = [...ids['^'], ...ids['_']]
  for (const c of phonemes.normalize('NFD')) {
    if (ids[c]) input.push(...ids[c], ...ids['_'])
  }
  input.push(...ids['$'])
  const { noise_scale, length_scale, noise_w } = config.inference
  const out = await session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(input, BigInt), [1, input.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(input.length)), [1]),
    scales: new ort.Tensor(
      'float32',
      Float32Array.of(noise_scale * 0.79, (length_scale * 1.105) / rate, noise_w * 0.56),
      [3],
    ),
  })
  const pcm = out.output.data
  let peak = 0.01
  for (const value of pcm) peak = Math.max(peak, Math.abs(value))
  if (!Number.isFinite(peak) || peak < 0.011) throw Error('No speech produced')
  for (let i = 0; i < pcm.length; i++) pcm[i] *= 0.9 / peak
  const audio = new Float32Array(
    pcm.length +
      Math.round((22050 * (pause === 'section' ? 0.44 : pause === 'paragraph' ? 0.31 : 0.145)) / rate),
  )
  audio.set(pcm)
  return audio
}
const vocab = tokenizer.model.vocab
const sampleRate = 24000
let embedding
async function loadStyle(voice, length) {
  if (!embedding) {
    const res = await fetch(new URL(styles[voice] + '.bin', root))
    if (!res.ok) throw Error('Missing US voice')
    embedding = new Float32Array(await res.arrayBuffer())
  }
  const offset = Math.min(509, length) * 256
  return embedding.slice(offset, offset + 256)
}
async function render(phrase, voice, speed) {
  const tokens = Array.from(phrase, (c) => vocab[c]).filter((n) => n > 0)
  if (!tokens.length || tokens.length > 510) throw Error('Unsupported text')
  session ??= ort.InferenceSession.create(await loadModel(), {
    executionProviders: ['wasm'],
    enableCpuMemArena: false,
  })
  const model = await session
  const output = await model.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...tokens, 0], BigInt), [
      1,
      tokens.length + 2,
    ]),
    style: new ort.Tensor('float32', await loadStyle(voice, tokens.length), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
  })
  return output.waveform.data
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
// Serialize inference, dropping obsolete prefetch jobs after a seek.
let next,
  busy = false
self.onmessage = async ({ data }) => {
  next = data
  if (busy) return
  busy = true
  while (next) {
    const { id, text, rate, voice, pause } = next
    next = null
    try {
      const natural = Object.hasOwn(styles, voice)
      const pcm = natural
        ? await generate({ text, rate, voice, pause })
        : await classic(text, rate, pause)
      self.postMessage({ id, pcm, hz: natural ? sampleRate : config.audio.sample_rate }, [pcm.buffer])
    } catch (e) {
      self.postMessage({ id, error: String(e) })
    }
  }
  busy = false
}
