import fs from 'node:fs'
import { createHash } from 'node:crypto'
const hash = createHash('sha256')
const names = fs
  .readdirSync('dist', { recursive: true })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((f) => f !== 'sw.js' && fs.statSync('dist/' + f).isFile())
  .sort()
for (const name of names) hash.update(name).update(fs.readFileSync('dist/' + name))
const shell = names
  // The host redirects /index.html to /. Cache the final URL directly. Sign-in returns
  // belong to the network and may also be redirected to an extensionless path.
  .filter((f) => f !== 'auth.html')
  .filter((f) => !f.startsWith('vendor/') || /^vendor\/(?:af_|am_|ort-wasm)/.test(f))
  .map((n) => (n === 'index.html' ? '/' : '/' + n))
// Cache policy changes also need a fresh cache, even when the reader assets are unchanged.
const worker = fs.readFileSync('scripts/sw.js', 'utf8').replace('__SHELL__', JSON.stringify(shell))
const revision = hash.update(worker).digest('hex').slice(0, 12)
fs.writeFileSync('dist/sw.js', worker.replace('__REVISION__', revision))
