import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Minus, Plus, ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react'
import { overlap, useTap, visible } from './Reading'

// The PDF view: all pages below each other. Only those near the view are drawn.

// The layout also works on iPhones and embedded browsers without the Fullscreen API.
export function useFullScreen(system) {
  const [full, setFull] = useState(false)
  const root = document.documentElement
  function toggle() {
    setFull(!full)
    if (full || system) return
    const request = root.requestFullscreen || root.webkitRequestFullscreen
    try {
      request?.call(root)?.catch(() => {})
    } catch {}
  }
  useEffect(() => {
    if (!full) return
    if (system) {
      system(true)
      return () => system(false)
    }
    const current = () => document.fullscreenElement || document.webkitFullscreenElement
    const changed = () => {
      if (!current()) setFull(false)
    }
    const escape = (e) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) setFull(false)
    }
    document.addEventListener('fullscreenchange', changed)
    document.addEventListener('webkitfullscreenchange', changed)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      document.removeEventListener('webkitfullscreenchange', changed)
      window.removeEventListener('keydown', escape)
      if (current() === root) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen
        exit?.call(document)?.catch(() => {})
      }
    }
  }, [full, system])
  return [full, toggle]
}

const sheetsOf = (root) => root.querySelectorAll('.sheet')
// The index of the page at this height, or of the next one when it is between two.
function pageAt(sheets, y) {
  let lo = 0,
    hi = sheets.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sheets[mid].offsetTop + sheets[mid].offsetHeight <= y) lo = mid + 1
    else hi = mid
  }
  return lo
}
// Where the text of a page begins. A page that is wider than the view is shown from there.
function textStart({ pages, blocks }, n) {
  const lines = blocks.filter((b) => b.page === n && visible(b)).flatMap((b) => b.lines)
  return lines.length ? Math.min(...lines.map((l) => l.x)) / pages[n - 1].width - 0.02 : 0
}

// Where Folio itself has scrolled to. Then the place that is saved is the one it looked for.
const placed = new WeakMap()
// Scrolls to a page, or to a paragraph on it.
export function showPage(root, paper, n, b) {
  const sheet = root && sheetsOf(root)[n - 1]
  if (!sheet) return
  const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = sheet
  let top = offsetTop - 8,
    left = offsetLeft + textStart(paper, n) * offsetWidth
  if (b?.page === n && b !== paper.blocks.find((o) => o.page === n && visible(o))) {
    const { width, height } = paper.pages[n - 1]
    const [{ x, y, w, h }] = b.lines
    const start = offsetLeft + (x * offsetWidth) / width
    const end = start + (w * offsetWidth) / width
    const seen = start >= root.scrollLeft && end <= root.scrollLeft + root.clientWidth
    top = offsetTop + ((y - h) * offsetHeight) / height - 75
    left = seen ? root.scrollLeft : start - 16
  }
  root.scrollTo({ top, left, behavior: 'instant' })
  placed.set(root, { y: root.scrollTop, place: [n, b?.id] })
  root.dispatchEvent(new Event('scroll'))
}

export const Pages = memo(function Pages({
  paper,
  root,
  number,
  change,
  moved,
  active,
  full,
  toggleFull,
  ...rest
}) {
  const { pages, blocks, view } = paper
  const [zoom, setZoom] = useState(view.mode === 'pdf' ? view.zoom : 1)
  const [quiet, hideTools] = useState(false)
  const [near, draw] = useState({ first: number, last: number, wide: 0 })
  // The buttons go to the next quarter.
  const smaller = Math.ceil(zoom * 4 - 1) / 4,
    larger = Math.floor(zoom * 4 + 1) / 4
  const corner = useRef({}),
    later = useRef()

  // What is at this point of the view: a page, and which part of its width and height.
  function placeAt(x, y) {
    const { scrollTop, scrollLeft } = root.current
    const sheets = sheetsOf(root.current),
      i = pageAt(sheets, scrollTop + y)
    const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = sheets[i]
    const left = (scrollLeft + x - offsetLeft) / offsetWidth
    return { i, x, y, left, top: (scrollTop + y - offsetTop) / offsetHeight }
  }
  // Finds the pages to draw, and the place in the upper left corner.
  function look() {
    const { scrollTop, clientHeight, clientWidth } = root.current
    const sheets = sheetsOf(root.current),
      wide = sheets[0].offsetWidth
    const first = pageAt(sheets, scrollTop - clientHeight) + 1,
      last = pageAt(sheets, scrollTop + clientHeight * 2) + 1
    draw((old) => (old.first === first && old.last === last ? old : { ...old, first, last }))
    // In another size, they are drawn again once this size stays.
    const before = corner.current.wide
    if (before !== wide) {
      clearTimeout(later.current)
      const resize = () => draw((old) => ({ ...old, wide }))
      if (before) later.current = setTimeout(resize, 150)
      else resize()
    }
    corner.current = { ...placeAt(0, 0), wide }
    if (wide <= clientWidth) corner.current.left = textStart(paper, corner.current.i + 1)
    view.corner = corner.current
  }
  // After zooming, or in a window of another size, the same place is in the corner.
  function keep() {
    const { i, x, y, left, top } = corner.current
    const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = sheetsOf(root.current)[i]
    root.current.scrollTo({
      top: offsetTop + top * offsetHeight - y,
      left: offsetLeft + left * offsetWidth - x,
      behavior: 'instant',
    })
    look()
  }
  function scrolled() {
    const el = root.current,
      sheets = sheetsOf(el)
    const { scrollTop: top, clientHeight } = el
    const own = placed.get(el)
    if (Math.abs(top - own?.y) < 2) {
      look()
      return moved(...own.place)
    }
    // When the pages get smaller, the browser may have to move them first.
    if (corner.current.wide !== sheets[0].offsetWidth) return keep()
    placed.delete(el)
    look()
    // The page that shows the largest part of itself, and the first paragraph in view.
    const part = ({ offsetTop: y, offsetHeight: h }) =>
      (Math.min(top + clientHeight, y + h) - Math.max(top, y)) / h
    let i = pageAt(sheets, top)
    for (let next = i + 1; sheets[next]?.offsetTop < top + clientHeight; next++)
      if (part(sheets[next]) > part(sheets[i])) i = next
    const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = sheets[i]
    const { width, height } = pages[i]
    const y = offsetTop < top ? ((top + 90 - offsetTop) * height) / offsetHeight : -Infinity
    const below = (x) => (b) => b.lines.some((l) => l.y > y && l.x + l.w / 2 > x)
    const here = blocks.filter((b) => b.page === i + 1 && visible(b))
    const b =
      here.find(below(((el.scrollLeft - offsetLeft) * width) / offsetWidth)) ||
      here.find(below(-Infinity)) ||
      here.at(-1)
    moved(i + 1, b?.id)
  }
  useLayoutEffect(() => {
    view.zoom = zoom
  }, [view, zoom])
  useLayoutEffect(() => {
    if (view.mode === 'pdf' && view.corner) {
      corner.current = { ...view.corner, wide: 0 }
      keep()
    } else showPage(root.current, paper, number)
    return () => clearTimeout(later.current)
  }, [root, view])
  // Keep the exit button available even after the page controls fade away.
  useEffect(() => {
    if (!full) return
    const main = root.current.parentElement
    let timer
    function reveal() {
      hideTools(false)
      clearTimeout(timer)
      timer = setTimeout(() => hideTools(true), 2600)
    }
    reveal()
    main.addEventListener('pointerdown', reveal)
    main.addEventListener('pointermove', reveal)
    main.addEventListener('keydown', reveal)
    return () => {
      clearTimeout(timer)
      main.removeEventListener('pointerdown', reveal)
      main.removeEventListener('pointermove', reveal)
      main.removeEventListener('keydown', reveal)
    }
  }, [full, root])
  useLayoutEffect(() => {
    const sized = new ResizeObserver(keep)
    sized.observe(root.current)
    sized.observe(root.current.firstChild)
    return () => sized.disconnect()
  }, [root, view])
  // Two fingers zoom the pages. The browser would enlarge the whole app instead. If that has
  // happened elsewhere, it has to be possible to undo it here.
  useEffect(() => {
    const el = root.current,
      view = window.visualViewport,
      end = new AbortController(),
      options = { passive: false, signal: end.signal }
    const allow = () => (el.style.touchAction = view.scale > 1.01 ? '' : 'pan-x pan-y')
    const read = ([a, b]) => {
      const { left, top } = el.getBoundingClientRect()
      const size = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      return [(a.clientX + b.clientX) / 2 - left, (a.clientY + b.clientY) / 2 - top, size]
    }
    let start
    const move = (e) => {
      if (e.touches.length !== 2) return
      e.preventDefault()
      const [x, y, size] = read(e.touches)
      const next = size / start.size
      flushSync(() => setZoom(next < 1.05 ? 1 : Math.min(3, next)))
      corner.current = { ...start.place, wide: corner.current.wide, x, y }
      keep()
    }
    const begin = (e) => {
      el.removeEventListener('touchmove', move)
      if (e.touches.length !== 2 || view.scale > 1.01) return
      e.preventDefault()
      const [x, y, size] = read(e.touches)
      const zoom = el.firstChild.style.getPropertyValue('--zoom')
      start = { place: placeAt(x, y), size: size / zoom }
      el.addEventListener('touchmove', move, options)
    }
    allow()
    view.addEventListener('resize', allow, options)
    el.addEventListener('touchstart', begin, options)
    return () => end.abort()
  }, [root, paper])
  return (
    <>
      {full && (
        <button
          className="exitFull"
          aria-label="Exit full screen"
          title="Exit full screen"
          onClick={toggleFull}
        >
          <Minimize2 />
        </button>
      )}
      <div className={'pdfTools' + (full && quiet ? ' quiet' : '')}>
        <button
          aria-label="Previous page"
          disabled={number === 1}
          onClick={() => change(number - 1)}
        >
          <ChevronLeft />
        </button>
        <select aria-label="Page" value={number} onChange={(e) => change(Number(e.target.value))}>
          {pages.map((_, i) => (
            <option key={i} value={i + 1}>
              {i + 1} / {pages.length}
            </option>
          ))}
        </select>
        <button
          aria-label="Next page"
          disabled={number === pages.length}
          onClick={() => change(number + 1)}
        >
          <ChevronRight />
        </button>
        <i />
        <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(smaller)}>
          <Minus />
        </button>
        <button className="zoom" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(larger)}>
          <Plus />
        </button>
        {!full && (
          <button aria-label="Full screen" title="Full screen" onClick={toggleFull}>
            <Maximize2 />
          </button>
        )}
      </div>
      <div className="scroll pdf" ref={root} onScroll={scrolled}>
        <div className="sheets" style={{ '--zoom': zoom }}>
          {pages.map(({ width, height }, i) => {
            const n = i + 1
            const here = active?.page === n ? active : null
            return (
              <div key={n} className="sheet" style={{ aspectRatio: width + '/' + height }}>
                {(here || (n >= near.first && n <= near.last)) && (
                  <Page {...{ paper, ...rest }} number={n} wide={near.wide} active={here} />
                )}
              </div>
            )
          })}
        </div>
      </div>
      <SideBar root={root} />
    </>
  )
})

// Phones hide their scroll bars. A page that is wider than the screen gets one to drag.
function SideBar({ root }) {
  const [{ left, view, all }, measure] = useState({})
  const drag = useRef()
  useEffect(() => {
    const el = root.current
    const update = () => {
      const native = el.offsetHeight > el.clientHeight
      measure({ left: el.scrollLeft, view: el.clientWidth, all: native ? 0 : el.scrollWidth })
    }
    const sized = new ResizeObserver(update)
    sized.observe(el.firstChild)
    el.addEventListener('scroll', update, { passive: true })
    return () => {
      sized.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [root])
  if (!(all > view + 1)) return null
  return (
    <div
      className="sideBar"
      aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, left, width: e.currentTarget.firstChild.clientWidth }
      }}
      onPointerMove={(e) => {
        const { x, left, width } = drag.current || {}
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          root.current.scrollLeft = left + ((e.clientX - x) * all) / width
      }}
    >
      <div>
        <b style={{ left: (left * 100) / all + '%', width: (view * 100) / all + '%' }} />
      </div>
    </div>
  )
}

// Draws one page after the other, those in view first. After a page that was left before it was
// complete, PDF.js needs a moment. Otherwise all pages that fly by would keep it busy.
const waiting = new Set()
let drawing = false
async function drawNext() {
  if (drawing) return
  drawing = true
  await null
  while (waiting.size) {
    const away = ({ holder }) => {
      if (!holder.isConnected) return Infinity
      const page = holder.closest('.sheet').getBoundingClientRect(),
        view = holder.closest('.scroll').getBoundingClientRect()
      return Math.max(0, page.top - view.bottom, view.top - page.bottom)
    }
    const next = [...waiting].reduce((a, b) => (away(b) < away(a) ? b : a))
    waiting.delete(next)
    if (!(await next.draw())) await new Promise((done) => setTimeout(done, 150))
  }
  drawing = false
}
// Safari frees the memory of a canvas only when it has no size any more.
function setPicture(holder, ...next) {
  const old = [...holder.children].filter((canvas) => !next.includes(canvas))
  holder.replaceChildren(...next)
  for (const canvas of old) canvas.width = canvas.height = 0
}
const Page = memo(function Page({
  paper,
  number,
  wide,
  highlights,
  painting,
  annotate,
  listen,
  active,
  playing,
}) {
  const [down, tap] = useTap()
  const picture = useRef(null),
    drawn = useRef()
  const [error, setError] = useState('')
  const { width, height } = paper.pages[number - 1]
  const scale = Math.min(
    Math.sqrt(9e6 / (width * height)),
    Math.max(1.6, (wide * devicePixelRatio) / width),
  )
  useEffect(() => {
    let job,
      stale = false
    const holder = picture.current,
      canvas = document.createElement('canvas')
    // Returns whether it could finish.
    async function draw() {
      try {
        const page = (drawn.current = await paper.doc.getPage(number))
        if (stale) return true
        const viewport = page.getViewport({ scale })
        canvas.width = viewport.width
        canvas.height = viewport.height
        // After zooming, the old picture stays until the new one is complete.
        if (!holder.firstChild) setPicture(holder, canvas)
        job = page.render({ canvas, viewport })
        await job.promise
        if (!stale) setPicture(holder, canvas)
      } catch (e) {
        if (stale) return false
        setError('This page could not be rendered.')
      }
      return true
    }
    const task = { holder, draw }
    setError('')
    waiting.add(task)
    drawNext()
    return () => {
      stale = true
      waiting.delete(task)
      job?.cancel()
    }
  }, [number, paper, scale])
  useEffect(() => {
    const holder = picture.current
    return () => {
      setPicture(holder)
      drawn.current?.cleanup()
    }
  }, [])
  return (
    <div className="page" onPointerDown={down}>
      <div ref={picture} />
      {error && <p role="alert">{error}</p>}
      {paper.blocks
        .filter((b) => b.page === number)
        // Omitted text goes below, or a small exponent could catch the taps for its line.
        .sort((a, b) => visible(a) - visible(b))
        .map((b) =>
          b.lines.map((l, i) => {
            const marks = highlights.filter((m) => m.id === b.id && overlap(m, l))
            const here = active?.id === b.id && overlap(active, l)
            const line = { id: b.id, start: l.start, end: l.end }
            const relative = (n) => (100 * (n - l.start)) / Math.max(l.end - l.start, 1)
            return (
              <div
                key={b.id + '-' + i}
                data-line={b.id}
                className={
                  'line ' +
                  (painting ? 'canMark ' : '') +
                  (here ? (playing ? 'spoken' : 'ready') : '')
                }
                style={{
                  left: (l.x * 100) / width + '%',
                  top: ((l.y - l.h * 0.87) * 100) / height + '%',
                  width: (l.w * 100) / width + '%',
                  height: (l.h * 114) / height + '%',
                }}
                onClick={(e) => {
                  const chosen = marks.find((m) => m.start === Number(e.target.dataset.mark))
                  const box = e.currentTarget.getBoundingClientRect()
                  const at = l.start + ((l.end - l.start) * (e.clientX - box.left)) / box.width
                  if (chosen || (painting && marks.length)) annotate([chosen || marks[0]], true)
                  else if (painting) annotate([line])
                  else tap(() => listen(b.id, at))
                }}
              >
                {marks.map((m) => (
                  <span
                    key={m.start}
                    className={m.color}
                    data-mark={m.start}
                    style={{
                      left: Math.max(0, relative(m.start)) + '%',
                      right: Math.max(0, 100 - relative(m.end)) + '%',
                    }}
                  />
                ))}
              </div>
            )
          }),
        )}
    </div>
  )
})
