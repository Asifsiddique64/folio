// Puts together what the package contains besides its code: the page and the voices. The files are those
// of the iPhone app, prepared by iphone/scripts/assets.mjs. Vite has built the page before.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const phone = resolve(import.meta.dirname, '../../iphone')
const target = resolve(import.meta.dirname, '../generated/assets')
const web = join(target, 'web')
if (!existsSync(join(web, 'index.html'))) throw Error('Build the page first: node pc.mjs package-android')

for (const name of ['sample.pdf', 'whale.png', 'icon.svg']) cpSync(join(phone, 'public', name), join(web, name))
for (const name of ['wasm', 'cmaps', 'standard_fonts'])
  cpSync(join(phone, 'public/vendor', name), join(web, 'vendor', name), { recursive: true })

const licenses = join(target, 'licenses')
rmSync(licenses, { recursive: true, force: true })
mkdirSync(join(licenses, 'vendor'), { recursive: true })
cpSync(resolve(import.meta.dirname, '../ORT-THIRD-PARTY.txt'), join(licenses, 'ORT-THIRD-PARTY.txt'))
for (const name of readdirSync(join(phone, 'public')))
  if (name.endsWith('.txt')) cpSync(join(phone, 'public', name), join(licenses, name))
for (const name of readdirSync(join(phone, 'public/vendor')))
  // The sign-in to Microsoft is a different one here.
  if (name.endsWith('-license.txt') && !name.startsWith('msal'))
    cpSync(join(phone, 'public/vendor', name), join(licenses, 'vendor', name))

const voices = join(target, 'voices')
rmSync(voices, { recursive: true, force: true })
mkdirSync(voices, { recursive: true })
for (const [name, digest] of Object.entries({
  'voice.onnx': '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22',
  'af_sarah.bin': '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a',
  'af_heart.bin': 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  'am_michael.bin': '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
})) {
  const file = join(phone, '.cache', name)
  const found = createHash('sha256').update(readFileSync(file)).digest('hex')
  if (found !== digest) throw Error('Incorrect voice file ' + file)
  cpSync(file, join(voices, name))
}
console.log('The page and the voices are ready in ' + target)
