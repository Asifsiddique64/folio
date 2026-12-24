// The connection to the Java part, Bridge.java. What may take a while is asked with a number, and
// Java answers with the same number later. Java also reports events by itself. The worker of the
// narrator has no such connection, see engine.js.
export const java = globalThis.folioNative

const asked = new Map()
// Android may have ended an earlier page whose answers still come. They have other numbers.
let count = Math.floor(Math.random() * 2 ** 30)
export function ask(what, value = null) {
  const number = ++count
  return new Promise((ok, no) => {
    asked.set(number, { ok, no })
    java.ask(number, what, JSON.stringify(value))
  })
}
globalThis.folioAnswer = (number, value, problem) => {
  const question = asked.get(number)
  asked.delete(number)
  if (problem) question?.no(Error(problem))
  else question?.ok(value)
}

const listeners = new Map()
// Returns the function that ends it.
export function on(event, listener) {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event).add(listener)
  return () => listeners.get(event).delete(listener)
}
globalThis.folioEvent = (event, value) => {
  for (const listener of listeners.get(event) || []) listener(value)
}

// Java only takes text from the page. A file goes there in pieces and gets a name that is used
// once, in the next question.
const piece = 3 * 2 ** 19
function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768)
    text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}
export async function hand(file) {
  const bytes = new Uint8Array(file instanceof ArrayBuffer ? file : await file.arrayBuffer())
  const name = crypto.randomUUID()
  for (let i = 0; i === 0 || i < bytes.length; i += piece) {
    if (!java.append(name, base64(bytes.subarray(i, i + piece))))
      throw Error('The storage of this phone is full.')
  }
  return name
}
