import test from 'node:test'
import assert from 'node:assert/strict'
import { BackgroundTrack } from '../src/background.js'
import { Player } from '../src/audio.js'

test('One media file preserves sample count and maps unequal sentence durations', async () => {
  const track = new BackgroundTrack(8)
  track.append(new Float32Array(24000), 24000)
  track.append(new Float32Array(72000), 24000)
  track.finish()
  const file = track.file()
  const header = new DataView(await file.slice(0, 44).arrayBuffer())
  assert.equal(file.type, 'audio/wav')
  assert.equal(header.getUint32(4, true), file.size - 8)
  assert.equal(header.getUint32(24, true), 24000)
  assert.equal(header.getUint16(34, true), 16)
  assert.equal(header.getUint32(40, true), 2 * 96000)
  assert.equal(track.timeFor(9, 0.5), 2.5)
  assert.deepEqual(track.position(1), { index: 9, offset: 0 })
  assert.deepEqual(track.position(2.5), { index: 9, offset: 0.5 })
  assert.equal(track.duration, 4)
  track.destroy()
})

// Exercise native media without creating a Web Audio context or using any real account.
function fixture(t) {
  const actions = new Map()
  const pending = []
  const messages = []
  const session = { type: 'auto' }
  const media = { setActionHandler: (name, action) => actions.set(name, action) }
  const override = (key, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  override('navigator', { audioSession: session, mediaSession: media })
  override('Worker', class {
    postMessage({ id }) {
      pending.push(() => this.onmessage({ data: { id, pcm: new Float32Array(24000), hz: 24000 } }))
    }
    terminate() {}
  })
  override('Audio', class {
    readyState = 4
    currentTime = 0
    paused = true
    async play() {
      this.paused = false
      this.onplaying()
    }
    pause() {
      this.paused = true
      this.onpause?.()
    }
    removeAttribute(key) { delete this[key] }
    load() {}
  })
  let state
  const player = new Player((next) => (state = next), (message) => messages.push(message))
  t.after(() => player.destroy())
  const tracks = Array.from({ length: 6 }, (_, i) => ({ text: String(i), sourceIndex: i * 2 }))
  player.configure(tracks, 'sarah', 1, 1)
  return { player, session, actions, pending, messages, get state() { return state } }
}

test('Locked playback stays on one source and catches up from the native clock', (t) => {
  const h = fixture(t)
  const { player, session, actions } = h
  player.offset = 0.25
  player.prepareBackground()
  while (h.pending.length) h.pending.shift()()
  assert.equal(h.state.background.building, false)
  assert.equal(h.state.background.seconds, 5)
  assert.equal(player.worker, null)
  player.play()
  const audio = player.background.audio
  const url = audio.src
  assert.ok(url.startsWith('blob:'))
  assert.equal(audio.currentTime, 0.25)
  assert.equal(session.type, 'playback')
  audio.currentTime = 3.5
  player.background.refresh()
  assert.equal(h.state.stored, 8)
  assert.equal(h.state.position, 0.5)
  audio.pause()
  assert.equal(h.state.playing, false)
  actions.get('seekbackward')({ seekOffset: 2 })
  audio.onseeked()
  assert.equal(h.state.index, 2)
  player.seek(4)
  assert.equal(audio.currentTime, 3)
  player.play()
  assert.equal(audio.src, url)
  audio.onended()
  assert.equal(audio.src, undefined)
  assert.equal(h.state.playing, false)
  assert.equal(h.state.index, 0)
  assert.equal(session.type, 'auto')
  assert.equal(actions.get('seekto'), null)
})

test('Cancellation ignores late replies and early playback ends at the next unread sentence', (t) => {
  const h = fixture(t)
  h.player.prepareBackground()
  const late = h.pending.shift()
  h.player.cancelBackground()
  h.player.prepareBackground()
  late()
  assert.equal(h.state.background.count, 0)
  h.pending.shift()()
  h.pending.shift()()
  h.player.play()
  assert.equal(h.state.background.seconds, 2)
  h.pending.shift()()
  assert.equal(h.state.background.seconds, 2)
  h.player.background.audio.onended()
  assert.equal(h.state.index, 3)
  assert.equal(h.state.stored, 6)
  assert.equal(h.state.playing, false)
  assert.equal(h.messages.length, 1)
})

test('Preparation reuses an existing buffer and changing paper cleans up playback', (t) => {
  const h = fixture(t)
  h.player.prepared.set(1, { getChannelData: () => new Float32Array(48000), sampleRate: 24000 })
  h.player.prepareBackground()
  assert.equal(h.state.background.seconds, 2)
  assert.equal(h.player.request, 2)
  h.player.play()
  const audio = h.player.background.audio
  h.player.configure([{ text: 'Another paper' }], 'device', 1)
  h.player.prepareBackground()
  assert.equal(h.player.background, null)
  assert.ok(audio.paused)
  assert.equal(audio.src, undefined)
})
