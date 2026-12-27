import { useRef, useEffect } from 'react'
import { mergeRecords, changeRecord, snapshot } from './records'
import { read, save, loadPaper, pdfBytes } from './library'
import { openDrive, cloudName } from './cloud'
import { scopeOf } from './names.js'
import { restoreTrack } from './passages'
import { fileName } from './titles.js'

const recordKey = (scope, key) => 'data:' + scope + ':' + key
const assetKey = (scope, id) => 'pdf:' + scope + ':' + id
const tasks = new Map()
function check(config) {
  if (!config || scopeOf(config) !== scopeOf(read('drive', null)))
    throw Error('Reconnect this ' + cloudName(config) + ' library.')
}
function persist(k, data) {
  if (!save(k, data)) throw Error('Device storage is full. Free space and try again.')
}
async function publish(config, key) {
  const name = recordKey(scopeOf(config), key)
  if (tasks.has(name)) return tasks.get(name)
  const work = (async () => {
    check(config)
    const cached = read(name, null)
    if (!cached?.dirty) return
    await openDrive(config).publish(key, cached.record)
    const latest = read(name, null)
    if (JSON.stringify(latest) === JSON.stringify(cached)) persist(name, { ...cached, dirty: false })
  })().finally(() => tasks.delete(name))
  tasks.set(name, work)
  return work
}
export async function sendPending(config) {
  if (!config) return
  const prefix = 'folio:' + recordKey(scopeOf(config), '')
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(prefix) && read(k.slice(6), null)?.dirty)
      await publish(config, k.slice(prefix.length))
  }
}
export async function copyLocal(file, dir, config) {
  check(config)
  const data = await pdfBytes(file.key)
  if (!data) throw Error('This paper is no longer on the device.')
  const drive = openDrive(config)
  const pdf = new Blob([data], { type: 'application/pdf' })
  const entry = await drive.upload(dir, fileName(file.name), pdf)
  const before = read(file.key, null)
  if (before) {
    const k = recordKey(drive.scope, file.key)
    const local = read(k, null)
    const mark = changeRecord(mergeRecords([]), null, { ...before, highlights: before.highlights || [] })
    persist(k, { record: mergeRecords([local?.record, mark]), dirty: true })
    await publish(config, file.key)
  }
  return entry
}
// Reading data kept on this device for the same PDF in a library that was connected before.
function earlier(key, name) {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith('folio:data:') && k.endsWith(':' + key) && k !== 'folio:' + name)
    .map((k) => read(k.slice(6), null)?.record)
    .filter(Boolean)
}
export async function openShared(item, report, toast) {
  const config = read('drive', null)
  if (!config || scopeOf(config) !== item.scope)
    throw Error('Choose a paper from the library that is connected now.')
  const drive = openDrive(config)
  const asset = assetKey(item.scope, item.id)
  const cached = read(asset, null)
  let paper
  if (cached && cached.etag === item.etag) {
    try {
      paper = await loadPaper({ key: cached.key, name: item.name }, report)
    } catch {}
  }
  if (!paper) {
    const data = await drive.bytes(item.id)
    paper = await loadPaper(new File([data], item.name, { type: 'application/pdf' }), report)
    if (paper.saved) save(asset, { key: paper.info.key, etag: item.etag })
  }
  const key = paper.info.key
  const name = recordKey(drive.scope, key)
  const old = read(name, null)
  const before = old ? [] : earlier(key, name)
  let remote = []
  try {
    remote = await drive.states(key)
  } catch {
    toast('Showing cached highlights. ' + cloudName(config) + ' will retry.')
  }
  const record = mergeRecords([old?.record, ...before, ...remote])
  const dirty =
    !!old?.dirty ||
    (before.length > 0 && JSON.stringify(record) !== JSON.stringify(mergeRecords(remote)))
  paper.state = paper.places.show(snapshot(record, paper), read('settings', {}).figures)
  paper.shared = { name, config, drive, key, item, record }
  if (!save(name, { record, dirty })) toast('Could not save reading data on this device.')
  return paper
}
export function useProgress(
  paper,
  position,
  figures,
  player,
  mark,
  setPage,
  setAnchor,
  scrollTo,
  toast,
) {
  const { shared: sync, places } = paper
  const returning = useRef(!!paper.view.state)
  const previous = useRef()
  previous.current ??= places.save(paper.view.state || paper.state, figures)
  const setting = useRef()
  setting.current = figures
  const { page, anchor, index, highlights } = position
  useEffect(() => {
    const old = previous.current
    const next = (previous.current = places.save(position, figures, old.highlights))
    if (!sync) {
      if (!save(paper.info.key, next)) toast('Storage unavailable. Your changes could not be saved.')
      return
    }
    const record = changeRecord(sync.record, old, next)
    if (record === sync.record) return
    sync.record = record
    if (!save(sync.name, { record, dirty: true }))
      toast('Storage full. Keep this page open until synced.')
    clearTimeout(sync.timer)
    sync.timer = setTimeout(
      () =>
        publish(sync.config, sync.key).catch(() => {
          if (!sync.warned) {
            toast('Changes saved here. Reconnect to resume ' + cloudName(sync.config) + ' sync.')
            sync.warned = true
          }
        }),
      1200,
    )
  }, [sync, anchor, index, page, highlights, toast, paper])
  useEffect(() => {
    if (!sync) return
    let stopped = false,
      busy = false
    async function refresh() {
      if (busy || document.hidden) return
      busy = true
      try {
        check(sync.config)
        await publish(sync.config, sync.key)
        const remote = await sync.drive.states(sync.key)
        if (stopped) return
        sync.warned = false
        const old = sync.record
        const result = mergeRecords([old, ...remote])
        if (JSON.stringify(result) === JSON.stringify(old)) return
        sync.record = result
        const figures = setting.current
        const saved = snapshot(result, paper)
        const next = places.show(saved, figures)
        persist(sync.name, { record: result, dirty: !!read(sync.name, null)?.dirty })
        previous.current = { ...previous.current, highlights: saved.highlights }
        mark(next.highlights)
        if (!player.playing && (result.progress?.at || 0) > (old.progress?.at || 0)) {
          previous.current = places.save(next, figures)
          player.seek(restoreTrack(player.list, next.index), false, next.index)
          setPage(next.page)
          setAnchor(next.anchor)
          requestAnimationFrame(() => scrollTo(next.anchor, next.page))
        }
      } catch (e) {
        if (!sync.warned && !stopped) {
          toast(e.message)
          sync.warned = true
        }
      } finally {
        busy = false
      }
    }
    const timer = setInterval(refresh, 30000)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('sync-paper', refresh)
    // Check for edits made while this tab was in the background.
    if (returning.current || read(sync.name, null)?.dirty) refresh()
    return () => {
      stopped = true
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('sync-paper', refresh)
    }
  }, [sync, player, scrollTo])
}
