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
async function generate(text, rate) {
  session ??= await load()
  const pieces = await phonemize(text, 'en-us')
  const phonemes = pieces.join(', ') + (/[?!]$/.test(text) ? text.at(-1) : '.')
  const input = [...ids['^'], ...ids['_']]
  for (const c of phonemes.normalize('NFD')) {
    if (ids[c]) input.push(...ids[c], ...ids['_'])
  }
  input.push(...ids['$'])
  const { noise_scale, length_scale, noise_w } = config.inference
  const out = await session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(input, BigInt), [1, input.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(input.length)), [1]),
    scales: new ort.Tensor('float32', Float32Array.of(noise_scale, length_scale / rate, noise_w), [3]),
  })
  const pcm = out.output.data
  let peak = 0.01
  for (const value of pcm) peak = Math.max(peak, Math.abs(value))
  if (!Number.isFinite(peak) || peak < 0.011) throw Error('No speech produced')
  for (let i = 0; i < pcm.length; i++) pcm[i] *= 0.9 / peak
  return pcm
}
// Serialize inference, dropping obsolete prefetch jobs after a seek.
let next,
  busy = false
self.onmessage = async ({ data }) => {
  next = data
  if (busy) return
  busy = true
  while (next) {
    const { id, text, rate } = next
    next = null
    try {
      const pcm = await generate(text, rate)
      self.postMessage({ id, pcm, hz: config.audio.sample_rate }, [pcm.buffer])
    } catch (e) {
      self.postMessage({ id, error: String(e) })
    }
  }
  busy = false
}
