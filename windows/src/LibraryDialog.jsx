import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Cloud,
  HardDrive,
  FileText,
  Plus,
  FolderPlus,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Pencil,
  Trash2,
  Library,
  Search,
  FolderInput,
  Check,
  LoaderCircle,
  X,
} from 'lucide-react'
import { library, parent, leaf, lastKey } from './shelf'
import { read, save, sample } from './library'
import { ubuntu } from './desktop'
import { GoogleSetup } from './GoogleSetup'

// Where the library is, in the words of the system.
const texts = ubuntu
  ? {
      here: 'On this computer',
      hint: 'Connect Google Drive to read these papers on your other devices.',
      files: 'Files',
      other: 'Use a synced folder',
      service: 'the synced folder',
    }
  : {
      here: 'On this PC',
      hint: 'Connect a synced cloud folder to access papers on other devices.',
      files: 'File Explorer',
      other: 'Connect OneDrive',
      service: 'OneDrive',
    }

export function LibraryDialog({ paper, show, toast, open, setPaper }) {
  const [info, setInfo] = useState(null)
  const [{ folders, files }, catalog] = useState({ folders: [], files: [] })
  const [selected, select] = useState(null)
  const [collapsed, fold] = useState([])
  const [query, find] = useState('')
  const [editor, edit] = useState(null)
  const [busy, setBusy] = useState(false)
  const [problem, error] = useState('')
  const [stamp, setStamp] = useState('')
  const [confirm, remove] = useState(false)
  const [progress, report] = useState('')
  const [setup, setUp] = useState(false)
  const checking = useRef(false),
    listed = useRef(false)
  const folder = selected ?? ''
  const scope = info?.scope
  const refresh = useCallback(async () => {
    checking.current = true
    try {
      const status = await library('status')
      setInfo(status)
      // Google Drive takes a moment to answer. Show the last list until then.
      if (status.direct && !listed.current)
        catalog(await library('list', { scope: status.scope, saved: true }))
      const result = await library('list', { scope: status.scope })
      if (status.direct) setInfo(await library('status'))
      listed.current = true
      catalog(result)
      select((old) => (!old || result.folders.includes(old) ? old : null))
      setStamp(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      error('')
    } catch (e) {
      error(e.message)
    } finally {
      checking.current = false
    }
  }, [])
  useEffect(() => {
    refresh()
    const id = setInterval(() => checking.current || refresh(), 8000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  useEffect(
    () =>
      window.folio.onProgress((done, total) =>
        report(total ? 'Copying ' + (done + 1) + ' of ' + total + '…' : ''),
      ),
    [],
  )
  useEffect(() => {
    const destination = () => (document.body.dataset.destination = folder)
    destination()
    return () => {
      delete document.body.dataset.destination
    }
  }, [folder])
  function visit(path) {
    find('')
    select(path)
    fold((f) => f.filter((a) => path !== a && !path?.startsWith(a + '/')))
  }
  function form(rel = '', kind = 'dir') {
    edit({
      kind,
      rel,
      name: rel ? (kind === 'dir' ? leaf(rel) : leaf(rel).slice(0, -4)) : '',
      folder: rel ? parent(rel) : folder,
    })
    remove(false)
  }
  async function action(fn) {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function submit(e) {
    e.preventDefault()
    const { rel, kind, name, folder: target } = editor
    if (!confirm && !name.trim()) return toast('Enter a name first.')
    await action(async () => {
      const path = await library(confirm ? 'trash' : rel ? 'move' : 'create', {
        scope,
        rel,
        folder: target,
        name: name.trim() + (kind === 'file' ? '.pdf' : ''),
        kind,
      })
      const last = read(lastKey(scope), '')
      if (rel && (last === rel || last.startsWith(rel + '/'))) {
        const next = path ? path + last.slice(rel.length) : ''
        save(lastKey(scope), next)
        if (!next) await show(sample)
        else
          setPaper((old) =>
            old?.info.path === last ? { ...old, info: { ...old.info, path: next } } : old,
          )
      }
      edit(null)
      await refresh()
      visit(confirm ? parent(rel) : kind === 'dir' ? path : target)
    })
  }
  const children = new Map()
  for (const path of folders) {
    const par = parent(path)
    if (!children.has(par)) children.set(par, [])
    children.get(par).push(path)
  }
  const tree = (path, level) => {
    const names = children.get(path) || []
    const hidden = collapsed.includes(path)
    return (
      <React.Fragment key={path}>
        <div
          className={'branch ' + (path === selected ? 'chosen' : '')}
          style={{ paddingLeft: level * 14 }}
        >
          {names.length ? (
            <button
              aria-expanded={!hidden}
              aria-label={(hidden ? 'Expand ' : 'Collapse ') + (leaf(path) || 'Folio')}
              onClick={() => fold((c) => (hidden ? c.filter((f) => f !== path) : [...c, path]))}
            >
              {hidden ? <ChevronRight /> : <ChevronDown />}
            </button>
          ) : (
            <i />
          )}
          <button title={path || 'Folio'} onClick={() => visit(path)}>
            {selected === path ? <FolderOpen /> : <Folder />}
            <span>{leaf(path) || 'Folio'}</span>
          </button>
        </div>
        {!hidden && names.map((name) => tree(name, level + 1))}
      </React.Fragment>
    )
  }
  const q = query.toLowerCase().trim()
  const visibleFiles = files.filter((f) =>
    q ? f.path.toLowerCase().includes(q) : selected === null || f.folder === folder,
  )
  const dirs = selected !== null && !q ? children.get(folder) || [] : []
  async function reopen(next) {
    // Go on with the same paper after moving from one cloud folder to another.
    const last = read(lastKey(scope), '')
    if (next.connected && (info.connected || ubuntu) && last && !read(lastKey(next.scope), '')) {
      const { files } = await library('list', { scope: next.scope })
      if (files.some((file) => file.path === last)) save(lastKey(next.scope), last)
    }
    sessionStorage.setItem('show-library', 'yes')
    location.reload()
  }
  function connect(service) {
    if (ubuntu && service === 'Google Drive') return setUp(true)
    action(async () => {
      const next = await library(service ? 'connect' : 'disconnect', { service })
      if (next) await reopen(next)
    })
  }
  const { connected, direct, service } = info || {}
  const place = !connected ? texts.here : direct ? service : ubuntu ? 'Synced folder' : service + ' folder'
  const checked = problem ? 'Folder unavailable' : 'Folder checked ' + stamp
  const state = direct
    ? info.problem || (info.waiting ? 'Sending changes…' : stamp ? 'Checked ' + stamp : 'Checking…')
    : ubuntu
      ? checked
      : checked + ' · Check upload status in ' + service + '.'
  return (
    <>
      <div className="shelfActions">
        <label>
          <Search />
          <input
            placeholder="Search all PDFs"
            aria-label="Search all PDFs"
            type="search"
            value={query}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <button onClick={() => form()} disabled={busy || !!problem}>
          <FolderPlus />
          New folder
        </button>
        <label className="importBtn">
          <Plus />
          Add PDF
          <input
            type="file"
            aria-label="Add PDF"
            accept=".pdf,application/pdf"
            disabled={busy || !!problem}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                file.destination = folder
                show(file)
              }
            }}
          />
        </label>
      </div>
      <div className="shelfBody">
        <nav aria-label="Library folders">
          <button
            className={'allPapers ' + (selected === null ? 'chosen' : '')}
            onClick={() => visit(null)}
          >
            <Library />
            All papers<small>{files.length}</small>
          </button>
          <h3>Folders</h3>
          {tree('', 0)}
        </nav>
        <div className="shelfMain">
          <div className="shelfTrail">
            <strong title={folder}>
              {q
                ? 'Search results'
                : selected === null
                  ? 'All papers'
                  : 'Folio' + (folder ? ' / ' + folder.split('/').join(' / ') : '')}
            </strong>
            {!!folder && !q && (
              <button
                aria-label="Edit current folder"
                title="Rename or move this folder"
                onClick={() => form(folder)}
              >
                <Pencil />
              </button>
            )}
            <button
              title="Refresh library"
              aria-label="Refresh library"
              onClick={() => {
                refresh()
                window.dispatchEvent(new Event('folio-refresh'))
              }}
            >
              <RefreshCw />
            </button>
          </div>
          <div className="paperRows">
            {problem && (
              <div className="shelfEmpty" role="alert">
                {problem}
              </div>
            )}
            {!problem &&
              dirs.map((path) => (
                <div key={path} className="libraryitem">
                  <button onClick={() => visit(path)}>
                    <Folder />
                    <span>{leaf(path)}</span>
                  </button>
                  <button
                    aria-label={'Edit folder ' + path}
                    title="Rename or move folder"
                    onClick={() => form(path)}
                  >
                    <Pencil />
                  </button>
                </div>
              ))}
            {!problem &&
              visibleFiles.map((file) => (
                <div className="libraryitem" key={file.path}>
                  <button title={file.path} onClick={() => show(file)}>
                    <FileText />
                    <span>
                      {file.name.slice(0, -4)}
                      <small>{file.waiting || file.folder || 'Folio'}</small>
                    </span>
                    {file.path === paper?.info.path && <Check />}
                  </button>
                  <button
                    title="Move or rename paper"
                    aria-label={'Edit paper ' + file.name}
                    onClick={() => form(file.path, 'file')}
                  >
                    <FolderInput />
                  </button>
                </div>
              ))}
            {!problem && !dirs.length && !visibleFiles.length && (
              <div className="shelfEmpty">
                <FolderOpen />
                <strong>
                  {q ? 'No matching papers' : direct && !stamp ? 'Loading papers…' : 'No PDFs here yet'}
                </strong>
                {!q && <span>Drop a PDF here or use Add PDF.</span>}
              </div>
            )}
            {!q && selected === null && (
              <div className="libraryitem sampleItem">
                <button onClick={() => (paper?.info.key === 'sample' ? open('') : show(sample))}>
                  <FileText />
                  <span>
                    {sample.name}
                    <small>Sample paper · 3 pages</small>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="cloudStrip">
        {connected ? <Cloud /> : <HardDrive />}
        <div>
          <strong>{place}</strong>
          <small title={info?.root}>
            {connected ? info.root + (direct ? ' · ' + info.user : '') : texts.hint}
          </small>
          {(progress || connected) && <small>{progress || state}</small>}
        </div>
        <button
          aria-label={'Show library in ' + (direct ? service : texts.files)}
          title={'Show library in ' + (direct ? service : texts.files)}
          disabled={busy}
          onClick={() => action(() => library('reveal', { scope }))}
        >
          <FolderOpen />
        </button>
        {busy && <LoaderCircle className="spin" />}
        <button
          className="cloudAction"
          disabled={!info || busy}
          onClick={() => connect(connected ? null : texts.service)}
        >
          {connected ? 'Disconnect' : texts.other}
        </button>
        {info && (service !== 'Google Drive' || info.signedOut) && (
          <button className="cloudAction main" disabled={busy} onClick={() => connect('Google Drive')}>
            <Cloud />
            {direct ? 'Sign in again' : connected ? 'Switch to Google Drive' : 'Connect Google Drive'}
          </button>
        )}
      </div>
      {setup && (
        <GoogleSetup
          {...{ progress, toast }}
          papers={direct ? 0 : files.length}
          close={() => setUp(false)}
          done={reopen}
        />
      )}
      {editor && (
        <div className="editorShade" onClick={() => !busy && edit(null)}>
          <form className="shelfEditor" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
            <header>
              <h2>
                {confirm
                  ? 'Move to trash?'
                  : !editor.rel
                    ? 'New folder'
                    : editor.kind === 'dir'
                      ? 'Edit folder'
                      : 'Edit paper'}
              </h2>
              <button type="button" aria-label="Cancel editing" onClick={() => edit(null)}>
                <X />
              </button>
            </header>
            {confirm ? (
              <p>
                Move “{leaf(editor.rel)}” to _Folio/Trash in this library?{' '}
                {connected ? (direct || !ubuntu ? service : 'Your cloud service') : ''}
                {connected ? ' will move it on every synced device. ' : ''}You can restore it in{' '}
                {direct ? service : texts.files}.
              </p>
            ) : (
              <>
                <label>
                  Name
                  <input
                    autoFocus
                    required
                    maxLength={160}
                    value={editor.name}
                    onChange={(e) => edit({ ...editor, name: e.target.value })}
                  />
                </label>
                <label>
                  Folder
                  <select
                    value={editor.folder}
                    onChange={(e) => edit({ ...editor, folder: e.target.value })}
                  >
                    {['', ...folders]
                      .filter(
                        (p) =>
                          !editor.rel ||
                          editor.kind === 'file' ||
                          (p !== editor.rel && !p.startsWith(editor.rel + '/')),
                      )
                      .map((p) => (
                        <option key={p} value={p}>
                          Folio{p ? ' / ' + p.split('/').join(' / ') : ''}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}
            <div className="actions">
              {editor.rel && !confirm && (
                <button type="button" className="removeBtn" onClick={() => remove(true)}>
                  <Trash2 />
                  Remove
                </button>
              )}
              <button type="button" onClick={() => edit(null)}>
                Cancel
              </button>
              <button disabled={busy} type="submit" className={confirm ? 'danger' : 'primary'}>
                {confirm ? 'Move to trash' : editor.rel ? 'Save' : 'Create folder'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
