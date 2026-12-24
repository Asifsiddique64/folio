const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const base = path.resolve(process.argv[2])
// The folder reader/ has the speech engine for both systems, a packaged app only its own.
const systems = process.argv[3] ? [process.argv[3]] : ['win32', 'linux']
const engine = { win32: 'onnxruntime.dll', linux: 'libonnxruntime.so.1' }
const take =
  path.extname(base) === '.asar'
    ? (name) => require('@electron/asar').extractFile(base, path.join('reader', name))
    : (name) => fs.readFileSync(path.join(base, name))
const html = take('index.html').toString()
for (const [, name] of html.matchAll(/(?:href|src)="\/([^"]+)"/g)) take(name)
for (const name of [
  'vendor/ort-wasm-simd-threaded.js',
  'vendor/ort-wasm-simd-threaded.wasm',
  'sample.pdf',
  'whale.png',
])
  take(name)
const hash = createHash('sha256')
for (let n = 0; n < 4; n++) hash.update(take('vendor/voice-' + n + '.bin'))
if (hash.digest('hex') !== '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22') {
  throw Error('Voice files incomplete')
}
const root = path.join(path.dirname(base), 'narration')
for (const [file, digest] of Object.entries(require('./models.json').files)) {
  const data = fs.readFileSync(path.join(root, path.basename(file)))
  if (createHash('sha256').update(data).digest('hex') !== digest)
    throw Error('Incorrect model file ' + file)
}
for (const name of [
  'engine.cjs',
  'speech-text.cjs',
  'phonemizer.cjs',
  'ESPEAK-NG-LICENSE.txt',
  'ort.node.min.js',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'node_modules/onnxruntime-common/dist/cjs/index.js',
  'node_modules/onnxruntime-node/dist/index.js',
  ...systems.flatMap((system) =>
    ['onnxruntime_binding.node', engine[system]].map(
      (name) => 'node_modules/onnxruntime-node/bin/napi-v6/' + system + '/x64/' + name,
    ),
  ),
]) {
  fs.accessSync(path.join(root, name))
}
console.log('Verified application assets, offline US voices and speech engine in', base)
