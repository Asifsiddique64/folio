// Google and Microsoft do not show their sign-in inside of an app. It opens in the browser, which
// then goes to an address on this phone where Folio waits for the answer, see SignIn.java.
import { ask, on } from './native.js'

const base64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
export const random = () => base64(crypto.getRandomValues(new Uint8Array(32)))
export const challengeOf = async (verifier) =>
  base64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))

// Starts to wait and returns the address, such as http://127.0.0.1:40123.
export const listen = (host) => ask('listen', host)
export const browse = (address, state) => ask('browse', { address, state })
export const onAnswer = (listener) =>
  on('answer', (answer) => listener(answer, new URLSearchParams(answer).get('state')))

// The answer to this request. There is none when the reader comes back without it.
export async function answered(address, wanted) {
  let off, timer
  try {
    return await new Promise((ok, no) => {
      off = [
        onAnswer((answer, state) => state === wanted && ok(answer)),
        on('front', (front) => {
          clearTimeout(timer)
          if (front) timer = setTimeout(no, 4000, Error('The sign-in was not finished.'))
        }),
      ]
      browse(address, wanted).catch(no)
    })
  } catch (e) {
    await ask('unlisten')
    throw e
  } finally {
    clearTimeout(timer)
    off.forEach((end) => end())
  }
}
