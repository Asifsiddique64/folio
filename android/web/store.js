// The PDFs on this phone, by the SHA-256 digest of their content. They are files of the app and
// not in the storage of the page, which Android may clear when the phone is full.
import { ask, hand } from './native.js'

export async function store(op, key, file) {
  if (op === 'delete') return ask('delete', key)
  if (op === 'put') return ask('keep', { key, file: await hand(file) })
  const found = await fetch('/papers/' + key)
  return found.ok ? found.arrayBuffer() : undefined
}
