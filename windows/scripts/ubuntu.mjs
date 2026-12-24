// Makes the Ubuntu package from release/linux-unpacked. A package is an ar archive with two
// compressed tar archives, so no Linux tools are needed and it can be built on Windows. Windows
// does not know which files are programs, so their modes are set here.
import { createGzip, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { createReadStream, createWriteStream, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'

const app = 'release/linux-unpacked/'
const { version, description } = JSON.parse(readFileSync('desktop/package.json'))
const time = Math.floor(Date.now() / 1000)
// The sandbox of Chromium needs this helper to run as root. Without it Ubuntu 24.04 and later
// do not let the app start.
const programs = { folio: 0o755, chrome_crashpad_handler: 0o755, 'chrome-sandbox': 0o4755 }

const files = new Map()
for (const name of readdirSync(app, { recursive: true }).map((name) => name.replaceAll('\\', '/'))) {
  const stat = statSync(app + name)
  if (stat.isFile())
    files.set('opt/Folio/' + name, { file: app + name, size: stat.size, mode: programs[name] ?? 0o644 })
}
for (const name of Object.keys(programs))
  if (!files.has('opt/Folio/' + name)) throw Error('Missing program ' + name)
const add = (name, data) => files.set(name, { data, size: data.length, mode: 0o644 })
add('usr/share/applications/folio.desktop', readFileSync('desktop/ubuntu/folio.desktop'))
add('usr/share/doc/folio-paper-reader/copyright', readFileSync('desktop/ubuntu/copyright'))
add('usr/share/icons/hicolor/scalable/apps/folio.svg', readFileSync('public/icon.svg'))
for (const size of [192, 512])
  add(`usr/share/icons/hicolor/${size}x${size}/apps/folio.png`, readFileSync(`public/icon-${size}.png`))
files.set('usr/bin/folio', { link: '/opt/Folio/folio', size: 0, mode: 0o777 })

function header(name, { size, mode, link = '' }, type) {
  const block = Buffer.alloc(512)
  const octal = (value, at, length) => block.write(value.toString(8).padStart(length - 1, '0'), at)
  // Names of more than 100 bytes are divided at a slash.
  const cut = name.length > 100 ? name.indexOf('/', name.length - 101) : -1
  if (link.length > 100 || (name.length > 100 && (cut < 0 || cut > 155)))
    throw Error('Name too long ' + name)
  block.write(name.slice(cut + 1), 0)
  octal(mode, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  octal(size, 124, 12)
  octal(time, 136, 12)
  block.write(' '.repeat(8) + type + link, 148)
  block.write('ustar\0' + '00root', 257)
  block.write('root', 297)
  if (cut > 0) block.write(name.slice(0, cut), 345)
  octal(
    block.reduce((sum, byte) => sum + byte, 0),
    148,
    7,
  )
  block[154] = 0
  return block
}
const padding = (size) => Buffer.alloc((512 - (size % 512)) % 512)
async function* tar(files, sums) {
  const folders = new Set()
  yield header('./', { size: 0, mode: 0o755 }, '5')
  for (const [name, entry] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (let at = name.indexOf('/'); at > 0; at = name.indexOf('/', at + 1)) {
      const folder = './' + name.slice(0, at + 1)
      if (!folders.has(folder)) yield header(folder, { size: 0, mode: 0o755 }, '5')
      folders.add(folder)
    }
    yield header('./' + name, entry, entry.link ? '2' : '0')
    if (entry.link) continue
    const hash = createHash('md5')
    for await (const chunk of entry.file ? createReadStream(entry.file) : [entry.data]) {
      hash.update(chunk)
      yield chunk
    }
    sums?.push(hash.digest('hex') + '  ' + name + '\n')
    yield padding(entry.size)
  }
  yield Buffer.alloc(1024)
}

const contents = 'release/ubuntu-files.tar.gz'
const sums = []
await pipeline(tar(files, sums), createGzip({ level: 9 }), createWriteStream(contents))
const installed = [...files.values()].reduce((sum, { size }) => sum + Math.ceil(size / 1024), 0)
const control = readFileSync('desktop/ubuntu/control', 'utf8')
  .replaceAll('\r\n', '\n')
  .replace('$version', version)
  .replace('$size', installed)
  .replace('$description', description.replace(/\.$/, ''))
const info = new Map()
for (const [name, text] of Object.entries({ control, md5sums: sums.join('') }))
  info.set(name, { data: Buffer.from(text), size: Buffer.byteLength(text), mode: 0o644 })
const about = []
for await (const chunk of tar(info)) about.push(chunk)

const target = `release/Folio-${version}-Ubuntu-x64.deb`
const out = createWriteStream(target)
const part = (name, size) =>
  out.write(name.padEnd(16) + String(time).padEnd(12) + '0     0     100644  ' + String(size).padEnd(10) + '`\n')
const whole = async (name, data) => {
  part(name, data.length)
  out.write(data)
  if (data.length % 2) out.write('\n')
}
out.write('!<arch>\n')
await whole('debian-binary', Buffer.from('2.0\n'))
await whole('control.tar.gz', gzipSync(Buffer.concat(about), { level: 9 }))
const { size } = statSync(contents)
part('data.tar.gz', size)
for await (const chunk of createReadStream(contents)) if (!out.write(chunk)) await once(out, 'drain')
if (size % 2) out.write('\n')
out.end()
await once(out, 'close')
rmSync(contents)
console.log('Made', target, 'with', files.size, 'files,', Math.round(statSync(target).size / 1e6), 'MB')
