// Small values on this device. PDFs are kept in IndexedDB, see library.js.
export function read(key, def) {
  try {
    return JSON.parse(localStorage.getItem('folio:' + key)) ?? def
  } catch {
    return def
  }
}
export function save(key, value) {
  try {
    localStorage.setItem('folio:' + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
// Every device writes its reading data to a file of its own in the shared library.
export function deviceId() {
  let id = read('phone-id', null)
  if (!id) {
    id = crypto.randomUUID()
    if (!save('phone-id', id)) throw Error('Storage unavailable.')
  }
  return id
}
