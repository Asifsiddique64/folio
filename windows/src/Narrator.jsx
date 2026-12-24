import React, { useState, useEffect } from 'react'
import { Play, Pause, SkipBack, SkipForward, SlidersHorizontal, LoaderCircle, Check } from 'lucide-react'
import { desktop, ubuntu } from './desktop.js'
function clock(value) {
  const secs = Math.floor(value)
  return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0')
}
const voicesUS = { ai: 'Sarah', heart: 'Heart', michael: 'Michael', lj: 'LJ' }
export const speeds = [0.75, 0.85, 0.9, 0.95, 1, 1.05, 1.15, 1.25, 1.5, 1.75, 2]
export function Narrator({ tracks, player, playback, settings, open }) {
  if (!tracks.length)
    return <div className="unavailable">No readable text was found. This PDF may need OCR.</div>
  const { index, playing, position, loading } = playback
  const current = tracks[index] ?? tracks[0],
    last = tracks.at(-1)
  const time = current.time + position * current.duration,
    total = last.time + last.duration
  const label = playing ? 'Pause' : 'Play'
  return (
    <div className="narrator">
      <div className="deck">
        <button
          className="details"
          onClick={() => open('narrator')}
          title={current.section}
          aria-label="Narration details"
        >
          <div className={'wave ' + (playing && !loading ? 'moving' : '')}>
            {[11, 21, 33, 17, 26, 12, 19, 8].map((h, i) => (
              <b key={i} style={{ height: h, animationDelay: -i * 0.35 + 's' }} />
            ))}
          </div>
          <span>
            <strong>
              {desktop && Object.hasOwn(voicesUS, settings.voice)
                ? voicesUS[settings.voice] + ' · US'
                : settings.voice === 'ai'
                  ? 'AI Narrator'
                  : 'Device voice'}
            </strong>
            <small>{loading ? 'Preparing voice…' : current.section}</small>
          </span>
        </button>
        <div className="transport">
          <button
            aria-label="Previous sentence"
            disabled={!index}
            onClick={() => player.seek(index - 1)}
          >
            <SkipBack />
          </button>
          <button
            aria-label={label}
            className="play"
            onClick={() => (playing ? player.pause() : player.play())}
          >
            {loading ? <LoaderCircle className="spin" /> : playing ? <Pause /> : <Play />}
          </button>
          <button
            aria-label="Next sentence"
            disabled={index >= tracks.length - 1}
            onClick={() => player.seek(index + 1)}
          >
            <SkipForward />
          </button>
        </div>
        <div className="extras">
          <button className="speed" aria-label="Playback speed" onClick={() => open('speed')}>
            {settings.rate}×
          </button>
          <button aria-label="Narrator settings" onClick={() => open('narrator')}>
            <SlidersHorizontal />
          </button>
        </div>
      </div>
      <div className="timeline" title="Estimated listening time">
        <span>{clock(time / settings.rate)}</span>
        <input
          type="range"
          aria-label="Narration position"
          min="0"
          max={total}
          step=".1"
          value={time}
          style={{ '--at': (time * 100) / total + '%' }}
          onChange={(e) => {
            const pos = Number(e.target.value)
            player.seek(tracks.findLastIndex((t) => t.time <= pos))
          }}
        />
        <span>{clock(total / settings.rate)}</span>
      </div>
    </div>
  )
}
export function SpeechSettings({ settings, change, player, tracks, index }) {
  const [voices, setVoices] = useState([])
  useEffect(() => {
    const s = window.speechSynthesis
    const list = () =>
      setVoices(s?.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang)) || [])
    list()
    s?.addEventListener('voiceschanged', list)
    return () => s?.removeEventListener('voiceschanged', list)
  }, [])
  return (
    <>
      <label className="row">
        Voice
        <select value={settings.voice} onChange={(e) => change({ voice: e.target.value })}>
          {desktop ? (
            <>
              <option value="ai">Sarah · US neutral</option>
              <option value="heart">Heart · US conversational</option>
              <option value="michael">Michael · US calm</option>
              <option value="lj">LJ · Classic US</option>
            </>
          ) : (
            <option value="ai">LJ · English AI</option>
          )}
          {!ubuntu && <option value="device">Device voice</option>}
          {voices.map((v, i) => (
            <option key={i} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </label>
      <p className="note">
        {desktop
          ? 'These AI voices are included with Folio and work offline. Try 0.9× for a little more time between words. Listening times are estimates.'
          : 'The English AI voice runs on this device. First play downloads about 75 MB. Listening times are estimates.'}
      </p>
      <label className="row">
        Playback speed
        <select value={settings.rate} onChange={(e) => change({ rate: Number(e.target.value) })}>
          {speeds.map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        Read figure titles
        <input
          type="checkbox"
          role="switch"
          checked={settings.figures}
          onChange={(e) => change({ figures: e.target.checked })}
        />
      </label>
      <label className="row">
        Follow narration
        <input
          type="checkbox"
          role="switch"
          checked={settings.follow}
          onChange={(e) => change({ follow: e.target.checked })}
        />
      </label>
      <p className="note">
        Folio skips detected citations, tables and references. Figure titles use the first sentence of a
        caption. Complex layouts can affect reading order.
      </p>
      {tracks.length > 0 && (
        <div className="now">
          <b>Current passage</b>
          <p>{tracks[index]?.text}</p>
          <button className="textAction" onClick={() => player.seek(0)}>
            Back to title
          </button>
        </div>
      )}
    </>
  )
}
export function Speed({ rate, choose }) {
  return speeds.map((s) => (
    <button className="row" key={s} onClick={() => choose(s)}>
      {s}×{s === rate && <Check />}
    </button>
  ))
}
