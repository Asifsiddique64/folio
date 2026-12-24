import test from 'node:test'
import assert from 'node:assert/strict'
import { Player } from '../src/audio.js'

function harness(t, seconds = 1) {
  const asked = []
  const sources = []
  let answer, state
  const session = { type: 'auto' }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession: session } })
  globalThis.Worker = class {
    postMessage({ id, text }) {
      asked.push(text)
      answer = (error) => this.onmessage({ data: { id, pcm: { length: seconds }, hz: 1, error } })
    }
    terminate() {}
  }
  globalThis.AudioContext = class {
    currentTime = 0
    async resume() {}
    async close() {}
    createBuffer(_, length, rate) {
      return { copyToChannel() {}, duration: length / rate }
    }
    createBufferSource() {
      const node = {
        connect() {},
        disconnect() {},
        start(when, offset) {
          this.when = when
          this.offset = offset
        },
        stop() {
          this.stopped = true
        },
      }
      sources.push(node)
      return node
    }
  }
  const player = new Player((next) => (state = next), assert.fail)
  t.after(() => {
    player.destroy()
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
    delete globalThis.Worker
    delete globalThis.AudioContext
  })
  const tracks = Array.from({ length: 70 }, (_, i) => ({ text: String(i) }))
  const reply = (error) => {
    const send = answer
    answer = null
    send(error)
  }
  const settle = () => {
    for (let n = 0; answer; n++) {
      assert.ok(n < tracks.length, 'preparation should stop at the buffer limit')
      reply()
    }
  }
  const end = () => {
    const node = player.source
    player.ctx.currentTime = node.when + node.buffer.duration - node.offset
    node.onended()
  }
  return { asked, player, tracks, reply, settle, end, sources, session, get state() { return state } }
}

test('Rewind reuses recent passages and changing speed invalidates prepared audio', (t) => {
  const h = harness(t)
  const { asked, player, tracks, settle, end } = h
  player.seek(3)
  assert.equal(h.state, undefined)
  player.configure(tracks, 'sarah', 1)
  player.play()
  assert.equal(h.state.loading, true)
  settle()
  assert.equal(asked.length, 25)
  for (let i = 0; i < 20; i++) {
    end()
    settle()
  }
  assert.equal(h.state.index, 20)
  assert.equal(asked.join(), Array.from({ length: 45 }, (_, i) => i).join())
  assert.deepEqual([...player.prepared.keys()], Array.from({ length: 30 }, (_, i) => 15 + i))

  const count = asked.length
  player.seek(16)
  assert.deepEqual([h.state.index, h.state.playing, h.state.loading], [16, true, false])
  assert.equal(asked.length, count)
  for (let i = 0; i < 4; i++) end()
  assert.equal(h.state.index, 20)

  // Farther back it has to be prepared again. What lies ahead from there is kept.
  player.seek(13)
  assert.equal(h.state.loading, true)
  settle()
  assert.deepEqual(asked.slice(-2), ['13', '14'])
  assert.ok(player.prepared.has(20))

  // Another speed needs new audio.
  player.configure(tracks, 'sarah', 1.5, 16)
  assert.equal(player.prepared.size, 0)
  player.play()
  assert.equal(asked.at(-1), '16')
})

test('A pause fills a bounded time reserve without playing or losing the offset', (t) => {
  const h = harness(t, 10)
  const { player, session, sources } = h
  player.configure(h.tracks, 'heart', 1)
  assert.equal(h.asked.length, 0)
  player.play()
  assert.equal(session.type, 'playback')
  h.reply()
  h.reply()
  assert.deepEqual(sources.map((node) => node.when), [0, 10])
  player.ctx.currentTime = 3
  player.pause()
  assert.equal(session.type, 'auto')
  assert.ok(sources.every((source) => source.stopped && !source.onended))
  assert.equal(h.state.preparing, true)
  h.settle()
  assert.equal(h.asked.length, 10)
  assert.equal(sources.length, 2)
  assert.equal(h.state.ready, 97)
  assert.equal(h.state.preparing, false)
  player.ctx.currentTime = 20
  player.play()
  assert.equal(session.type, 'playback')
  assert.equal(sources[2].offset, 3)
  assert.equal(sources[3].when, 27)
  h.end()
  assert.equal(player.source, sources[3])
  assert.equal(sources[4].when, 37)
  player.seek(5)
  assert.ok(sources[3].stopped && sources[4].stopped)
  player.stop()
  assert.equal(session.type, 'auto')
})

test('Paused first load, an in-flight seek, and a speculative failure preserve the current clip', (t) => {
  const h = harness(t)
  const { player } = h
  player.configure(h.tracks.slice(0, 4), 'michael', 1)
  player.play()
  player.pause()
  h.reply()
  assert.equal(h.sources.length, 0)
  player.play()
  player.seek(1)
  assert.deepEqual(h.asked, ['0', '1'])
  h.reply()
  h.reply('temporary failure')
  assert.equal(h.state.playing, true)
  assert.equal(h.state.index, 1)
  h.end()
  assert.equal(h.state.loading, true)
  h.settle()
  assert.deepEqual(h.asked, ['0', '1', '2', '2', '3'])
  h.end()
  h.end()
  assert.equal(h.session.type, 'auto')
  assert.equal(h.state.playing, false)
})

test('An unavailable iOS session API does not block LJ or leave queued sound after destroy', (t) => {
  const h = harness(t)
  Object.freeze(h.session)
  h.player.configure(h.tracks, 'ai', 1)
  h.player.play()
  h.reply()
  h.reply()
  assert.equal(h.state.loading, false)
  h.player.destroy()
  assert.ok(h.sources.every((s) => s.stopped))
  h.reply()
  assert.equal(h.sources.length, 2)
})
