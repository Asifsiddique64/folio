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
  '@azure/msal-browser',
]) {
  for (const license of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
    if (existsSync('node_modules/' + name + '/' + license))
      cpSync('node_modules/' + name + '/' + license, dir + '/' + name.split('/').pop() + '-license.txt')
  }
}

// The much larger neural model downloads separately on request. Style files are bundled.
for (const [style, sha] of Object.entries({
  af_sarah: '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a',
  af_heart: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  am_michael: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
})) {
  const path = '.cache/' + style + '.bin'
  if (!existsSync(path)) {
    const res = await fetch(
      'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/voices/' +
        style +
        '.bin',
    )
    if (!res.ok) throw Error('Unable to fetch voice style')
    writeFileSync(path, new Uint8Array(await res.arrayBuffer()))
  }
  if (createHash('sha256').update(readFileSync(path)).digest('hex') !== sha)
    throw Error('Unexpected voice style')
  cpSync(path, dir + '/' + style + '.bin')
}
