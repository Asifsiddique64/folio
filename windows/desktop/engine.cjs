const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const threads = Math.min(4, Math.max(1, os.availableParallelism() - 1))
let ort,
  backend = 'cpu'
try {
  ort = require('onnxruntime-node')
} catch {
  // Keep the same voices on PCs missing the native runtime's C++ libraries.
  ort = require('./ort.node.min.js')
  ort.env.wasm.numThreads = threads
  backend = 'wasm'
}
const { phonemize } = require('./phonemizer.cjs')
const { phones, phrases } = require('./speech-text.cjs')
const vocab = require('./tokenizer.json').model.vocab
const voices = { ai: 'af_sarah', heart: 'af_heart', michael: 'am_michael' }
const sampleRate = 24000
const styles = new Map()
let session
function loadStyle(voice, length) {
  if (!Object.hasOwn(voices, voice)) throw Error('Unknown voice')
  if (!styles.has(voice)) {
    const file = fs.readFileSync(path.join(__dirname, voices[voice] + '.bin'))
    styles.set(voice, new Float32Array(file.buffer, file.byteOffset, file.byteLength / 4))
  }
  const offset = Math.min(509, length) * 256
  return styles.get(voice).slice(offset, offset + 256)
}
async function render(phrase, voice, speed) {
  const tokens = Array.from(phrase, (c) => vocab[c]).filter((n) => n > 0)
  if (!tokens.length || tokens.length > 510) throw Error('Unsupported text')
  session ??= ort.InferenceSession.create(path.join(__dirname, 'model_uint8.onnx'), {
    executionProviders: [backend],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    enableCpuMemArena: false,
  })
  const model = await session
  const output = await model.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...tokens, 0], BigInt), [
      1,
      tokens.length + 2,
    ]),
    style: new ort.Tensor('float32', loadStyle(voice, tokens.length), [1, 256]),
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
  const chunks = phrases(await phones(text, phonemize))
  if (!chunks.length) throw Error('No readable text')
  const complex = /\d[.,]\d|\b[A-Z]{2,5}s?\b|\b[a-z]{14,}\b/.test(text)
  const base = voice === 'heart' ? 0.835 : voice === 'ai' ? 0.84 : 0.92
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
if (process.parentPort) {
  process.parentPort.on('message', async ({ data }) => {
    try {
      const pcm = await generate(data)
      process.parentPort.postMessage({ pcm, hz: sampleRate })
    } catch (e) {
      process.parentPort.postMessage({ error: e.message })
    }
  })
}
module.exports = { generate, sampleRate }
