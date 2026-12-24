export const natural = (voice) =>
  import.meta.env.MODE === 'desktop' && ['ai', 'heart', 'michael'].includes(voice)
const synthesized = (voice) => natural(voice) || voice === 'ai' || voice === 'lj'
// Buffer up to two passages ahead to bridge short section headings. Those just heard stay
// ready, so going back a few sentences does not have to wait for the voice.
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
    this.list = list
    this.voice = voice
    this.rate = rate
    this.index = Math.max(0, Math.min(list.length - 1, index))
    this.stored = stored
    this.fallback = false
    this.report()
  }
  report() {
    this.update({
      index: this.index,
      stored: this.stored ?? this.list?.[this.index]?.sourceIndex ?? this.index,
      playing: this.playing,
      loading: this.loading,
      position: this.offset || 0,
    })
  }
  stop() {
    this.playing = false
    this.loading = false
    clearInterval(this.timer)
    this.job++
    this.request = null
    this.buffer = null
    this.offset = 0
    this.disconnect()
    if (this.utterance) {
      this.utterance.onend = this.utterance.onerror = null
      window.speechSynthesis.cancel()
      this.utterance = null
    }
  }
  disconnect() {
    if (this.source) {
      this.source.onended = null
      this.source.stop()
      this.source.disconnect()
      this.source = null
    }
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
    this.stop()
    this.index = Math.max(0, Math.min(n, this.list.length - 1))
    this.stored = stored
    if (play) this.play()
    else this.report()
  }
  pause() {
    if (!this.playing) return
    if (this.source) {
      this.offset = Math.min(0.999, (this.ctx.currentTime - this.started) / this.buffer.duration)
      this.disconnect()
    }
    if (this.utterance) this.stop()
    this.playing = false
    this.loading = false
    clearInterval(this.timer)
    this.report()
  }
  play() {
    if (!this.list?.length || this.playing) return
    this.playing = true
    if (!synthesized(this.voice)) return this.deviceSpeak()
    try {
      this.ctx ??= new AudioContext()
      // Resume synchronously inside the tap, before any network or inference.
      const ctx = this.ctx
      ctx.resume().catch(() => {
        if (this.ctx === ctx) this.fail('Audio could not start. Try tapping Play again.')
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
  aiFailure(e) {
    console.error('Voice initialization failed', e)
    this.fail('AI voice unavailable. Try Device voice in Narrator settings.')
  }
  fill() {
    if (!this.playing || this.request != null) return
    const limit = natural(this.voice) ? 2 : 1
    for (let i = this.index + 1; i <= this.index + limit && i < this.list.length; i++) {
      if (!this.prepared.has(i)) return this.prepare(i)
    }
  }
  prepare(index) {
    if (index >= this.list.length || this.request != null || this.prepared.has(index)) return
    const id = ++this.job
    this.request = index
    const { text, pause } = this.list[index]
    if (natural(this.voice) && !this.fallback) {
      const failure = () => {
        if (id !== this.job) return
        this.fallback = true
        this.request = null
        this.error('US narrator unavailable. Using the classic offline voice.')
        this.prepare(index)
      }
      window.folio
        .narrate({ text, pause, rate: this.rate, voice: this.voice })
        .then((data) => {
          if (data.error) return failure()
          this.receive({ ...data, id })
        })
        .catch(failure)
      return
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' })
      this.worker.onerror = (e) => this.aiFailure(e.message)
      this.worker.onmessage = ({ data }) => this.receive(data)
    }
    this.worker.postMessage({ id, text, rate: this.rate })
  }
  receive(data) {
    if (data.id !== this.job) return
    if (data.error) return this.aiFailure(data.error)
    const idx = this.request
    this.request = null
    const audio = this.ctx.createBuffer(1, data.pcm.length, data.hz)
    audio.copyToChannel(data.pcm, 0)
    this.prepared.set(idx, audio)
    if (this.prepared.size > 8) {
      const away = (i) => Math.abs(i - this.index)
      this.prepared.delete([...this.prepared.keys()].reduce((a, b) => (away(b) > away(a) ? b : a)))
    }
    if (idx === this.index) {
      this.buffer = audio
      if (this.playing) this.startBuffer()
    } else this.fill()
  }
  startBuffer() {
    const source = (this.source = this.ctx.createBufferSource())
    source.buffer = this.buffer
    source.connect(this.ctx.destination)
    source.onended = () => this.advance()
    const offset = this.offset * this.buffer.duration
    this.started = this.ctx.currentTime - offset
    source.start(0, offset)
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
    u.voice = local.find((v) => v.voiceURI === this.voice) || local[0] || null
    if (!u.voice) return this.fail('No local English voice found. Choose the AI voice.')
    u.lang = u.voice?.lang || 'en-US'
    u.rate = this.rate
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
