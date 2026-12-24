import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Ellipsis,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LibraryBig,
  Plus,
  RefreshCw,
  Search,
  Share,
  Trash2,
  SlidersHorizontal,
  LoaderCircle,
} from 'lucide-react'
import { read, save, remove, sample, pdfBytes } from './library'
import { join, leaf, parent, checkName, scopeOf } from './names.js'
import { openDrive, cloudName, adopt, disconnect } from './cloud'
import { prepare, connect, redirectUri } from './drive'
import * as google from './google.js'
import { copyLocal, sendPending } from './sync'
import { fileName } from './titles.js'

const compare = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })
const asPDF = (name) => name.replace(/\.pdf$/i, '') + '.pdf'
const under = (dir, path) => dir === path || dir.startsWith(path + '/')
const validId = (id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
const Go = ({ to, children }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
)
function GoogleSetup({ config, action, busy, done }) {
  const typed = google.signIn()
  const [clientId, client] = useState(typed?.clientId || '')
  const [secret, password] = useState(typed?.secret || '')
  const [folder, choose] = useState(typed?.folder || config?.folder || 'Folio')
  const [code, paste] = useState('')
  const [, update] = useState()
  const finish = (answer) => action(async () => done(await adopt(await google.finish(answer))))
  useEffect(() => {
    // Back from Google. The answer can also arrive while this page is open.
    const check = () => {
      const { answer } = google.pending() || {}
      if (answer) finish(answer)
      update({})
    }
    check()
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  const ready = google.signedIn({ clientId, secret })
  const waiting = google.pending()?.state && google.address(google.pending())
  return (
    <>
      <details>
        <summary>One-time Google setup</summary>
        <ol>
          <li>
            This is easiest on a computer. Open{' '}
            <Go to="https://console.cloud.google.com/auth/overview/personal">
              Google Cloud, Personal mode
            </Go>{' '}
            with the Google account that holds your papers. Choose Web application.
          </li>
          <li>
            Add this exact address under Authorized JavaScript origins.{' '}
            <code>{location.origin}</code> Add this one under Authorized redirect URIs.{' '}
            <code>{redirectUri}</code> If a field is missing, add its address later under{' '}
            <Go to="https://console.cloud.google.com/auth/clients">Clients</Go>.
          </li>
          <li>
            Continue, then copy the Client ID and the Client secret. Google shows the secret only once.
            Keep both for your other devices.
          </li>
          <li>
            Open the{' '}
            <Go to="https://console.cloud.google.com/apis/library/drive.googleapis.com">
              Google Drive API
            </Go>{' '}
            page, check that the same project is selected, and choose Enable.
          </li>
          <li>For a school or work account, your administrator may need to approve this.</li>
        </ol>
      </details>
      <label>
        Client ID
        <input
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          placeholder="….apps.googleusercontent.com"
          value={clientId}
          onChange={(e) => client(e.target.value.trim())}
        />
      </label>
      <label>
        Client secret
        <input
          type="password"
          autoComplete="off"
          value={secret}
          onChange={(e) => password(e.target.value.trim())}
        />
      </label>
      <label>
        Folder in My Drive
        <input value={folder} onChange={(e) => choose(e.target.value)} />
      </label>
      <p className="note">
        Use the folder of Folio for Windows, such as Folio. Folio creates missing folders. Google grants
        read and write access to your Drive. Folio only uses this folder. The ID, secret and sign-in stay
        on this device.
      </p>
      <button
        className="primary wide"
        disabled={busy || !google.validClient(clientId)}
        onClick={() =>
          action(async () => {
            if (ready) return done(await adopt(await google.connect(folder, ready)))
            location.assign(await google.begin({ clientId, secret, folder }))
          })
        }
      >
        {busy ? <LoaderCircle className="spin" /> : <Cloud />}
        {ready ? 'Use this folder' : 'Sign in with Google'}
      </button>
      {waiting && (
        <details>
          <summary>Google did not open or did not return here?</summary>
          <p className="note">
            Open the <Go to={waiting}>Google sign-in in the browser</Go>. At the end, copy the code shown
            there, return to Folio and paste it.
          </p>
          <label>
            Sign-in code
            <input value={code} autoComplete="off" onChange={(e) => paste(e.target.value)} />
          </label>
          <button className="row" disabled={busy || !code} onClick={() => finish(code)}>
            Finish sign-in
          </button>
        </details>
      )}
    </>
  )
}
function MicrosoftSetup({ config, action, busy, done }) {
  const [id, client] = useState(config?.clientId || '')
  const [path, folder] = useState(config?.folder || 'Folio')
  const [ready, setReady] = useState(false)
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    setReady(false)
    if (validId(id))
      prepare(id)
        .then(() => {
          if (active) setReady(true)
        })
        .catch(() => warn('Sign-in unavailable. Check your connection.'))
    return () => {
      active = false
    }
  }, [id])
  return (
    <>
      <details>
        <summary>One-time Microsoft setup</summary>
        <ol>
          <li>
            In{' '}
            <Go to="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">
              Microsoft Entra
            </Go>
            , open App registrations and choose New registration. Name it Folio. Select organizational
            directories and personal Microsoft accounts.
          </li>
          <li>
            Add this exact redirect URI under Single-page application. <code>{redirectUri}</code>
          </li>
          <li>
            Under API permissions, add Microsoft Graph, Delegated permissions, Files.ReadWrite. Copy the
            Application (client) ID from Overview. Never enter a secret.
          </li>
          <li>For a work account, your administrator may need to approve the registration.</li>
        </ol>
      </details>
      <label>
        Application (client) ID
        <input
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="Microsoft application ID"
          value={id}
          onChange={(e) => client(e.target.value.trim())}
        />
      </label>
      <label>
        OneDrive path
        <input value={path} onChange={(e) => folder(e.target.value)} />
      </label>
      <p className="note">
        Use the Windows library path, such as Documents/Folio. Folio creates missing folders. Microsoft
        grants read and write access to your files. Folio uses the chosen library and keeps local papers
        separate.
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary wide"
        disabled={!ready || busy}
        onClick={() => action(async () => done(await adopt(await connect(id, path))))}
      >
        {busy ? <LoaderCircle className="spin" /> : <Cloud />}Sign in with Microsoft
      </button>
    </>
  )
}
function Setup({ config, action, busy, done, cancel, toast, warn }) {
  const [service, choose] = useState(google.pending()?.answer ? 'Google Drive' : cloudName(config))
  const connected = config && cloudName(config) === service ? config : null
  const Form = service === 'OneDrive' ? MicrosoftSetup : GoogleSetup
  return (
    <div className="setup">
      <div className="bookTabs">
        {['Google Drive', 'OneDrive'].map((name) => (
          <button
            key={name}
            disabled={busy}
            aria-pressed={name === service}
            onClick={() => {
              choose(name)
              warn('')
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <h3>Sync with Folio for Windows</h3>
      <p className="note">
        {connected
          ? 'Connected to ' + connected.username + ' · ' + connected.folder
          : 'Connect your own ' +
            (service === 'OneDrive' ? 'Microsoft app registration' : 'Google client') +
            ' to share PDFs, folders, highlights and listening position. Sync runs while Folio is open.'}
      </p>
      {config && !connected && (
        <p className="note">
          This replaces the {cloudName(config)} connection on this device. Its papers stay there. To
          bring them along with their highlights, first connect {service} in Folio for Windows.
        </p>
      )}
      <Form key={service} {...{ action, busy, done }} config={connected} />
      {connected ? (
        <button
          className="row"
          disabled={busy}
          onClick={() =>
            action(async () => {
              await sendPending(config).catch(() =>
                toast('Some changes could not be sent. They stay on this device.'),
              )
              await disconnect()
              done(null)
            })
          }
        >
          Disconnect and keep files in {service}
        </button>
      ) : (
        <>
          <h3>Only copy a PDF</h3>
          <p className="note">
            Install the {service} app on your iPhone and sign in. In Files, open Browse, tap the More
            menu, then Edit and enable {service}. Choose a PDF from Files to save a local copy. This
            option does not sync highlights.
          </p>
          <button className="row" onClick={() => done('files')}>
            Choose from Files
          </button>
        </>
      )}
      <button className="row" disabled={busy} onClick={cancel}>
        Back to library
      </button>
    </div>
  )
}
export function Library({ paper, list, updateList, browse, open, show, toast }) {
  const [config, configure] = useState(() => read('drive', null))
  const [cloud, setCloud] = useState(() => !!config && !!paper?.shared)
  const drive = useMemo(() => (config ? openDrive(config) : null), [config])
  const service = cloudName(config)
  const [localDirs, dirs] = useState(() => read('folders', []))
  const [index, store] = useState(() => read('catalog:' + drive?.scope, null))
  const [setup, settings] = useState(() => !!google.pending()?.answer)
  const [selected, select] = useState(null)
  const [collapsed, fold] = useState([])
  const [query, search] = useState('')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [editor, edit] = useState(null)
  const [removing, confirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [time, check] = useState('')
  const tab = useRef()
  const dir = selected || ''
  const folders = (cloud ? Object.keys(index?.folders || {}).filter(Boolean) : [...localDirs]).sort(
    compare,
  )
  const files = cloud ? index?.files || [] : list.map((p) => ({ ...p, dir: p.dir || '' }))
  async function action(fn) {
    if (busy) return
    working(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn(
        e.message?.length < 150
          ? e.message
          : 'Could not complete the request. Check your connection or sign in again.',
      )
    } finally {
      working(false)
    }
  }
  async function refresh() {
    if (!drive || tab.current === drive) return
    tab.current = drive
    setLoading(true)
    try {
      const next = await drive.list()
      if (tab.current !== drive) return
      store(next)
      select((old) => (!old || Object.hasOwn(next.folders, old) ? old : null))
      await sendPending(config)
      window.dispatchEvent(new Event('sync-paper'))
      check(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      warn('')
    } catch (e) {
      warn(navigator.onLine ? e.message : 'Offline. Available copies are shown.')
    } finally {
      if (tab.current === drive) {
        tab.current = null
        setLoading(false)
      }
    }
  }
  useEffect(() => {
    if (!drive || !cloud || setup || editor) return
    refresh()
    const tick = () => {
      if (!document.hidden) refresh()
    }
    const timer = setInterval(tick, 45000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [cloud, drive, setup, !!editor])
  function visit(path) {
    search('')
    select(path)
    fold((c) => c.filter((d) => !path || !under(path, d)))
  }
  function changeTab(value) {
    warn('')
    visit(null)
    if (value && !config) settings(true)
    else setCloud(value)
  }
  function form(path = '', file = null) {
    warn('')
    confirm(false)
    edit({
      path,
      file,
      name: file ? file.name.replace(/\.pdf$/i, '') : leaf(path),
      dir: file ? file.dir : path ? parent(path) : dir,
    })
  }
  function saveFolders(next) {
    if (!save('folders', next)) throw Error('Could not save folders. Free some storage.')
    dirs(next)
  }
  async function submit(e) {
    e.preventDefault()
    const { path, file, dir: target } = editor
    const name = editor.name.trim()
    await action(async () => {
      if (!removing) checkName(name)
      const next = join(target, name)
      if (!file && path && under(target, path)) throw Error('A folder cannot go inside itself.')
      if (!file && !removing && folders.some((f) => f !== path && compare(f, next) === 0))
        throw Error('That folder already exists.')
      if (
        removing &&
        !file &&
        (files.some((f) => f.dir === path) || folders.some((f) => f.startsWith(path + '/')))
      )
        throw Error('Move all contents out before removing a folder.')
      if (cloud) {
        const id = file?.id || index.folders[path]
        if (removing) await drive.trash(id, file?.etag)
        else if (file || path)
          await drive.move(id, index.folders[target], file ? asPDF(name) : name, file?.etag)
        else await drive.create(index.folders[target], name)
        await refresh()
      } else if (file) {
        if (removing) {
          await remove(file.key)
          updateList(list.filter((f) => f.key !== file.key))
        } else updateList(list.map((f) => (f.key === file.key ? { ...f, name, dir: target } : f)))
      } else if (!path) saveFolders([...localDirs, next])
      else if (removing) saveFolders(localDirs.filter((d) => d !== path))
      else {
        const move = (d) => (under(d, path) ? next + d.slice(path.length) : d)
        saveFolders(localDirs.map(move))
        updateList(list.map((f) => ({ ...f, dir: move(f.dir || '') })))
      }
      if (
        removing &&
        file &&
        (cloud ? file.id === paper?.shared?.item.id : !paper?.shared && file.key === paper?.info.key)
      ) {
        await show(sample)
      }
      edit(null)
      visit(removing ? (file?.dir ?? parent(path)) : file ? target : next)
    })
  }
  async function share(file) {
    const bytes = await pdfBytes(file.key)
    if (!bytes) throw Error('No local PDF found.')
    const pdf = new File([bytes], fileName(file.name), { type: 'application/pdf' })
    if (navigator.canShare?.({ files: [pdf] })) {
      try {
        await navigator.share({ files: [pdf] })
      } catch (e) {
        if (e.name !== 'AbortError') throw e
      }
    } else {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(pdf)
      link.download = pdf.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 20000)
    }
  }
  function done(value) {
    if (value === 'files') {
      browse({ dir: '' })
      return
    }
    configure(value)
    store(value ? read('catalog:' + scopeOf(value), null) : null)
    settings(false)
    setCloud(!!value)
    visit(null)
    check('')
    const { shared } = paper || {}
    // After another sign-in to the same library, its paper stays open.
    if (value && JSON.stringify(shared?.config) === JSON.stringify(value)) return
    if (!value || shared) save('last-drive', null)
    if (shared) show(sample, { stay: !!value })
  }
  const status = error && (
    <p className="bookError" role="alert">
      {error}
    </p>
  )
  if (setup)
    return (
      <>
        {status}
        <Setup
          {...{ config, busy, action, done, toast, warn }}
          cancel={() => {
            settings(false)
            warn('')
          }}
        />
      </>
    )
  if (editor) {
    const { file, path } = editor
    return (
      <form className="bookEdit" onSubmit={submit}>
        <h3>
          {removing
            ? 'Remove ' + (file ? 'paper' : 'folder') + '?'
            : file
              ? 'Edit paper'
              : path
                ? 'Edit folder'
                : 'New folder'}
        </h3>
        {removing ? (
          <p>
            {cloud
              ? 'Move this item to _Folio/Trash on all synced devices?'
              : file
                ? 'Remove the local copy and its highlights from this device?'
                : 'Remove this empty folder?'}
          </p>
        ) : (
          <>
            <label>
              Name
              <input
                autoFocus
                value={editor.name}
                required
                maxLength={160}
                onChange={(e) => edit({ ...editor, name: e.target.value })}
              />
            </label>
            <label>
              Folder
              <select value={editor.dir} onChange={(e) => edit({ ...editor, dir: e.target.value })}>
                {['', ...folders]
                  .filter((d) => !path || !under(d, path))
                  .map((d) => (
                    <option key={d} value={d}>
                      Folio{d ? ' / ' + d.split('/').join(' / ') : ''}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {status}
        <div className="actions">
          <button
            disabled={busy}
            type="button"
            onClick={() => {
              edit(null)
              warn('')
            }}
          >
            Cancel
          </button>
          <button disabled={busy} className={removing ? 'danger' : 'primary'}>
            {busy ? 'Working…' : removing ? 'Remove' : file || path ? 'Save' : 'Create folder'}
          </button>
        </div>
        {file && !cloud && !removing && (
          <>
            <button type="button" className="row" onClick={() => action(() => share(file))}>
              <span>
                <Share />
                Save PDF to Files
              </span>
            </button>
            {config && (
              <button
                type="button"
                className="row"
                onClick={() =>
                  action(async () => {
                    await copyLocal(file, '', config)
                    edit(null)
                    changeTab(true)
                    toast('Copied to ' + service + ' with reading data.')
                  })
                }
              >
                <span>
                  <Cloud />
                  Copy to {service} with highlights
                </span>
              </button>
            )}
          </>
        )}
        {(file || path) && !removing && (
          <button className="row removeBook" type="button" onClick={() => confirm(true)}>
            <span>
              <Trash2 />
              Remove
            </span>
          </button>
        )}
      </form>
    )
  }
  const tree = (dir, depth = 0) => {
    const children = folders.filter((f) => parent(f) === dir)
    const hidden = collapsed.includes(dir)
    return (
      <React.Fragment key={dir}>
        <div
          className={'branch ' + (selected === dir ? 'chosen' : '')}
          style={{ paddingLeft: Math.min(depth, 6) * 13 }}
        >
          {children.length ? (
            <button
              aria-label={(hidden ? 'Expand ' : 'Collapse ') + (dir || 'Folio')}
              aria-expanded={!hidden}
              onClick={() => fold(hidden ? collapsed.filter((x) => x !== dir) : [...collapsed, dir])}
            >
              {hidden ? <ChevronRight /> : <ChevronDown />}
            </button>
          ) : (
            <i />
          )}
          <button onClick={() => visit(dir)}>
            {selected === dir ? <FolderOpen /> : <Folder />}
            <span>{leaf(dir) || 'Folio'}</span>
          </button>
          {dir && (
            <button aria-label={'Edit folder ' + dir} onClick={() => form(dir)}>
              <Ellipsis />
            </button>
          )}
        </div>
        {!hidden && children.map((f) => tree(f, depth + 1))}
      </React.Fragment>
    )
  }
  const q = query.toLowerCase().trim()
  const matchingFolders = q ? folders.filter((f) => f.toLowerCase().includes(q)) : []
  const rows = files.filter((f) =>
    q ? join(f.dir, f.name).toLowerCase().includes(q) : selected === null || f.dir === dir,
  )
  if (!cloud && selected === null && sample.name.toLowerCase().includes(q)) rows.push(sample)
  return (
    <>
      <div className="bookTabs">
        <button aria-pressed={!cloud} onClick={() => changeTab(false)}>
          <HardDrive />
          On device
        </button>
        <button aria-pressed={cloud} onClick={() => changeTab(true)}>
          <Cloud />
          {service}
        </button>
      </div>
      {cloud && (
        <div className="syncLine">
          <span>
            {loading ? 'Checking ' + service + '…' : time ? 'Checked ' + time : config.folder}
          </span>
          <button aria-label={'Refresh ' + service} onClick={refresh}>
            <RefreshCw className={loading ? 'spin' : ''} />
          </button>
          <button aria-label={service + ' settings'} onClick={() => settings(true)}>
            <SlidersHorizontal />
          </button>
        </div>
      )}
      {status}
      <label className="bookSearch">
        <Search />
        <input
          value={query}
          onChange={(e) => search(e.target.value)}
          aria-label="Search papers"
          placeholder="Search papers and folders"
          type="search"
        />
      </label>
      <div className="bookScroll">
        {!q && (
          <nav aria-label="Folders">
            <div className={'branch all ' + (selected === null ? 'chosen' : '')}>
              <button onClick={() => visit(null)}>
                <LibraryBig />
                All papers<small>{files.length}</small>
              </button>
            </div>
            {tree('')}
          </nav>
        )}
        <h3>
          {q
            ? 'Search results'
            : selected === null
              ? 'All papers'
              : dir
                ? dir.split('/').join(' / ')
                : 'Folio'}
        </h3>
        {matchingFolders.map((f) => (
          <div key={f} className="libraryitem">
            <button onClick={() => visit(f)}>
              <Folder />
              <span>
                {leaf(f)}
                <small>{parent(f) || 'Folio'}</small>
              </span>
            </button>
          </div>
        ))}
        {!rows.length && !matchingFolders.length && (
          <p className="note">
            {q
              ? 'No matching papers.'
              : loading
                ? 'Loading papers…'
                : 'No papers here yet. Add a PDF from Files.'}
          </p>
        )}
        {rows.map((file) => {
          const active = cloud
            ? paper?.shared?.item.id === file.id
            : !paper?.shared && file.key === paper?.info.key
          return (
            <div key={file.key || file.id} className="libraryitem">
              <button
                onClick={() =>
                  active ? open('') : show(cloud ? { ...file, scope: drive.scope } : file)
                }
              >
                {file.key === 'sample' ? <BookOpen /> : <FileText />}
                <span>
                  {file.name.replace(/\.pdf$/i, '')}
                  <small>
                    {file.key === 'sample' ? 'Sample paper' : file.dir || 'Folio'}
                    {file.pages ? ' · ' + file.pages + ' pages' : ''}
                  </small>
                </span>
                {active && <Check />}
              </button>
              {file.key !== 'sample' && (
                <button aria-label={'Edit paper ' + file.name} onClick={() => form('', file)}>
                  <Ellipsis />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="bookButtons">
        <button disabled={cloud && !index} onClick={() => form()}>
          <FolderPlus />
          New folder
        </button>
        <button
          className="primary"
          disabled={cloud && !index}
          onClick={() => browse({ dir, config: cloud ? config : null })}
        >
          <Plus />
          {cloud ? 'Upload PDF' : 'Add PDF'}
        </button>
      </div>
    </>
  )
}
