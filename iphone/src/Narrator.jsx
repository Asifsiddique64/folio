import React, { useState, useEffect } from 'react'
import {
  Play, Pause, SkipBack, SkipForward, SlidersHorizontal, LoaderCircle, Check, Headphones,
} from 'lucide-react'
import { synthesized } from './audio'
import { available, installVoicePack, removePack, styles } from './voices'

function clock(value) {
  const secs = Math.floor(value)
  return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0')
}
function statusText({ background, playing, loading, ready, preparing }, section) {
  if (background?.building)
    return Math.floor((background.count / background.total) * 100) + '% prepared'
  if (loading) return background ? 'Starting audio…' : 'Preparing voice…'
  if (background) return playing ? 'Background play' : 'Audio ready'
  if (ready > 0) return clock(ready) + ' ready'
  return preparing ? 'Preparing ahead…' : section
}
const voicesUS = { sarah: 'Sarah', heart: 'Heart', michael: 'Michael' }
export const speeds = [0.75, 0.85, 0.9, 0.95, 1, 1.05, 1.15, 1.25, 1.5, 1.75, 2]
export function Narrator({ tracks, player, playback, settings, open }) {
  if (!tracks.length)
    return <div className="unavailable">No readable text was found. This PDF may need OCR.</div>
  const { index, playing, position, loading, background } = playback
  const current = tracks[index] ?? tracks[0],
    last = tracks.at(-1)
  const time = current.time + position * current.duration,
    total = last.time + last.duration
  const label = background?.building ? 'Background play progress' : playing ? 'Pause' : 'Play'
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
              {Object.hasOwn(voicesUS, settings.voice)
                ? voicesUS[settings.voice] + ' · US'
                : settings.voice === 'ai'
                  ? 'AI Narrator'
                  : 'Device voice'}
            </strong>
            <small>{statusText(playback, current.section)}</small>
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
            onClick={() => {
              if (background?.building) open('narrator')
              else if (playing) player.pause()
              else player.play()
            }}
          >
            {loading || background?.building ? <LoaderCircle className="spin" /> : playing ? <Pause /> : <Play />}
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
function BackgroundPlay({ player, playback, open, voice }) {
  const { background: track, playing } = playback
  const building = track?.building
  const partial = track && track.count < track.total
  return (
    <section className="voiceCard backgroundPlay" aria-label="Background play">
      <div className="backgroundTitle">
        <Headphones size={18} aria-hidden="true" />
        <strong>Background play</strong>
        {track && <span>{clock(track.seconds)} ready</span>}
      </div>
      {!synthesized(voice) ? (
        <p className="note">Choose LJ, Sarah, Heart or Michael to listen with the screen locked.</p>
      ) : !track ? (
        <>
          <p className="note">
            Listen with your screen locked. Folio pauses and prepares the rest of this paper on your
            device. Keep the app open until the audio is ready.
          </p>
          <button className="primary wide" onClick={() => player.prepareBackground()}>
            Prepare from here
          </button>
        </>
      ) : (
        <>
          {building && (
            <progress aria-label="Preparing narration" value={track.count} max={track.total} />
          )}
          <p className="note" role="status">
            {building
              ? 'Keep Folio open. Playing early stops preparation at the time shown.'
              : playing
                ? 'You can lock your screen now. Keep Folio running.'
                : partial
                  ? 'Only the part shown is ready. Start playback before locking your screen.'
                  : 'Start playback, then lock your screen. Keep Folio running.'}
          </p>
          <button
            className="primary wide"
            disabled={!track.count}
            onClick={() => {
              if (playing) player.pause()
              else {
                player.play()
                open('')
              }
            }}
          >
            {!track.count ? <LoaderCircle className="spin" /> : playing ? <Pause /> : <Play />}
            {!track.count ? 'Preparing audio…' : playing ? 'Pause' : partial ? 'Play ready part' : 'Play with screen off'}
          </button>
          <button className="textAction wide" onClick={() => player.cancelBackground()}>
            {building ? 'Cancel preparation' : 'Exit background play'}
          </button>
        </>
      )}
    </section>
  )
}
export function SpeechSettings({ settings, change, player, tracks, playback, open }) {
  const { index } = playback
  const [ready, installed] = useState(null)
  const [progress, update] = useState(null)
  const [problem, warn] = useState('')
  useEffect(() => {
    available().then(installed)
  }, [])
  async function download() {
    warn('')
    update(0)
    try {
      await installVoicePack(update)
      installed(true)
      change({ voice: 'sarah' })
    } catch {
      warn('Could not save the voices. Check Wi-Fi and available storage, then retry.')
    } finally {
      update(null)
    }
  }
  const [voices, setVoices] = useState([])
  useEffect(() => {
    const s = window.speechSynthesis
    const list = () =>
      setVoices(
        s
          ?.getVoices()
          .filter((v) => v.localService && /^en\b/i.test(v.lang))
          .sort((a, b) => Number(/^en[-_]US$/i.test(b.lang)) - Number(/^en[-_]US$/i.test(a.lang))) || [],
      )
    list()
    s?.addEventListener('voiceschanged', list)
    return () => s?.removeEventListener('voiceschanged', list)
  }, [])
  return (
    <>
      <label className="row">
        Voice
        <select value={settings.voice} onChange={(e) => change({ voice: e.target.value })}>
          <option value="ai">LJ · US English</option>
          {(ready || Object.hasOwn(styles, settings.voice)) && (
            <>
              <option value="sarah">Sarah · US neutral</option>
              <option value="heart">Heart · US conversational</option>
              <option value="michael">Michael · US calm</option>
            </>
          )}
          <option value="device">Device voice · US preferred</option>
          {voices.map((v, i) => (
            <option key={i} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      </label>
      {tracks.length > 0 && <BackgroundPlay {...{ player, playback, open }} voice={settings.voice} />}
      <div className="voiceCard">
        <strong>{ready ? 'US voices installed' : 'Natural US voices'}</strong>
        <p className="note">
          {ready
            ? 'For fewer pauses, tap Play, then Pause. Keep Folio open while the time marked “ready” grows. Tap Play again to listen. LJ and device voices start faster.'
            : 'Get Sarah, Heart and Michael for on-device narration. The 178 MB download comes from Hugging Face. Your papers stay on your device unless you choose to sync.'}
        </p>
        {problem && <p role="alert">{problem}</p>}
        {ready ? (
          <button
            className="textAction"
            onClick={async () => {
              if (Object.hasOwn(styles, settings.voice)) change({ voice: 'ai' })
              await removePack()
              installed(false)
            }}
          >
            Remove voice download
          </button>
        ) : (
          <button
            className="primary wide"
            onClick={download}
            disabled={ready === null || progress !== null}
          >
            {progress === null ? 'Download US voices' : 'Downloading ' + progress + '%'}
          </button>
        )}
      </div>
      {settings.voice === 'ai' && (
        <p className="note">LJ is the lightweight AI voice. First play downloads about 75 MB.</p>
      )}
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
