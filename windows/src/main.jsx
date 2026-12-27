import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  FileText,
  PanelLeft,
  PanelLeftClose,
  Library,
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
import { loadPaper, sample, save, read, remove } from './library'
import { playlist } from './paper'
import { Player, natural } from './audio'
import { joinSentences, restoreTrack, trackAt } from './passages'
import { Reader, selectionRange, visible, overlap } from './Reading'
import { Pages, showPage, useFullScreen } from './Pages'
import { EmptyReader, PaperTabs, usePapers, usePaperView } from './Tabs'
import { Narrator, SpeechSettings, Speed } from './Narrator'
import { desktop, ubuntu, explorerPaper, useDesktopFiles } from './desktop'
import { initializeLibrary, lastKey, openDesktop, useReadingSync } from './shelf'
import { LibraryDialog } from './LibraryDialog'
import './style.css'
import './shelf.css'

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
  delete: 'Remove paper?',
  highlights: 'Edit highlight',
}
const screen = window.matchMedia('(min-width: 900px)')
const navigation = (b) => b.kind === 'heading' || b.kind === 'title'
function App() {
  const [list, setList] = useState(() => read('list', []))
  const [settings, configure] = useState(() => read('settings', defaults))
  const [loading, load] = useState('Opening paper…'),
    [notice, announce] = useState('')
  const [modal, open] = useState(''),
    [pending, confirm] = useState(null)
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
  const tabs = usePapers(readPaper, { open, load, toast })
  const { paper, show, editPapers } = tabs
  useDesktopFiles(tabs, browse, open, modal)
  useEffect(() => window.folio?.onNotice(toast), [toast])
  useEffect(() => {
    if (desktop) document.title = paper ? paper.info.name + ' — Folio' : 'Folio'
    if ((!paper && !boot.current) || (paper && !paper.saved)) return
    if (desktop) initializeLibrary().then(({ scope }) => save(lastKey(scope), paper?.info.path || ''))
    else save('last', paper?.info.key || sample.key)
  }, [paper])
  async function readPaper(item, report) {
    if (desktop) return openDesktop(item, report, toast)
    const next = await loadPaper(item, report)
    if (!next.saved) toast('Could not save this PDF here. Keep the original to reopen it.')
    else if (next.info.key !== sample.key) {
      const items = [next.info, ...read('list', []).filter((p) => p.key !== next.info.key)]
      save('list', items)
      setList(items)
    }
    return next
  }
  useEffect(() => {
    if (boot.current) return
    boot.current = true
    if (!desktop) show(list.find((p) => p.key === read('last', 'sample')) || sample)
    else
      initializeLibrary()
        .then(async (info) => {
          if (info.warning) toast(info.warning)
          const fromExplorer = await window.folio.startup()
          const path = read(lastKey(info.scope), '')
          const items = fromExplorer.length ? fromExplorer.map(explorerPaper) : path ? { path } : sample
          show(items).then(() => {
            if (sessionStorage.getItem('show-library')) {
              sessionStorage.removeItem('show-library')
              open('library')
            }
          })
        })
        .catch((e) => {
          load('')
          toast(e.message)
          open('library')
        })
  }, [])
  function browse(folder) {
    if (!input.current) return
    input.current.dataset.destination =
      typeof folder === 'string' ? folder : document.body.dataset.destination || ''
    input.current.click()
  }
  async function forget() {
    try {
      await remove(pending.key)
      editPapers((p) => (p.info.key === pending.key ? null : p))
      const next = list.filter((p) => p.key !== pending.key)
      save('list', next)
      setList(next)
      open('library')
    } catch {
      toast('Could not remove this paper from the device.')
    }
  }
  return (
    <>
      <input
        type="file"
        multiple
        ref={input}
        hidden
        accept=".pdf,application/pdf"
        aria-label="Choose PDF"
        onChange={async (e) => {
          const picker = e.currentTarget
          const files = Array.from(picker.files)
          for (const file of files) file.destination = picker.dataset.destination
          await show(files)
          // WebKit can revoke access to the selected files when the picker is cleared.
          picker.value = ''
        }}
      />
      {paper && (
        <Workspace
          key={paper.id}
          {...{ paper, tabs, settings, change, browse, open, modal, toast }}
        />
      )}
      {desktop && modal === 'library' && (
        <Dialog {...{ modal, open }}>
          <LibraryDialog {...{ show, open, toast, paper, editPapers }} />
        </Dialog>
      )}
      {!desktop && modal === 'library' && (
        <Dialog {...{ modal, open }}>
          <button
            className="primary wide"
            title={desktop ? 'Open PDF (Ctrl+O)' : undefined}
            onClick={browse}
          >
            <Plus /> Open PDF
          </button>
          {[...list, sample].map((p) => (
            <div key={p.key} className="libraryitem">
              <button onClick={() => (paper?.info.key === p.key ? open('') : show(p))}>
                <FileText />
                <span>
                  {p.name}
                  <small>
                    {p.key === 'sample' ? 'Sample paper · ' : ''}
                    {p.pages} {p.pages === 1 ? 'page' : 'pages'}
                  </small>
                </span>
              </button>
              {p.key === paper?.info.key ? (
                <Check />
              ) : (
                p.key !== 'sample' && (
                  <button
                    aria-label={'Remove ' + p.name}
                    onClick={() => {
                      confirm(p)
                      open('delete')
                    }}
                  >
                    <Trash2 />
                  </button>
                )
              )}
            </div>
          ))}
          <p className="note">
            Your PDFs, highlights and progress are stored in this browser on this device. Clearing
            website data removes them. Keep a copy of your PDFs.
          </p>
        </Dialog>
      )}
      {modal === 'delete' && (
        <Dialog {...{ modal, open }}>
          <p>Remove “{pending.name}” and its highlights from this device?</p>
          <div className="actions">
            <button onClick={() => open('library')}>Cancel</button>
            <button className="danger" onClick={forget}>
              Remove
            </button>
          </div>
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
      {!paper && !loading && !modal && <EmptyReader {...{ browse, open }} />}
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
        className={desktop && modal === 'library' ? 'dialog shelfDialog' : 'dialog'}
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

function Workspace({ paper, tabs, settings, change, browse, open, modal, toast }) {
  const { blocks, info, view } = paper
  const [state] = useState(view.state || paper.state)
  const [mode, setMode] = useState(view.mode || (blocks.some(visible) ? 'read' : 'pdf'))
  const [full, toggleFull] = useFullScreen()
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
  const naturalSpeech = natural(settings.voice)
  const tracks = useMemo(() => {
    const list = playlist(blocks, settings.figures)
    return naturalSpeech ? joinSentences(list) : list
  }, [blocks, settings.figures, naturalSpeech])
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
  useEffect(() => () => player.destroy(), [player])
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
  const position = { highlights: marks, index: playback.stored, page, anchor }
  usePaperView(paper, scroll, mode, position, settings.size)
  useReadingSync(
    paper,
    position,
    settings.figures,
    mark,
    player,
    scrollTo,
    setPage,
    setAnchor,
    toast,
  )
  useLayoutEffect(() => {
    if (resume.current && mode === 'read') {
      const reader = view.reader
      if (reader?.width === article.current.clientWidth && reader.size === settings.size)
        scroll.current.scrollTop = reader.top
      else if (state.anchor) scrollTo(state.anchor)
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
    if (full) toggleFull()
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
  useEffect(() => {
    if (!desktop || modal) return
    function keydown(e) {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      const key = e.key.toLowerCase()
      if (key === 'f') {
        switchMode('read')
        painting(false)
        search(true)
        document.querySelector('.search input')?.select()
      } else if (key === 'h') {
        if (textChoice) annotate(selected)
        else painting(!paint)
        search(false)
      } else if (key === ' ') {
        if (player.playing) player.pause()
        else player.play()
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  const highlightButton = (
    <button
      className={'marker ' + (paint ? 'active' : '')}
      title={desktop ? 'Highlight text (Ctrl+H)' : 'Highlight text'}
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
    <div className={'layout ' + (full ? 'fullScreen' : sidebar ? 'expanded' : '')}>
      {!full && sidebar && <div className="shade" onClick={() => side(false)} />}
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
        <button
          className="primary wide"
          title={desktop ? 'Open PDF (Ctrl+O)' : undefined}
          onClick={browse}
        >
          <Plus /> Open PDF
        </button>
        <button className="sidelink" onClick={() => panel('library')}>
          <Library />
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
        <PaperTabs {...{ tabs, browse }} />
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
              title={desktop ? 'Find in paper (Ctrl+F)' : 'Find in paper'}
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
            {...{ paper, active, annotate, listen, moved, full, toggleFull }}
            root={scroll}
            playing={playback.playing}
            number={page}
            change={changePage}
            highlights={marks}
            painting={paint && !full}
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
          <SpeechSettings {...{ player, settings, change, tracks }} index={playback.index} />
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
            {desktop
              ? 'Drag PDFs into Folio or choose Open PDF.'
              : 'Choose Open PDF to import from Files.'}{' '}
            A new paper is named after its title. Reader adapts text to your screen. PDF keeps the
            original figures and tables.
          </p>
          <p>
            In PDF, scroll down to go on to the next page. After zooming in, use the bar below the page
            or hold Shift and turn the mouse wheel to move to the side.
          </p>
          <p>
            Choose one or more PDFs to open them in tabs. Select a title to switch papers, or use
            the × to close a tab. The paper stays in your library. In PDF, select the diagonal
            arrows beside Zoom in for full screen. Use the arrows at the top right to exit.
          </p>
          <h3>Mark a passage</h3>
          <p>
            Select text and pick a color, or turn on the highlighter and choose a sentence in Reader or a
            line in PDF. Select a mark to edit it or to listen from there. Export quotes from Highlights.
          </p>
          <h3>Listen</h3>
          <p>
            Press Play to start. Click a sentence in Reader or PDF to move the narrator there. When
            paused, the sentence is underlined and Play starts from it. Use Contents to start at a
            section. Keep Folio open while listening. Scanned pages need selectable text for narration.
          </p>
          {desktop ? (
            <>
              <h3>Google Drive and folders</h3>
              {ubuntu ? (
                <p>
                  In My library, choose Connect Google Drive. The one-time setup is explained there. Use
                  the folder of your other devices to continue reading. Papers that you have opened stay
                  available without a connection. New papers and reading data are sent when you are online
                  again. Open a subfolder and use Add PDF to file a paper there.
                </p>
              ) : (
                <p>
                  Install Google Drive for desktop. In My library, choose Connect Google Drive and select
                  a folder in My Drive. New papers and reading data are saved in Folio. Choose the same
                  folder on another PC to continue reading. OneDrive works the same way. Switch to Google
                  Drive copies a OneDrive library. Open a subfolder and use Add PDF to file a paper there.
                </p>
              )}
              <h3>Keyboard shortcuts</h3>
              <dl className="keymap">
                <dt>Open PDF</dt>
                <dd>Ctrl + O</dd>
                <dt>Next or previous tab</dt>
                <dd>Ctrl + Tab / Ctrl + Shift + Tab</dd>
                <dt>Close tab</dt>
                <dd>Ctrl + W</dd>
                <dt>My library</dt>
                <dd>Ctrl + L</dd>
                <dt>Find in paper</dt>
                <dd>Ctrl + F</dd>
                <dt>Highlight selection or toggle tool</dt>
                <dd>Ctrl + H</dd>
                <dt>Play or pause</dt>
                <dd>Ctrl + Space</dd>
              </dl>
            </>
          ) : (
            <>
              <h3>On your iPhone</h3>
              <p>
                In Safari, use Share, then Add to Home Screen. Open Folio from that icon before importing
                papers so your library stays together.
              </p>
            </>
          )}
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
if (!desktop && import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
