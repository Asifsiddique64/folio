// The PDFs on this device, by the SHA-256 digest of their content.
let db
export async function store(op, key, file) {
  db ??= new Promise((ok, no) => {
    const request = indexedDB.open('folio-papers', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onerror = () => no(request.error)
    request.onsuccess = () => ok(request.result)
  })
  const connection = await db
  return new Promise((ok, no) => {
    const tx = connection.transaction('files', op === 'get' ? 'readonly' : 'readwrite')
    const files = tx.objectStore('files')
    const request = op === 'put' ? files.put(file, key) : files[op](key)
    tx.oncomplete = () => ok(request.result)
    tx.onabort = () => no(tx.error)
  })
}
