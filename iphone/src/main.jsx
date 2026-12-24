import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  FileText,
  PanelLeft,
  PanelLeftClose,
  Library as LibraryIcon,
  Plus,
  Search,
  Highlighter,
  X,
  Check,
  Trash2,
  Settings2,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  FilePlus2,
  LoaderCircle,
  Download,
  Headphones,
  Sun,
  Moon,
  Minus,
  Menu,
  HelpCircle,
} from 'lucide-react'
import { loadPaper, titleOf, sample, save, read } from './library'
import { playlist } from './paper'
import { Player } from './audio'
import { Reader, selectionRange, visible, overlap } from './Reading'
import { Pages, showPage } from './Pages'
import { Narrator, SpeechSettings, Speed } from './Narrator'
import { joinSentences, restoreTrack, trackAt } from './passages'
import { Library } from './Library.jsx'
import { openShared, useProgress, sendPending } from './sync'
import { openDrive, cloudName } from './cloud'
import { scopeOf } from './names.js'
import { fileName } from './titles.js'
import { pending } from './google.js'
import './style.css'
import './books.css'

const defaults = {
  size: 20,
  follow: true,
  figures: false,
  rate: 1,
  voice: 'ai',
  theme: 'light',
  color: 'yellow',
}
const colors = ['yellow', 'green', 'blue', 'pink']
const labels = {
  library: 'My library',
  narrator: 'Narrator settings',
  speed: 'Playback speed',
  settings: 'Reading settings',
  help: 'Using Folio',
  highlights: 'Edit highlight',
}
const screen = window.matchMedia('(min-width: 900px)')
const navigation = (b) => b.kind === 'heading' || b.kind === 'title'
// The name that was typed for a paper on this device. Folio itself gave the name of the file or,
// up to version 1.4, the largest text of the first page. Those give way to the title.
function typedName(old, item, { title, blocks }) {
  const file = item instanceof File && item.name.replace(/\.pdf$/i, '')
  const given = [file, blocks.find((b) => b.kind === 'title')?.text]
  return title && given.includes(old?.name) ? '' : old?.name
}
function App() {
  const [paper, setPaper] = useState(null),
    [list, setList] = useState(() => read('list', []))
  const [settings, configure] = useState(() => read('settings', defaults))
  const [loading, load] = useState('Opening paper…'),
    [notice, announce] = useState('')
  const [modal, open] = useState('')
  const destination = useRef({ dir: '' })
  const timer = useRef(),
    input = useRef(),
    boot = useRef(false)
  const toast = useCallback((text) => {
    announce(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => announce(''), 5200)
  }, [])
  const change = useCallback((patch) => configure((old) => ({ ...old, ...patch })), [])
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    save('settings', settings)
  }, [settings])
  function updateList(next) {
    if (!save('list', next)) throw Error('Could not save your library on this device.')
    setList(next)
  }
  async function show(item, options = {}) {
    if (!options.stay) open('')
    load('Opening PDF…')
    try {
      const report = (n, total) => load('Reading page ' + n + ' of ' + total + '…')
      let next
      if (item.scope) next = await openShared(item, report, toast)
      else next = await loadPaper(item, report)
      if (next.saved) {
        if (item.scope) {
          save('last-drive', item)
        } else {
          if (next.info.key !== sample.key) {
            const old = list.find((f) => f.key === next.info.key)
            const entry = {
              ...next.info,
              dir: options.dir ?? old?.dir ?? '',
              name: typedName(old, item, next) || next.info.name,
            }
            updateList([entry, ...list.filter((f) => f.key !== entry.key)])
          }
          save('last-drive', null)
          save('last', next.info.key)
        }
      } else toast('Could not save this PDF here. Keep the original to reopen it.')
      next.session = crypto.randomUUID()
      setPaper(next)
    } catch (e) {
      toast(e.message)
      open('library')
    } finally {
      load('')
    }
  }
  useEffect(() => {
    if (boot.current) return
    boot.current = true
    const config = read('drive', null)
    const last = read('last-drive', null)
    const answered = pending()?.answer
    show(
      last && config && last.scope === scopeOf(config)
        ? last
        : list.find((p) => p.key === read('last', 'sample')) || sample,
    ).then(() => answered && open('library'))
    const retry = () => {
      const config = read('drive', null)
      sendPending(config).catch(() => toast('Some changes are waiting for ' + cloudName(config) + '.'))
    }
    retry()
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [])
  function browse(options) {
    destination.current = options?.dir !== undefined ? options : {}
    input.current?.click()
  }
  async function imported(file) {
    const opts = destination.current
    if (!opts.config) return show(file, opts)
    load('Adding to ' + cloudName(opts.config) + '…')
    try {
      if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw Error('Choose a PDF.')
      const drive = openDrive(opts.config)
      const title = await titleOf(file)
      const entry = await drive.upload(opts.dir, fileName(title || file.name), file, file.name)
      await show({ ...entry, scope: drive.scope, dir: opts.dir })
    } catch (e) {
      toast(e.message)
      load('')
    }
  }
  return (
    <>
      <input
        type="file"
        ref={input}
        hidden
        accept=".pdf,application/pdf"
        aria-label="Choose PDF"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) imported(file)
        }}
      />
      {paper && (
        <Workspace
          key={paper.info.key + (paper.shared?.name || '') + ':' + paper.session}
          {...{ paper, settings, change, browse, open, modal, toast }}
        />
      )}
      {modal === 'library' && (
        <Dialog {...{ modal, open }}>
          <Library {...{ paper, list, updateList, browse, open, show, toast }} />
        </Dialog>
      )}
      {loading && (
        <div className="loading" role="status">
          <LoaderCircle className="spin" />
          {loading}
        </div>
      )}
      {notice && (
        <button onClick={() => announce('')} role="status" className="notice">
          {notice}
          <X />
        </button>
      )}
      {!paper && !loading && (
        <button className="primary launch" onClick={browse}>
          Open PDF
        </button>
      )}
    </>
  )
}

function Dialog({ modal, open, children }) {
  const focus = useRef()
  useEffect(() => {
    focus.current?.focus()
    const close = (e) => {
      if (e.key === 'Escape') open('')
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [open])
  return (
    <div className="veil" onClick={() => open('')}>
      <section
        className={modal === 'library' ? 'dialog bookDialog' : 'dialog'}
        role="dialog"
        aria-modal="true"
        aria-label={labels[modal]}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{labels[modal]}</h2>
          <button ref={focus} aria-label="Close" onClick={() => open('')}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}

function Workspace({ paper, settings, change, browse, open, modal, toast }) {
  const { blocks, info, state } = paper
  const [mode, setMode] = useState(blocks.some(visible) ? 'read' : 'pdf')
  const [page, setPage] = useState(state.page),
    [sidebar, side] = useState(screen.matches)
  const [tab, selectTab] = useState('contents'),
    [anchor, setAnchor] = useState(state.anchor || 0)
  const [marks, mark] = useState(state.highlights || []),
    [selected, select] = useState(null)
  const [paint, painting] = useState(false),
    [edit, setEdit] = useState(null)
  const [searching, search] = useState(false),
    [query, queryFor] = useState(''),
    [result, found] = useState(0)
  const article = useRef(),
    scroll = useRef(),
    resume = useRef(true),
    searched = useRef(-Infinity)
  const extended = ['sarah', 'heart', 'michael'].includes(settings.voice)
  const tracks = useMemo(() => {
    const source = playlist(blocks, settings.figures)
    return extended ? joinSentences(source) : source
  }, [blocks, settings.figures, extended])
  const [playback, update] = useState(() => ({
    index: restoreTrack(tracks, state.index),
    stored: state.index || 0,
    playing: false,
    position: 0,
  }))
  const [player] = useState(() => new Player(update, toast)),
    [picked, pick] = useState(null)
  const track = tracks[playback.index]
  // While paused, the sentence that was tapped shows where Play starts.
  const active = playback.playing || picked === track ? track : null
  const outline = useMemo(() => blocks.filter(navigation), [blocks])
  const headings = outline.filter((b) => b.kind === 'heading')
  const section = headings.filter((b) => b.id <= anchor).at(-1) ?? headings[0]
  const term = query.trim().toLowerCase()
  const results = useMemo(
    () => (term ? blocks.filter((b) => visible(b) && b.text.toLowerCase().includes(term)) : []),
    [term, blocks],
  )

  useEffect(() => {
    const previous = player.list?.[player.index]
    const idx = previous
      ? tracks.findIndex((t) => t.id > previous.id || (t.id === previous.id && t.end > previous.start))
      : restoreTrack(tracks, state.index)
    const resume = player.playing
    player.configure(
      tracks,
      settings.voice,
      settings.rate,
      idx < 0 ? 0 : idx,
      previous ? undefined : state.index,
    )
    if (resume) player.play()
  }, [tracks, player, state.index, settings.voice, settings.rate])
  useEffect(
    () => () => {
      player.destroy()
      paper.doc.destroy()
    },
    [paper, player],
  )
  useEffect(() => {
    const resize = () => side(screen.matches)
    screen.addEventListener('change', resize)
    const dismiss = (e) => {
      if (/^(?:Page|Arrow|Home|End)/.test(e.key)) stay()
      if (e.key === 'Escape') {
        painting(false)
        search(false)
        if (!screen.matches) side(false)
      }
    }
    window.addEventListener('keydown', dismiss)
    return () => {
      screen.removeEventListener('change', resize)
      window.removeEventListener('keydown', dismiss)
    }
  }, [])
  useEffect(() => {
    const changed = () => select(selectionRange(article.current, blocks))
    document.addEventListener('selectionchange', changed)
    return () => document.removeEventListener('selectionchange', changed)
  }, [blocks])
  const scrollTo = useCallback(
    (id, page = blocks[id]?.page) => {
      const root = scroll.current
      const node = root?.querySelector('[data-block="' + id + '"]')
      if (!node) return showPage(root, paper, page, blocks[id])
      const top = node.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop
      root.scrollTo({
        top: id === blocks.find(visible)?.id ? 0 : Math.max(0, top - 75),
        behavior: 'instant',
      })
    },
    [blocks, paper],
  )
  useProgress(
    paper,
    { highlights: marks, index: playback.stored, page, anchor },
    settings.figures,
    player,
    mark,
    setPage,
    setAnchor,
    scrollTo,
    toast,
  )
  useLayoutEffect(() => {
    if (resume.current && mode === 'read' && state.anchor) {
      scrollTo(state.anchor)
    }
    resume.current = false
  }, [mode, scrollTo, state])
  useEffect(() => {
    if (!settings.follow || !playback.playing || !active) return
    if (performance.now() - searched.current < 8000) return
    const el = scroll.current.querySelector('.spoken')
    if (!el) return
    const pos = el.getBoundingClientRect(),
      outer = scroll.current.getBoundingClientRect()
    // The player covers the end of Reader. A large page can also be too far to one side.
    const end = outer.bottom - (mode === 'read' ? 145 : 22)
    const down = pos.top < outer.top + 22 || pos.bottom > end
    const aside = mode === 'pdf' && (pos.left < outer.left || pos.right > outer.right)
    if (down || aside) {
      scroll.current.scrollBy({
        top: down ? pos.top - outer.top - Math.min(110, outer.height * 0.2) : 0,
        left: aside ? pos.left - outer.left - 16 : 0,
        behavior: 'smooth',
      })
    }
  }, [active, playback.playing, mode, settings.follow])
  // Someone who looks for another sentence is not taken back to the spoken one right away.
  function stay() {
    if (player.playing) searched.current = performance.now()
  }
  const listen = useCallback(
    (id, offset, play) => {
      const i = trackAt(tracks, id, offset)
      if (i < 0) return toast('The narrator skips this part.')
      searched.current = -Infinity
      pick(tracks[i])
      player.seek(i, play)
    },
    [tracks, player, toast],
  )
  function jump(b, audio = true, offset = 0) {
    if (!screen.matches) side(false)
    setPage(b.page)
    setAnchor(b.id)
    if (mode === 'read' && !visible(b)) setMode('pdf')
    const i = tracks.findIndex((t) => t.id > b.id || (t.id === b.id && t.end > offset))
    if (audio && i !== -1) player.seek(i)
    else if (audio) player.pause()
    requestAnimationFrame(() => scrollTo(b.id))
  }
  function switchMode(next) {
    if (next === mode) return
    if (next === 'read' && !blocks.some(visible))
      return toast('No selectable text was found. Use the original PDF.')
    setMode(next)
    select(null)
    const target = blocks[anchor] || blocks.find((b) => b.page === page)
    requestAnimationFrame(() => target && scrollTo(target.id))
  }
  const moved = useCallback((page, id) => {
    setPage(page)
    if (id !== undefined) setAnchor(id)
  }, [])
  const onScroll = () => {
    const root = scroll.current
    const y = root.getBoundingClientRect().top + 105
    const nodes = [...root.querySelectorAll('[data-block]')]
    let lo = 0,
      hi = nodes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (nodes[mid].getBoundingClientRect().top <= y) lo = mid + 1
      else hi = mid
    }
    const id = Number(nodes[Math.max(0, lo - 1)]?.dataset.block)
    if (blocks[id]) moved(blocks[id].page, id)
  }
  function changePage(n) {
    player.pause()
    setPage(n)
    const b = blocks.find((b) => b.page === n && visible(b)) || blocks.find((b) => b.page === n)
    if (b) jump(b)
    requestAnimationFrame(() => showPage(scroll.current, paper, n))
  }
  const annotate = useCallback(
    (ranges, editing = false, color = settings.color) => {
      if (editing) {
        setEdit(ranges[0])
        open('highlights')
        return
      }
      if (!ranges?.length) return
      mark((old) => {
        const kept = old.flatMap((m) => {
          const r = ranges.find((r) => r.id === m.id && overlap(r, m))
          if (!r) return [m]
          return [
            ...(m.start < r.start ? [{ ...m, end: r.start }] : []),
            ...(m.end > r.end ? [{ ...m, start: r.end }] : []),
          ]
        })
        return [...kept, ...ranges.map((m) => ({ ...m, color }))].sort(
          (a, b) => a.id - b.id || a.start - b.start,
        )
      })
      window.getSelection()?.removeAllRanges()
      select(null)
    },
    [settings.color, open],
  )
  function exportNotes() {
    const file = new Blob(
      [
        info.name +
          '\n\n' +
          marks
            .map((m) => 'Page ' + blocks[m.id].page + '\n' + blocks[m.id].text.slice(m.start, m.end))
            .join('\n\n'),
      ],
      { type: 'text/plain' },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = 'Folio highlights.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  function find(text, i) {
    const matches = text.trim()
      ? blocks.filter((b) => visible(b) && b.text.toLowerCase().includes(text.trim().toLowerCase()))
      : []
    const which = matches.length ? (i + matches.length) % matches.length : 0
    found(which)
    queryFor(text)
    if (matches.length) jump(matches[which], false)
    stay()
  }
  function panel(name) {
    if (!screen.matches) side(false)
    open(name)
  }
  const textChoice = selected?.length > 0
  function palette(current, choose) {
    return (
      <div className="palette">
        {colors.map((c) => (
          <button
            aria-label={c + ' highlight'}
            key={c}
            className={c}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => choose(c)}
          >
            {c === current && <Check />}
          </button>
        ))}
      </div>
    )
  }
  const modeSwitch = (
    <div className="toggle">
      <button aria-pressed={mode === 'read'} onClick={() => switchMode('read')}>
        <BookOpen /> Reader
      </button>
      <button aria-pressed={mode === 'pdf'} onClick={() => switchMode('pdf')}>
        <FileText /> PDF
      </button>
    </div>
  )
  const highlightButton = (
    <button
      className={'marker ' + (paint ? 'active' : '')}
      title="Highlight text"
      aria-label="Highlighter"
      aria-pressed={paint}
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => {
        if (textChoice) annotate(selected)
        else painting(!paint)
        search(false)
      }}
    >
      <Highlighter />
      <i className={settings.color} />
    </button>
  )
  return (
    <div className={'layout ' + (sidebar ? 'expanded' : '')}>
      {sidebar && <div className="shade" onClick={() => side(false)} />}
      <aside>
        <div className="brand">
          <span>
            <img src="/icon.svg" alt="" />
            Folio
          </span>
          <button onClick={() => side(false)} aria-label="Close sidebar">
            <PanelLeftClose />
          </button>
        </div>
        <button className="primary wide" onClick={browse}>
          <Plus /> Open PDF
        </button>
        <button className="sidelink" onClick={() => panel('library')}>
          <LibraryIcon />
          My library
        </button>
        <div className="tabs">
          <button aria-pressed={tab === 'contents'} onClick={() => selectTab('contents')}>
            Contents
          </button>
          <button aria-pressed={tab === 'highlights'} onClick={() => selectTab('highlights')}>
            Highlights{marks.length > 0 && <small>{marks.length}</small>}
          </button>
        </div>
        <div className="items">
          {tab === 'contents' ? (
            <>
              {headings.length
                ? headings.map((b) => (
                    <button
                      key={b.id}
                      className={'chapter ' + (section === b ? 'chosen' : '')}
                      onClick={() => jump(b)}
                    >
                      <span>{b.text}</span>
                      <small>{b.page}</small>
                    </button>
                  ))
                : paper.pages.map((_, i) => (
                    <button
                      key={i}
                      className={'chapter ' + (page === i + 1 ? 'chosen' : '')}
                      onClick={() => {
                        const b = blocks.find((b) => b.page === i + 1 && visible(b))
                        if (b) jump(b)
                        else {
                          setMode('pdf')
                          changePage(i + 1)
                          if (!screen.matches) side(false)
                        }
                      }}
                    >
                      Page {i + 1}
                    </button>
                  ))}
            </>
          ) : (
            <>
              {!marks.length && (
                <p className="note">
                  Select text in Reader or use the highlighter to tap a line in the PDF.
                </p>
              )}
              {marks.map((m) => (
                <div key={m.id + '-' + m.start} className="quote">
                  <button onClick={() => jump(blocks[m.id], true, m.start)}>
                    <small>Page {blocks[m.id].page}</small>
                    <span className={m.color}>{blocks[m.id].text.slice(m.start, m.end)}</span>
                  </button>
                  <button aria-label="Edit highlight" onClick={() => annotate([m], true)}>
                    <Highlighter />
                  </button>
                </div>
              ))}
              {marks.length > 0 && (
                <button className="textAction" onClick={exportNotes}>
                  <Download />
                  Export highlights
                </button>
              )}
            </>
          )}
        </div>
        <footer>
          <button
            className="sidelink mobileOnly"
            onClick={() => {
              side(false)
              switchMode('read')
              search(true)
            }}
          >
            <Search />
            Find in paper
          </button>
          <button className="sidelink" onClick={() => panel('settings')}>
            <Settings2 />
            Reading settings
          </button>
          <button className="sidelink help" onClick={() => panel('help')}>
            <HelpCircle />
            Using Folio
          </button>
        </footer>
      </aside>
      <main
        className={mode === 'pdf' ? 'paged' : undefined}
        onWheel={stay}
        onTouchMove={stay}
        onPointerDown={(e) => {
          if (e.target.closest('.scroll, .pdfTools, .sideBar')) stay()
          else searched.current = -Infinity
        }}
      >
        <div className="toolbar">
          <div className="group">
            <button className="mobileOnly" aria-label="Menu" onClick={() => side(true)}>
              <Menu />
            </button>
            {!sidebar && (
              <button className="desktopOnly" aria-label="Show sidebar" onClick={() => side(true)}>
                <PanelLeft />
              </button>
            )}
            {modeSwitch}
          </div>
          <div className="group tools">
            <button
              className="desktopOnly"
              title="Find in paper"
              aria-label="Find in paper"
              onClick={() => {
                switchMode('read')
                search(!searching)
                painting(false)
              }}
            >
              <Search />
            </button>
            <i className="desktopOnly divider" />
            {highlightButton}
            <button
              aria-label="Reading settings"
              title="Reading settings"
              className="typeBtn"
              onClick={() => open('settings')}
            >
              Aa
            </button>
            <button
              className="mobileOnly newFile"
              aria-label="Open PDF"
              title="Open PDF"
              onClick={browse}
            >
              <FilePlus2 />
            </button>
          </div>
        </div>
        {(paint || textChoice) && (
          <div className="toolrow">
            <span>{textChoice ? 'Highlight' : mode === 'read' ? 'Tap a sentence' : 'Tap a line'}</span>
            {palette(settings.color, (c) => {
              change({ color: c })
              if (textChoice) annotate(selected, false, c)
            })}
            <button
              aria-label="Done highlighting"
              onClick={() => {
                painting(false)
                window.getSelection()?.removeAllRanges()
              }}
            >
              <X />
            </button>
          </div>
        )}
        {searching && mode === 'read' && (
          <div className="toolrow search">
            <input
              autoFocus
              type="search"
              placeholder="Find in paper"
              value={query}
              onChange={(e) => find(e.target.value, 0)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') find(query, result + 1)
              }}
            />
            <span>
              {results.length ? result + 1 : 0} / {results.length}
            </span>
            <button aria-label="Previous result" onClick={() => find(query, result - 1)}>
              <ChevronUp />
            </button>
            <button aria-label="Next result" onClick={() => find(query, result + 1)}>
              <ChevronDown />
            </button>
            <button
              aria-label="Close search"
              onClick={() => {
                search(false)
                queryFor('')
              }}
            >
              <X />
            </button>
          </div>
        )}
        {mode === 'read' ? (
          <div className="scroll" ref={scroll} onScroll={onScroll}>
            <Reader
              {...{ paper, article, active, annotate, listen }}
              playing={playback.playing}
              query={searching ? term : ''}
              size={settings.size}
              highlights={marks}
              painting={paint}
            />
          </div>
        ) : (
          <Pages
            {...{ paper, active, annotate, listen, moved }}
            root={scroll}
            playing={playback.playing}
            number={page}
            change={changePage}
            highlights={marks}
            painting={paint}
          />
        )}
        <Narrator {...{ player, tracks, playback, settings, open }} />
      </main>
      {modal === 'settings' && (
        <Dialog {...{ modal, open }}>
          <div className="row">
            Text size
            <div className="stepper">
              <button
                aria-label="Smaller text"
                disabled={settings.size <= 16}
                onClick={() => change({ size: settings.size - 1 })}
              >
                <Minus />
              </button>
              {settings.size}
              <button
                aria-label="Larger text"
                disabled={settings.size >= 30}
                onClick={() => change({ size: settings.size + 1 })}
              >
                <Plus />
              </button>
            </div>
          </div>
          <div className="row">
            Appearance
            <div className="toggle">
              <button
                aria-pressed={settings.theme === 'light'}
                onClick={() => change({ theme: 'light' })}
              >
                <Sun />
                Light
              </button>
              <button aria-pressed={settings.theme === 'dark'} onClick={() => change({ theme: 'dark' })}>
                <Moon />
                Dark
              </button>
            </div>
          </div>
          <div className="row">Highlighter{palette(settings.color, (c) => change({ color: c }))}</div>
          <button className="row" onClick={() => open('narrator')}>
            <span>
              <Headphones />
              Narrator settings
            </span>
            <ChevronRight />
          </button>
          <button className="row" onClick={() => open('help')}>
            <span>
              <HelpCircle />
              Using Folio
            </span>
            <ChevronRight />
          </button>
        </Dialog>
      )}
      {modal === 'narrator' && (
        <Dialog {...{ modal, open }}>
          <SpeechSettings {...{ player, settings, change, tracks, playback, open }} />
        </Dialog>
      )}
      {modal === 'speed' && (
        <Dialog {...{ modal, open }}>
          <Speed
            rate={settings.rate}
            choose={(rate) => {
              change({ rate })
              open('')
            }}
          />
        </Dialog>
      )}
      {modal === 'highlights' && edit && (
        <Dialog {...{ modal, open }}>
          <p className="excerpt">{blocks[edit.id].text.slice(edit.start, edit.end)}</p>
          <div className="row">
            {palette(edit.color, (c) => {
              annotate([edit], false, c)
              open('')
            })}
            <button
              className="danger"
              onClick={() => {
                mark(marks.filter((m) => m !== edit))
                open('')
              }}
            >
              <Trash2 />
              Remove
            </button>
          </div>
          {trackAt(tracks, edit.id, edit.start) >= 0 && (
            <button
              className="row"
              onClick={() => {
                open('')
                listen(edit.id, edit.start, true)
              }}
            >
              <span>
                <Headphones />
                Listen from here
              </span>
            </button>
          )}
        </Dialog>
      )}
      {modal === 'help' && (
        <Dialog {...{ modal, open }}>
          <h3>Open a paper</h3>
          <p>
            Choose Open PDF to import from Files. A new paper is named after its title. Reader adapts
            text to your screen. PDF keeps the original figures and tables.
          </p>
          <p>
            In PDF, swipe up to go on to the next page. Zoom with two fingers or the plus button. Then
            swipe to the side or drag the bar below the page.
          </p>
          <h3>Mark a passage</h3>
          <p>
            Select text and pick a color, or turn on the highlighter and tap a sentence in Reader or a
            line in PDF. Tap a mark to edit it or to listen from there. Export quotes from Highlights.
          </p>
          <h3>Listen</h3>
          <p>
            Tap Play to start. Tap a sentence in Reader or PDF to move the narrator there. When paused,
            the sentence is underlined and Play starts from it. Use Contents to start at a section.
            Scanned pages need selectable text for narration.
          </p>
          <h3>Listen with the screen locked</h3>
          <p>
            In Narrator settings, choose LJ, Sarah, Heart or Michael. Under Background play, tap
            Prepare from here. Keep Folio visible until ready, then tap Play with screen off and
            lock your phone. Play ready part stops preparation early. Changing papers, voice or
            speed clears the prepared track.
          </p>
          <h3>Folio 1.5 · Library and voices</h3>
          <p>
            Open My library to create folders or connect Google Drive or OneDrive. Tap the three dots
            beside a paper to move, rename or share it. Local edits stay on this device. For
            cross-device reading, open a paper in the connected library.
          </p>
          <p>
            In Narrator settings, choose Download US voices. Sarah is the neutral US voice. Use LJ or a
            device voice if playback pauses while preparing longer sentences.
          </p>
          <h3>On your iPhone</h3>
          <p>
            In Safari, use Share, then Add to Home Screen. Open Folio from that icon before importing
            papers so your library stays together.
          </p>
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
