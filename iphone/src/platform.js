// What the iPhone and web app asks of the browser. The Android app has engine.js, guides.jsx,
// microsoft.js, platform.js, store.js and voices.js again in android/web and uses those instead.
import { useEffect, useState } from 'react'
import { begin } from './google.js'

// Safari stops scripts when the screen is locked. A track prepared by background.js goes on.
export const preparesTrack = true
// The voices of the phone speak by themselves. Folio does not get their sound.
export const rendersDevice = false
export const audioOptions = undefined
// Fonts that are missing in a PDF, such as Times and Helvetica, are those of the phone.
export const systemFonts = true
// Use the browser's full screen API when available.
export const systemFullScreen = null

export function start() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator)
    navigator.serviceWorker.register('/sw.js').catch(() => {})
}
// Only Android can start Folio with a PDF from another app, hand over more of them later and show
// buttons for the narrator outside of Folio.
export const opened = async () => null
export const useSystem = () => {}
export const useControls = () => {}

export function download(file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 20000)
}
export async function share(file) {
  if (!navigator.canShare?.({ files: [file] })) return download(file)
  try {
    await navigator.share({ files: [file] })
  } catch (e) {
    if (e.name !== 'AbortError') throw e
  }
}
// Google opens in place of Folio and comes back through auth.html.
export const signInGoogle = async (typed) => location.assign(await begin(typed))

export function useDeviceVoices() {
  const [voices, setVoices] = useState([])
  useEffect(() => {
    const s = window.speechSynthesis
    const list = () =>
      setVoices(
        s
          ?.getVoices()
          .filter((v) => v.localService && /^en\b/i.test(v.lang))
          .sort((a, b) => Number(/^en[-_]US$/i.test(b.lang)) - Number(/^en[-_]US$/i.test(a.lang)))
          .map((v) => ({ id: v.voiceURI, name: v.name + ' (' + v.lang + ')' })) || [],
      )
    list()
    s?.addEventListener('voiceschanged', list)
    return () => s?.removeEventListener('voiceschanged', list)
  }, [])
  return voices
}
