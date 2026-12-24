import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { createHash } from 'node:crypto'
const dir = 'public/vendor'
mkdirSync(dir, { recursive: true })
mkdirSync('.cache', { recursive: true })
const repo =
  'https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e'
const name = 'en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx'
const cache = '.cache/voice.onnx'
if (!existsSync(cache)) {
  console.log('Fetching the LJSpeech voice for local synthesis…')
  const res = await fetch(repo + '/' + name)
  if (!res.ok) throw Error('Unable to fetch voice: ' + res.status)
  writeFileSync(cache, new Uint8Array(await res.arrayBuffer()))
}
const data = readFileSync(cache)
if (
  createHash('sha256').update(data).digest('hex') !==
  '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22'
)
  throw Error('Unexpected voice model')
const size = Math.ceil(data.length / 4)
for (let i = 0; i < 4; i++)
  writeFileSync(dir + '/voice-' + i + '.bin', data.subarray(i * size, (i + 1) * size))
for (const name of ['wasm', 'cmaps', 'standard_fonts'])
  cpSync('node_modules/pdfjs-dist/' + name, dir + '/' + name, { recursive: true })
cpSync(
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  dir + '/ort-wasm-simd-threaded.js',
)
cpSync(
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  dir + '/ort-wasm-simd-threaded.wasm',
)
for (const name of [
  'pdfjs-dist',
  'phonemizer',
  'react',
  'react-dom',
  'lucide-react',
  '@fontsource-variable/source-serif-4',
  '@fontsource-variable/dm-sans',
  'onnxruntime-web',
  'onnxruntime-common',
]) {
  for (const license of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
    if (existsSync('node_modules/' + name + '/' + license))
      cpSync('node_modules/' + name + '/' + license, dir + '/' + name.split('/').pop() + '-license.txt')
  }
}
