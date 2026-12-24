import { cpSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'

const target = 'desktop/narration/'
const { source, files } = JSON.parse(readFileSync('desktop/models.json'))
mkdirSync(target, { recursive: true })
mkdirSync('.cache', { recursive: true })
for (const [file, digest] of Object.entries(files)) {
  const cache = '.cache/' + basename(file)
  if (!existsSync(cache)) {
    const response = await fetch(source + '/' + file)
    if (!response.ok) throw Error('Unable to download ' + file)
    writeFileSync(cache, new Uint8Array(await response.arrayBuffer()))
  }
  if (createHash('sha256').update(readFileSync(cache)).digest('hex') !== digest)
    throw Error('Unexpected model data in ' + file)
  cpSync(cache, target + basename(file))
}
function copy(from, to) {
  cpSync(from, target + to, { recursive: true })
}
for (const file of [
  'engine.cjs',
  'speech-text.cjs',
  'ORT-LICENSE.txt',
  'KOKORO-LICENSE.txt',
  'ESPEAK-NG-LICENSE.txt',
])
  copy('desktop/' + file, file)
copy('node_modules/phonemizer/dist/phonemizer.cjs', 'phonemizer.cjs')
for (const name of ['ort.node.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  copy('node_modules/onnxruntime-web/dist/' + name, name)
}
const modules = 'desktop/node_modules/'
for (const file of [
  'onnxruntime-common/package.json',
  'onnxruntime-common/dist/cjs',
  'onnxruntime-node/package.json',
  'onnxruntime-node/dist',
]) {
  copy(modules + file, 'node_modules/' + file)
}
const bin = 'node_modules/onnxruntime-node/bin/napi-v6/'
for (const file of [
  'win32/x64/onnxruntime_binding.node',
  'win32/x64/onnxruntime.dll',
  'linux/x64/onnxruntime_binding.node',
  'linux/x64/libonnxruntime.so.1',
])
  copy('desktop/' + bin + file, bin + file)
console.log('Verified and staged offline US voices')
