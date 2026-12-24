// Package the narrator's existing mono samples as one seekable media resource. The phone
// can play it without running a worker or a JavaScript callback at each sentence boundary.
function wavHeader(rate, frames) {
  const bytes = new ArrayBuffer(44)
  const view = new DataView(bytes)
  function tag(at, text) {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
  }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + frames * 2, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, frames * 2, true)
  return bytes
}

export class BackgroundTrack {
  constructor(first) {
    this.first = first
    this.starts = []
    this.frames = 0
    this.parts = []
    this.building = true
    this.refresh = () => {
      if (this.building) this.keepAwake()
      else this.sync?.()
    }
    globalThis.document?.addEventListener('visibilitychange', this.refresh)
    this.keepAwake()
  }
  async keepAwake() {
    if (this.lock || this.requesting || globalThis.document?.hidden) return
    this.requesting = true
    try {
      const lock = await globalThis.navigator?.wakeLock?.request('screen')
      if (!lock) return
      if (!this.building) return await lock.release()
      this.lock = lock
      lock.addEventListener('release', () => {
        if (this.lock === lock) this.lock = null
      })
    } catch {
      // The user can still keep the app visible if the browser denies a screen lock.
    } finally {
      this.requesting = false
    }
  }
  finish() {
    this.building = false
    this.lock?.release().catch(() => {})
    this.lock = null
  }
  get next() {
    return this.first + this.starts.length
  }
  get duration() {
    return this.rate ? this.frames / this.rate : 0
  }
  append(samples, rate) {
    if (!this.building || !samples.length || !rate || (this.rate && rate !== this.rate))
      throw Error('Invalid narration segment')
    if ((this.frames + samples.length) * 2 > 0xffffffff - 36)
      throw Error('This recording exceeds the WAV size limit')
    // Keep immutable pieces. Avoid retaining float buffers or making a paper-sized copy.
    const bytes = new DataView(new ArrayBuffer(samples.length * 2))
    for (let i = 0; i < samples.length; i++) {
      const v = Math.min(1, Math.max(-1, samples[i]))
      bytes.setInt16(i * 2, Math.round(v * (v < 0 ? 32768 : 32767)), true)
    }
    this.parts.push(new Blob([bytes]))
    this.rate = rate
    this.starts.push(this.duration)
    this.frames += samples.length
  }
  timeFor(index, fraction = 0) {
    const i = index - this.first
    const start = this.starts[i]
    const end = this.starts[i + 1] ?? this.duration
    return start + fraction * (end - start)
  }
  position(time) {
    let low = 0
    let high = this.starts.length
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (this.starts[mid] <= time) low = mid
      else high = mid
    }
    const start = this.starts[low]
    const end = this.starts[low + 1] ?? this.duration
    return {
      index: this.first + low,
      offset: Math.max(0, Math.min(0.999, (time - start) / (end - start))),
    }
  }
  file() {
    return new Blob([wavHeader(this.rate, this.frames), ...this.parts], { type: 'audio/wav' })
  }
  attach(sync, ended, failed) {
    const audio = (this.audio = new Audio())
    this.sync = sync
    audio.preload = 'auto'
    audio.onplaying = audio.onpause = audio.ontimeupdate = audio.onseeked = sync
    audio.onended = ended
    audio.onerror = failed
    this.url = URL.createObjectURL(this.file())
    this.parts = []
    audio.src = this.url
    return audio
  }
  controls() {
    const session = globalThis.navigator?.mediaSession
    if (!session || this.session) return
    this.session = session
    this.actions = []
    // Leave native play and pause available even while page scripts are suspended.
    try {
      this.metadata = new MediaMetadata({ title: 'Folio', artist: 'Paper narration' })
      session.metadata = this.metadata
    } catch {}
    const audio = this.audio
    const seek = (n) => {
      audio.currentTime = Math.max(0, Math.min(n, this.duration))
    }
    for (const [action, handler] of Object.entries({
      seekbackward: ({ seekOffset = 15 }) => seek(audio.currentTime - seekOffset),
      seekforward: ({ seekOffset = 15 }) => seek(audio.currentTime + seekOffset),
      seekto: ({ seekTime }) => seek(seekTime),
    })) {
      try {
        session.setActionHandler(action, handler)
        this.actions.push(action)
      } catch {}
    }
  }
  destroy() {
    this.finish()
    globalThis.document?.removeEventListener('visibilitychange', this.refresh)
    this.parts = []
    this.sync = null
    if (this.session) {
      for (const action of this.actions) {
        try {
          this.session.setActionHandler(action, null)
        } catch {}
      }
      try {
        if (this.metadata && this.session.metadata === this.metadata) this.session.metadata = null
      } catch {}
      this.session = null
    }
    const audio = this.audio
    if (audio) {
      audio.onplaying = audio.onpause = audio.ontimeupdate = audio.onseeked = null
      audio.onended = audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      this.audio = null
    }
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
  }
}
