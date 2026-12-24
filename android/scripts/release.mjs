// Checks the finished package and puts it into release/. Without the private key it is signed with the
// key for tests. Android does not install such a package over a real Folio.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const file = join(root, 'app/build/outputs/apk/release/app-release.apk')
const data = readFileSync(file)

// The list at the end of the ZIP file
const entries = new Map()
const end = data.lastIndexOf('PK\x05\x06')
let at = data.readUInt32LE(end + 16)
for (let left = data.readUInt16LE(end + 10); left > 0; left--) {
  const [name, extra, comment] = [28, 30, 32].map((n) => data.readUInt16LE(at + n))
  entries.set(data.toString('utf8', at + 46, at + 46 + name), {
    packed: data.readUInt16LE(at + 10) !== 0,
    size: data.readUInt32LE(at + 20),
    start: data.readUInt32LE(at + 42),
  })
  at += 46 + name + extra + comment
}
function start(entry) {
  return entry.start + 30 + data.readUInt16LE(entry.start + 26) + data.readUInt16LE(entry.start + 28)
}
function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

const assets = join(root, 'generated/assets')
for (const item of readdirSync(assets, { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue
  const path = join(item.parentPath, item.name)
  const name = 'assets/' + relative(assets, path).replaceAll('\\', '/')
  const entry = entries.get(name)
  if (!entry) throw Error('Missing in the package: ' + name)
  const bytes = data.subarray(start(entry), start(entry) + entry.size)
  if (digest(entry.packed ? inflateRawSync(bytes) : bytes) !== digest(readFileSync(path)))
    throw Error('Different in the package: ' + name)
}
if (entries.get('assets/voices/voice.onnx').packed) throw Error('The voice must not be compressed.')
for (const kind of ['arm64-v8a', 'armeabi-v7a', 'x86_64']) {
  for (const name of ['libonnxruntime.so', 'libonnxruntime4j_jni.so']) {
    const entry = entries.get('lib/' + kind + '/' + name)
    if (!entry) throw Error('Missing speech engine for ' + kind)
    // Phones with large memory pages load it only from such a place.
    if (!entry.packed && start(entry) % 16384) throw Error('Wrong place of ' + name + ' for ' + kind)
  }
}

const tools = join(process.env.ANDROID_HOME, 'build-tools')
const newest = readdirSync(tools).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
const signer = join(tools, newest, 'lib/apksigner.jar')
const java = join(process.env.JAVA_HOME, 'bin/java')
console.log(execFileSync(java, ['-jar', signer, 'verify', '--print-certs', '--verbose', file], { encoding: 'utf8' }).trim())

const { versionName } = JSON.parse(readFileSync(join(file, '../output-metadata.json'), 'utf8')).elements[0]
const target = join(root, 'release', 'Folio-' + versionName + '-Android.apk')
mkdirSync(join(root, 'release'), { recursive: true })
copyFileSync(file, target)
console.log('Verified the page, the voices and the speech engine in ' + target)
