import { useEffect, useRef } from 'react'
import { restoreTrack } from './passages'
import { legacyPDF, loadPaper, read, sample, save } from './library'
import { mergeRecords, snapshot, changeRecord } from './records'
import { fileName } from './titles.js'

export const library = (action, args) => window.folio.library(action, args)
export const parent = (rel) => rel.split('/').slice(0, -1).join('/')
export const leaf = (rel) => rel.split('/').at(-1)
export const lastKey = (scope) => 'last-path:' + scope
const cache = (scope, key) => 'reading:' + scope + ':' + key
let startPromise

// Older desktop releases used IndexedDB. Only migrate into the local folder,
// before the user can choose whether to copy that library into a cloud folder.
export function initializeLibrary() {
  startPromise ??= (async () => {
    const info = await library('status')
    if (!info.connected && !read('migrated-v1', false)) {
      const last = read('last', 'sample')
      const failures = []
      for (const entry of read('list', [])) {
        try {
          const raw = await legacyPDF(entry.key)
          if (!raw) continue
          const data = raw instanceof ArrayBuffer ? raw : await raw.arrayBuffer()
          const rel = await library('import', {
            scope: info.scope,
            folder: '',
            name: entry.name,
            bytes: new Uint8Array(data),
          })
          const state = read(entry.key, null)
          if (state && !(await library('states', { scope: info.scope, key: entry.key })).length) {
            const record = changeRecord(mergeRecords([]), null, state)
            await library('publish', { scope: info.scope, key: entry.key, state: record })
          }
          if (entry.key === last) save(lastKey(info.scope), rel)
        } catch {
          failures.push(entry.name)
        }
      }
      if (failures.length)
        info.warning = 'Some older papers could not be copied. Folio will retry next time.'
      else save('migrated-v1', true)
    }
    return info
  })()
  return startPromise
}

// Reading data kept on this PC for the same PDF in a cloud folder that was connected before.
function earlier(key, scopes) {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith('folio:reading:') && k.endsWith(':' + key))
    .filter((k) => !scopes.some((scope) => k === 'folio:' + cache(scope, key)))
    .map((k) => read(k.slice(6), null)?.record)
    .filter(Boolean)
}
export async function openDesktop(item, report, toast) {
  const { scope, localScope, connected } = await initializeLibrary()
  if (item.key === sample.key) return loadPaper(item, report)
  const incoming = item instanceof File
  let rel = item.path
  const file = incoming
    ? item
    : new File([await library('read', { scope, rel })], leaf(rel), { type: 'application/pdf' })
  const paper = await loadPaper(file, report)
  const key = paper.info.key
  if (incoming) {
    try {
      rel = await library('import', {
        scope,
        folder: item.destination || '',
        // The library shows the title of the paper instead of the name of the download.
        name: paper.title ? fileName(paper.title) : file.name,
        was: file.name,
        source: window.folio.sourcePath(file),
        bytes: new Uint8Array(await file.arrayBuffer()),
      })
    } catch (e) {
      paper.saved = false
      toast('PDF opened, but could not be saved. ' + e.message)
    }
  }
  const local = read(cache(scope, key), null)
  let remote = []
  try {
    remote = await library('states', { scope, key })
  } catch {
    toast('Could not load shared reading data. Folio will retry.')
  }
  const before = connected && !local ? earlier(key, [scope, localScope]) : []
  const record = mergeRecords([local?.record, ...before, ...remote])
  const dirty =
    !!local?.dirty ||
    (before.length > 0 && JSON.stringify(record) !== JSON.stringify(mergeRecords(remote)))
  if (remote.length || dirty) save(cache(scope, key), { record, dirty })
  paper.state = paper.places.show(snapshot(record, paper), read('settings', {}).figures)
  paper.info.path = rel
  paper.sync = { scope, key, record, connected, dirty }
  if (rel) paper.label = leaf(rel).replace(/\.pdf$/i, '')
  return paper
}

export function useReadingSync(
  paper,
  position,
  figures,
  mark,
  player,
  scrollTo,
  setPage,
  setAnchor,
  toast,
) {
  const { sync, places } = paper
  const returning = useRef(!!paper.view.state)
  const previous = useRef()
  previous.current ??= places.save(paper.view.state || paper.state, figures)
  const setting = useRef()
  setting.current = figures
  const { page, anchor, index, highlights } = position
  const lastWarning = useRef(0)
  function warn() {
    if (Date.now() - lastWarning.current > 45000) {
      toast('Reading data unavailable. Check the library folder. Folio will retry.')
      lastWarning.current = Date.now()
    }
  }
  function persist() {
    if (!save(cache(sync.scope, sync.key), { record: sync.record, dirty: sync.dirty }))
      toast('Local storage is full. Check the library folder before closing.')
  }
  async function publish() {
    if (!sync?.dirty || sync.pending) return
    const { scope, key, record } = sync
    sync.pending = true
    try {
      await library('publish', { scope, key, state: record })
      if (sync.record === record) {
        sync.dirty = false
        persist()
      }
    } catch {
      warn()
    } finally {
      sync.pending = false
      if (sync.dirty && sync.record !== record) publish()
    }
  }

  useEffect(() => {
    const old = previous.current
    const next = (previous.current = places.save(position, figures, old.highlights))
    if (!sync) {
      if (!save(paper.info.key, next)) toast('Storage is unavailable. Changes will not be saved.')
      return
    }
    const update = changeRecord(sync.record, old, next)
    if (update !== sync.record) {
      sync.record = update
      sync.dirty = true
      persist()
    }
    publish()
  }, [sync, page, anchor, index, highlights, toast, paper])

  useEffect(() => {
    if (!sync) return
    let stopped = false,
      busy = false
    const refresh = async () => {
      if (busy) return
      busy = true
      try {
        await publish()
        if (!sync.connected || stopped) return
        const states = await library('states', { scope: sync.scope, key: sync.key })
        if (stopped) return
        const prior = sync.record
        const result = mergeRecords([prior, ...states])
        if (JSON.stringify(prior) === JSON.stringify(result)) return
        sync.record = result
        persist()
        const figures = setting.current
        const saved = snapshot(result, paper)
        const next = places.show(saved, figures)
        const prev = previous.current
        if (JSON.stringify(saved.highlights) !== JSON.stringify(prev.highlights)) {
          previous.current = { ...prev, highlights: saved.highlights }
          mark(next.highlights)
        }
        // Do not interrupt active playback. An idle reader follows newer progress.
        if (!player.playing && (result.progress?.at || 0) > (prior.progress?.at || 0)) {
          previous.current = places.save(next, figures)
          player.seek(restoreTrack(player.list, next.index), false, next.index)
          setPage(next.page)
          setAnchor(next.anchor)
          requestAnimationFrame(() => scrollTo(next.anchor, next.page))
        }
      } catch {
        warn()
      } finally {
        busy = false
      }
    }
    const timer = setInterval(refresh, 12000)
    window.addEventListener('focus', refresh)
    window.addEventListener('folio-refresh', refresh)
    if (returning.current) refresh()
    return () => {
      stopped = true
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('folio-refresh', refresh)
    }
  }, [sync, paper, player, scrollTo])
}
