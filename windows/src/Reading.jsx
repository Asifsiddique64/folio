import React, { memo, useEffect, useRef } from 'react'

export const visible = (b) => b.kind !== 'omit'
export const overlap = (a, b) => a.start < b.end && a.end > b.start
export function selectionRange(article, blocks) {
  const s = window.getSelection()
  if (!s?.rangeCount || s.isCollapsed || !article) return
  const range = s.getRangeAt(0)
  function point(node, offset) {
    const el = (node.nodeType === 1 ? node : node.parentElement)?.closest('[data-block]')
    if (!el || !article.contains(el)) return
    const r = document.createRange()
    r.selectNodeContents(el)
    r.setEnd(node, offset)
    return { id: Number(el.dataset.block), offset: r.toString().length }
  }
  const a = point(range.startContainer, range.startOffset)
  const b = point(range.endContainer, range.endOffset)
  if (!a || !b) return
  return blocks
    .slice(a.id, b.id + 1)
    .filter(visible)
    .map((item) => ({
      id: item.id,
      start: item.id === a.id ? a.offset : 0,
      end: item.id === b.id ? b.offset : item.text.length,
    }))
    .filter((m) => m.start < m.end)
}

// A tap on the text moves the narrator. With a mouse, wait for a possible second click, which
// selects a word. A click that removes a selection or brings the window to the front is no tap.
export function useTap() {
  const press = useRef({}),
    focus = useRef(),
    waiting = useRef()
  useEffect(() => {
    const focused = () => (focus.current = performance.now())
    window.addEventListener('focus', focused)
    return () => {
      window.removeEventListener('focus', focused)
      clearTimeout(waiting.current)
    }
  }, [])
  function down(e) {
    clearTimeout(waiting.current)
    const selection = !window.getSelection()?.isCollapsed
    press.current = { at: performance.now(), touch: e.pointerType === 'touch', selection }
  }
  function tap(action) {
    const { at, touch, selection } = press.current
    if (selection || (!touch && focus.current > at - 100)) return
    if (touch) action()
    else waiting.current = setTimeout(action, 250)
  }
  return [down, tap]
}

// Where in the paragraph the click was, counted in characters.
function tappedAt({ clientX: x, clientY: y, currentTarget: root }) {
  let pos
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y)
    if (p) pos = [p.offsetNode, p.offset]
  } else {
    const p = document.caretRangeFromPoint?.(x, y)
    if (p) pos = [p.startContainer, p.startOffset]
  }
  if (!pos || !root.contains(pos[0])) return
  const r = document.createRange()
  r.selectNodeContents(root)
  r.setEnd(...pos)
  return r.toString().length
}

function tappedSentence(b, index) {
  let start = 0,
    end = b.text.length
  if (index !== undefined) {
    for (const m of b.text.matchAll(/[.!?][”"]?(?=\s+|$)/g)) {
      if (m.index >= index) {
        end = m.index + m[0].length
        break
      }
      start = m.index + m[0].length
    }
    while (start < end && /\s/.test(b.text[start])) start++
  }
  return { id: b.id, start, end }
}

function spans(b, ranges, active, playing, query) {
  const cuts = [0, b.text.length]
  const matches = []
  if (query) {
    const lower = b.text.toLowerCase()
    let start = 0
    while ((start = lower.indexOf(query, start)) !== -1) {
      matches.push({ start, end: start + query.length })
      start += query.length
    }
  }
  for (const r of [...ranges, ...matches, active]) if (r) cuts.push(r.start, r.end)
  const points = [...new Set(cuts)].sort((a, b) => a - b)
  return points.slice(0, -1).map((a, i) => {
    const current = { start: a, end: points[i + 1] }
    const mark = ranges.find((r) => overlap(current, r))
    const cl = [
      mark?.color,
      active && overlap(current, active) ? (playing ? 'spoken' : 'ready') : '',
      matches.some((m) => overlap(current, m)) ? 'found' : '',
    ]
      .filter(Boolean)
      .join(' ')
    return (
      <span key={a} className={cl} data-mark={mark?.start}>
        {b.text.slice(current.start, current.end)}
      </span>
    )
  })
}

export const Reader = memo(function Reader({
  paper,
  highlights,
  active,
  playing,
  query,
  painting,
  annotate,
  listen,
  article,
  size,
}) {
  const [down, tap] = useTap()
  const demo = paper.info.key === 'sample'
  const hasTitle = paper.blocks.some((b) => b.kind === 'title')
  const blocks = paper.blocks.filter(visible)
  const pages = paper.doc.numPages
  const meta = (
    <div className="byline">
      {demo ? (
        <>
          <span>Folio Research Notes</span>
          <i />
          Marine Biology
          <i />
        </>
      ) : null}
      {pages} {pages === 1 ? 'page' : 'pages'}
    </div>
  )
  return (
    <article
      ref={article}
      className={painting ? 'painting' : ''}
      style={{ '--size': size + 'px' }}
      onPointerDown={down}
    >
      <div className="eyebrow">
        <b />
        {demo ? 'Sample paper' : 'Research paper'}
      </div>
      {!hasTitle && (
        <>
          <h1>{paper.info.name}</h1>
          {meta}
        </>
      )}
      {blocks.map((b) => {
        const Tag = b.kind === 'title' ? 'h1' : b.kind === 'heading' ? 'h2' : 'p'
        const ranges = highlights.filter((m) => m.id === b.id)
        return (
          <React.Fragment key={b.id}>
            <Tag
              data-block={b.id}
              className={b.kind}
              onClick={(e) => {
                if (!window.getSelection()?.isCollapsed) return
                const mark = e.target.dataset.mark
                const at = tappedAt(e)
                if (mark != null) annotate([ranges.find((m) => m.start === Number(mark))], true)
                else if (painting) annotate([tappedSentence(b, at)])
                else tap(() => listen(b.id, at ?? 0))
              }}
            >
              {spans(b, ranges, active?.id === b.id ? active : null, playing, query)}
            </Tag>
            {b.kind === 'title' && (
              <>
                {meta}
                {demo && (
                  <img
                    className="whale"
                    src="/whale.png"
                    alt="Engraving of a humpback whale with undulating sound waves"
                  />
                )}
              </>
            )}
          </React.Fragment>
        )
      })}
    </article>
  )
})
