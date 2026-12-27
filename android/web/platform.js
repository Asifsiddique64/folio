// What Folio asks of an Android phone, in place of platform.js of the iPhone app.
import { useEffect, useRef, useState } from 'react'
import { begin, pending } from '../../iphone/src/google.js'
import { save } from '../../iphone/src/storage.js'
import { dismiss, watchLayers } from '../../iphone/src/dismiss.js'
import { ask, hand, java, on } from './native.js'
import { browse, listen, onAnswer } from './signin.js'

// The narrator goes on when the screen is off, see Narration.java. Nothing has to be prepared.
export const preparesTrack = false
// Android writes the speech of its voices to a file, so they are played like all others.
export const rendersDevice = true
export const audioOptions = { latencyHint: 'playback' }
// Android has no fonts with the widths of Times and Helvetica. Where a PDF does not contain them,
// they come from the package.
export const systemFonts = false
export const systemFullScreen = (active) => java.fullScreen(active)

const root = document.documentElement
// The space that the status bar, the navigation bar and the camera take, in CSS pixels.
function inset({ top, right, bottom, left }) {
  root.style.setProperty('--safe', bottom + 'px')
  root.style.setProperty('--safe-top', top + 'px')
  root.style.setProperty('--safe-left', left + 'px')
  root.style.setProperty('--safe-right', right + 'px')
}
export function start() {
  inset(JSON.parse(java.insets()))
  on('insets', inset)
  const theme = () => java.theme(root.dataset.theme === 'dark')
  new MutationObserver(theme).observe(root, { attributeFilter: ['data-theme'] })
  watchLayers((open) => java.layers(open))
  on('back', dismiss)
  // Android does not tell the page when another app or the lock screen covers it. Its timers run on,
  // which is good for the narrator, but the library should then wait.
  let hidden = false
  Object.defineProperty(document, 'hidden', { get: () => hidden })
  on('covered', (covered) => {
    hidden = covered
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

// A PDF that another app gives to Folio with "Open with" or "Share". `first` waits for the one that
// Folio was started with. It gets null when that cannot be read. When Android has just ended the
// page twice, the last paper may need too much memory, and Folio begins without it.
let first
export const opened = async () => {
  if (java.givenPaper()) return new Promise((ok) => (first = ok))
  return java.troubled() ? { key: 'sample' } : null
}
async function take({ url, name, problem }) {
  if (problem) throw Error(problem)
  const data = await (await fetch(url)).blob()
  return new File([data], name, { type: 'application/pdf' })
}
export function useSystem(app) {
  const latest = useRef()
  latest.current = app
  useEffect(() => {
    const off = [
      on('paper', async (paper) => {
        const waiting = first
        first = null
        const file = await take(paper).catch((e) => latest.current.toast(e.message))
        if (waiting) waiting(file || null)
        else if (file) latest.current.show(file)
      }),
      // Google's answer is kept with the request, as auth.js does it for the iPhone. The library
      // finishes the sign-in, also when it was closed in the meantime.
      onAnswer((answer, state) => {
        const asked = pending()
        if (asked?.state !== state) return
        save('google-request', { ...asked, answer })
        window.dispatchEvent(new Event('pageshow'))
        if (!pending()?.answer) return
        latest.current.open('')
        setTimeout(() => latest.current.open('library'))
      }),
    ]
    java.ready()
    if (java.troubled())
      latest.current.toast('Android has stopped Folio twice. Your last paper may be too large for this phone.')
    return () => off.forEach((end) => end())
  }, [])
}

// The notification, the lock screen, headsets and calls. All times are those of the timeline.
export function useControls({ player, playback, tracks, settings, name }) {
  const { index, playing, loading, position = 0 } = playback
  const { rate } = settings
  const latest = useRef()
  latest.current = { tracks, rate }
  useEffect(() => {
    const off = on('media', ({ action, at }) => {
      const { tracks, rate } = latest.current
      if (action === 'play') player.play()
      else if (action === 'pause') player.pause()
      else if (action === 'next') player.seek(player.index + 1)
      else if (action === 'previous') player.seek(player.index - 1)
      else if (action === 'seek') player.seek(tracks.findLastIndex((t) => t.time <= at * rate))
    })
    return () => {
      off()
      java.narration('null')
    }
  }, [player])
  useEffect(() => {
    const track = tracks[index]
    if (!track) return
    const last = tracks.at(-1)
    const time = (track.time + position * track.duration) / rate
    const total = (last.time + last.duration) / rate
    java.narration(JSON.stringify({ playing, loading: !!loading, name, section: track.section, time, total }))
  }, [playing, loading, index, tracks, rate, name])
}

export async function download(file) {
  await ask('save', { file: await hand(file), name: file.name, type: file.type })
}
export async function share(file) {
  await ask('share', { file: await hand(file), name: file.name, type: file.type })
}
export async function signInGoogle(typed) {
  const back = (await listen('127.0.0.1')) + '/auth.html'
  const address = await begin({ ...typed, back })
  await browse(address, pending().state)
}

export function useDeviceVoices() {
  const [voices, setVoices] = useState([])
  useEffect(() => {
    ask('voices').then(setVoices, () => {})
  }, [])
  return voices
}
