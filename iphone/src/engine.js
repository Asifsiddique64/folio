// Runs the voice models in the browser, for voice.worker.js.
import * as ort from 'onnxruntime-web/wasm'
import { styles, loadModel } from './voices'

const root = new URL('/vendor/', self.location.origin)
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = {
  mjs: new URL('ort-wasm-simd-threaded.js', root).href,
  wasm: new URL('ort-wasm-simd-threaded.wasm', root).href,
}
const options = { executionProviders: ['wasm'], enableCpuMemArena: false }
const whole = (values) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, values.length])
// A worker has only one voice. The player starts another one for the next voice.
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
  return ort.InferenceSession.create(bytes, options)
}
export async function runClassic(ids, scales) {
  session ??= await load()
  const out = await session.run({
    input: whole(ids),
    input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
    scales: new ort.Tensor('float32', Float32Array.from(scales), [3]),
  })
  return out.output.data
}
let embedding
async function loadStyle(voice, row) {
  if (!embedding) {
    const res = await fetch(new URL(styles[voice] + '.bin', root))
    if (!res.ok) throw Error('Missing US voice')
    embedding = new Float32Array(await res.arrayBuffer())
  }
  return embedding.slice(row * 256, row * 256 + 256)
}
export async function runNatural(ids, voice, row, speed) {
  session ??= ort.InferenceSession.create(await loadModel(), options)
  const model = await session
  const output = await model.run({
    input_ids: whole(ids),
    style: new ort.Tensor('float32', await loadStyle(voice, row), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
  })
  return output.waveform.data
}
// Safari speaks with the voices of the phone itself, see deviceSpeak in audio.js.
export const runDevice = null
