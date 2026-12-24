import fs from 'node:fs'
import { createHash } from 'node:crypto'
const hash = createHash('sha256')
const names = fs
  .readdirSync('dist', { recursive: true })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((f) => fs.statSync('dist/' + f).isFile())
  .sort()
for (const name of names) hash.update(name).update(fs.readFileSync('dist/' + name))
const shell = names
  .filter((f) => !f.startsWith('vendor/') && !f.startsWith('assets/voice.worker-'))
  .map((n) => '/' + n)
fs.writeFileSync(
  'dist/sw.js',
  fs
    .readFileSync('scripts/sw.js', 'utf8')
    .replace('__REVISION__', hash.digest('hex').slice(0, 12))
    .replace('__SHELL__', JSON.stringify(shell)),
)
