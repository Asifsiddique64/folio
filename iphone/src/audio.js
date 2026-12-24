import { BackgroundTrack } from './background.js'
import { audioOptions, rendersDevice } from './platform.js'

export const natural = (voice) => ['sarah', 'heart', 'michael'].includes(voice)
const classic = (voice) => voice === 'ai' || voice === 'lj'
// Whether Folio gets the sound of this voice. Otherwise the phone speaks by itself.
export const synthesized = (voice) => natural(voice) || classic(voice) || rendersDevice
// Bound the extra memory and work on phones. 90 s of 24 kHz mono Float32 is about 8.6 MB.
const aheadSeconds = 90
const aheadTracks = 24
const recentTracks = 5

export class Player {
  constructor(update, error) {
    this.update = update
    this.error = error
    this.job = 0
    this.index = 0
  }
  configure(list, voice, rate, index = 0, stored) {
    this.stop()
    this.prepared = new Map()
    if (this.voice !== voice) {
      this.worker?.terminate()
      this.worker = null
    }
    this.list = list
    this.voice = voice
    this.rate = rate
    this.index = Math.max(0, Math.min(list.length - 1, index))
    this.stored = stored
    this.report()
  }
  // iOS can otherwise route Web Audio as ambient sound, muted by the Ring/Silent switch.
  useMediaSession() {
    try {
      const session = globalThis.navigator?.audioSession
      if (!session || session.type === 'playback') return
      const previous = session.type
      session.type = 'playback'
      this.restoreSession = () => {
        if (session.type === 'playback') session.type = previous
      }
    } catch {
      // Browsers with read-only session settings can still play with their default routing.
    }
  }
  releaseMediaSession() {
    try {
      this.restoreSession?.()
    } catch {
      // The platform may have taken back the session after an interruption.
    }
    this.restoreSession = null
  }
  readySeconds() {
    let seconds = 0
    for (let i = this.index; this.prepared?.has(i); i++) {
      const fraction = i === this.index ? 1 - this.offset : 1
      seconds += this.prepared.get(i).duration * fraction
    }
    return seconds
  }
  report() {
    const track = this.background
    this.update({
      index: this.index,
      stored: this.stored ?? this.list?.[this.index]?.sourceIndex ?? this.index,
      playing: this.playing,
      loading: this.loading,
      position: this.offset || 0,
      ready: !this.playing && this.buffering ? this.readySeconds() : 0,
      preparing: !this.playing && this.buffering && this.request != null,
      background: track && {
        building: track.building,
        count: track.starts.length,
        total: this.list.length - track.first,
        seconds: track.duration,
      },
    })
  }
  stop({ keepSession = false, keepRequest = false } = {}) {
    this.background?.destroy()
    this.background = null
    this.playing = false
    this.loading = false
    this.buffering = false
    this.failedAhead = null
    clearInterval(this.timer)
    if (!keepRequest) {
      this.job++
      this.request = null
    }
    this.buffer = null
    this.offset = 0
    this.disconnect()
    if (!keepSession) this.releaseMediaSession()
    if (this.utterance) {
      this.utterance.onend = this.utterance.onerror = null
      window.speechSynthesis.cancel()
      this.utterance = null
    }
  }
  disconnect() {
    for (const node of [this.source, this.queued?.source]) {
      if (!node) continue
      node.onended = null
      node.stop()
      node.disconnect()
    }
    this.source = null
    this.queued = null
  }
  fail(message) {
    this.stop()
    this.worker?.terminate()
    this.worker = null
    this.report()
    this.error(message)
  }
  seek(n, play = this.playing, stored) {
    if (!this.list?.length) return
    const target = Math.max(0, Math.min(n, this.list.length - 1))
    const track = this.background
    if (track && !track.building && target >= track.first && target < track.next) {
      if (!play && this.playing) this.pause()
      this.index = target
      this.stored = stored
      this.offset = 0
      if (track.audio) track.audio.currentTime = track.timeFor(target)
      if (play && !this.playing) this.play()
      else this.report()
      return
    }
    // Reuse an in-flight render if the listener tapped the sentence being prepared.
    this.stop({ keepSession: play, keepRequest: play && target === this.request })
    this.index = target
    this.stored = stored
    if (play) this.play()
    else this.report()
  }
  pause() {
    if (!this.playing) return
    if (this.background?.audio) {
      this.background.audio.pause()
      this.playing = this.loading = false
      this.releaseMediaSession()
      this.background.sync()
      this.report()
      return
    }
    if (this.source) {
      this.offset = Math.min(0.999, (this.ctx.currentTime - this.started) / this.buffer.duration)
      this.disconnect()
    }
    if (this.utterance) this.stop()
    this.playing = false
    this.loading = false
    clearInterval(this.timer)
    this.releaseMediaSession()
    this.report()
  }
  play() {
    if (!this.list?.length || this.playing) return
    if (this.background) return this.playBackground()
    this.playing = true
    this.useMediaSession()
    if (!synthesized(this.voice)) return this.deviceSpeak()
    try {
      this.buffering = true
      this.ctx ??= new AudioContext(audioOptions)
      // Resume synchronously inside the tap, before any network or inference.
      const ctx = this.ctx
      ctx.resume().catch(() => {
        if (this.ctx === ctx && this.playing && synthesized(this.voice))
          this.fail('Audio could not start. Try tapping Play again.')
      })
      this.buffer ??= this.prepared.get(this.index)
      if (this.buffer) return this.startBuffer()
      this.loading = true
      this.report()
      this.prepare(this.index)
    } catch (e) {
      this.aiFailure(e)
    }
  }
  prepareBackground() {
    if (!this.list?.length || !synthesized(this.voice) || this.background) return
    this.pause()
    this.buffering = false
    this.failedAhead = null
    this.buffer = null
    // Only the native media element should own the audio output during locked playback.
    this.ctx?.close()
    this.ctx = null
    this.background = new BackgroundTrack(this.index)
    this.buildBackground()
  }
  buildBackground(data) {
    const track = this.background
    try {
      if (data) track.append(data.pcm, data.hz)
      // Reuse what was heard or buffered before the listener chose background play.
      while (this.prepared.has(track.next)) {
        const audio = this.prepared.get(track.next)
        track.append(audio.getChannelData(0), audio.sampleRate)
      }
      if (this.request != null && this.request !== track.next) {
        this.job++
        this.request = null
      }
      if (track.next === this.list.length) this.finishBackground()
      else this.prepare(track.next)
      this.report()
    } catch {
      this.fail('Could not prepare more audio. Try a shorter passage or choose LJ.')
    }
  }
  finishBackground() {
    const track = this.background
    if (!track?.building) return
    track.finish()
    this.job++
    this.request = null
    this.worker?.terminate()
    this.worker = null
  }
  cancelBackground() {
    if (!this.background) return
    this.pause()
    this.finishBackground()
    this.background.destroy()
    this.background = null
    this.releaseMediaSession()
    this.report()
  }
  playBackground() {
    const track = this.background
    if (!track?.starts.length || this.playing) return
    this.finishBackground()
    this.useMediaSession()
    const sync = () => {
      if (track !== this.background) return
      const audio = track.audio
      if (!audio.readyState || audio.ended) return
      const position = track.position(audio.currentTime)
      if (position.index !== this.index) this.stored = undefined
      this.index = position.index
      this.offset = position.offset
      this.playing = !audio.paused
      this.loading = false
      if (this.playing) this.useMediaSession()
      else this.releaseMediaSession()
      this.report()
    }
    const ended = () => {
      if (track !== this.background) return
      const next = track.next
      this.stop()
      this.index = next < this.list.length ? next : 0
      this.stored = undefined
      this.report()
      if (next < this.list.length) this.error('Prepared audio finished. Prepare more in Narrator settings.')
    }
    const failed = () => {
      if (track === this.background) this.fail('Background audio could not open. Try preparing a shorter part.')
    }
    try {
      const firstPlay = !track.audio
      const audio = track.audio || track.attach(sync, ended, failed)
      track.controls()
      // Keep play() in the tap handler. No timers or audio context are needed during playback.
      const start = track.timeFor(this.index, this.offset)
      if (firstPlay && start > 0) audio.currentTime = start
      this.playing = true
      this.loading = true
      this.report()
      audio.play().catch((e) => {
        if (this.background !== track || e.name === 'AbortError') return
        this.playing = this.loading = false
        this.releaseMediaSession()
        this.report()
        this.error('Tap Play again to start background audio.')
      })
    } catch {
      failed()
    }
  }
  aiFailure(e) {
    console.error('Voice initialization failed', e)
    this.fail(
      natural(this.voice)
        ? 'US voice unavailable. Check the download in Narrator settings or choose LJ.'
        : classic(this.voice)
          ? 'AI voice unavailable. Try Device voice in Narrator settings.'
          : 'Device speech did not start. Try the AI voice.',
    )
  }
  fill() {
    // Keep filling during a pause, but never start downloading a voice before the first Play.
    if (!this.buffering || this.request != null || this.failedAhead != null) return
    let seconds = 0
    const end = Math.min(this.list.length, this.index + 1 + aheadTracks)
    for (let i = this.index + 1; i < end && seconds < aheadSeconds; i++) {
      const audio = this.prepared.get(i)
      if (!audio) return this.prepare(i)
      seconds += audio.duration
    }
  }
  trim() {
    // Keep a small rewind window. Drop distant buffers after a jump to another section.
    for (const i of this.prepared.keys()) {
      if (i < this.index - recentTracks || i > this.index + aheadTracks) this.prepared.delete(i)
    }
    let recent = 0
    for (let i = this.index - 1; i >= this.index - recentTracks; i--) {
      if (recent >= 30) this.prepared.delete(i)
      recent += this.prepared.get(i)?.duration || 0
    }
    let upcoming = 0
    for (let i = this.index + 1; i <= this.index + aheadTracks; i++) {
      if (upcoming >= aheadSeconds) this.prepared.delete(i)
      upcoming += this.prepared.get(i)?.duration || 0
    }
  }
  prepare(index) {
    if (index >= this.list.length || this.request != null || this.prepared.has(index)) return
    const id = ++this.job
    this.request = index
    const { text, pause } = this.list[index]
    if (!this.worker) {
      this.worker = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' })
      this.worker.onerror = (e) => this.aiFailure(e.message)
      this.worker.onmessage = ({ data }) => this.receive(data)
    }
    this.worker.postMessage({ id, text, pause, voice: this.voice, rate: this.rate })
  }
  receive(data) {
    if (data.id !== this.job) return
    const idx = this.request
    this.request = null
    if (this.background?.building) {
      if (!data.error) return this.buildBackground(data)
      if (!this.background.starts.length) return this.aiFailure(data.error)
      this.finishBackground()
      this.report()
      this.error('Preparation stopped. You can still play the part that is ready.')
      return
    }
    if (data.error) {
      // An error far ahead must not cut off the current passage. Retry when it is needed.
      if (idx === this.index) return this.aiFailure(data.error)
      this.failedAhead = idx
      if (!this.playing) this.report()
      return
    }
    const audio = this.ctx.createBuffer(1, data.pcm.length, data.hz)
    audio.copyToChannel(data.pcm, 0)
    this.prepared.set(idx, audio)
    this.trim()
    if (idx === this.index) {
      this.buffer = audio
      if (this.playing) return this.startBuffer()
    }
    this.queueNext()
    this.fill()
    if (!this.playing) this.report()
  }
  schedule(buffer, when, offset = 0) {
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.ctx.destination)
    source.onended = () => {
      if (this.source === source) this.advance()
    }
    source.start(when, offset)
    return { source, started: when - offset }
  }
  queueNext() {
    if (!this.source || this.queued) return
    const next = this.prepared.get(this.index + 1)
    if (!next) return
    // Schedule on the audio clock, preserving the narrator's own punctuation pauses.
    const end = this.started + this.buffer.duration
    this.queued = this.schedule(next, Math.max(end, this.ctx.currentTime))
  }
  startBuffer() {
    const clip =
      this.queued || this.schedule(this.buffer, this.ctx.currentTime, this.offset * this.buffer.duration)
    this.source = clip.source
    this.started = clip.started
    this.queued = null
    this.trim()
    this.queueNext()
    this.loading = false
    this.report()
    this.timer = setInterval(() => {
      this.offset = Math.min(0.999, (this.ctx.currentTime - this.started) / this.buffer.duration)
      this.report()
    }, 350)
    this.fill()
  }
  advance() {
    clearInterval(this.timer)
    this.source?.disconnect()
    this.source = null
    this.utterance = null
    if (this.index + 1 >= this.list.length) return this.seek(0, false)
    this.index++
    if (this.index === this.failedAhead) this.failedAhead = null
    this.stored = undefined
    this.offset = 0
    if (!synthesized(this.voice)) return this.deviceSpeak()
    this.buffer = this.prepared.get(this.index)
    if (this.buffer) this.startBuffer()
    else {
      this.loading = true
      this.report()
      this.prepare(this.index)
    }
  }
  deviceSpeak() {
    if (!window.speechSynthesis)
      return this.fail('Device speech unavailable. Choose the AI voice instead.')
    const u = (this.utterance = new SpeechSynthesisUtterance(this.list[this.index].text))
    const local = speechSynthesis.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang))
    u.voice =
      local.find((v) => v.voiceURI === this.voice) ||
      local.find((v) => /^en[-_]US$/i.test(v.lang)) ||
      local[0] ||
      null
    if (!u.voice) return this.fail('No local English voice found. Choose the AI voice.')
    u.lang = u.voice?.lang || 'en-US'
    u.rate = this.rate * 0.93
    u.onend = () => this.advance()
    u.onerror = () => this.fail('Device speech did not start. Try the AI voice.')
    window.speechSynthesis.speak(u)
    this.report()
  }
  destroy() {
    this.stop()
    this.worker?.terminate()
    this.ctx?.close()
    this.ctx = null
    this.worker = null
  }
}
