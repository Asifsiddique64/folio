import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, FileText, Library, Plus, X } from 'lucide-react'
import './tabs.css'

// Only the selected paper mounts a workspace, player, sync listeners and canvases.
// The other tabs keep their parsed document and a small snapshot of the view.
export function usePapers(readPaper, { open, load, toast }) {
  const [session, render] = useState({ papers: [], paper: null })
  const latest = useRef(session)
  const queue = useRef(Promise.resolve())
  function commit(papers, paper) {
    latest.current = { papers, paper }
    render(latest.current)
  }
  function select(paper) {
    commit(latest.current.papers, paper)
  }
  // A library move can affect several tabs. Return null for a removed paper.
  function editPapers(edit) {
    const { papers, paper } = latest.current
    const kept = []
    let index = 0
    for (const old of papers) {
      if (old === paper) index = kept.length
      const next = edit(old)
      if (next) kept.push(next)
      else old.doc.destroy()
    }
    commit(kept, kept[index] || kept.at(-1) || null)
  }
  function close(tab) {
    editPapers((p) => (p === tab ? null : p))
  }
  function add(next) {
    const { papers } = latest.current
    // A local and a cloud copy have separate reading records, even for identical bytes.
    const id = next.shared?.name || next.info.key
    const previous = papers.find((p) => p.id === id)
    if (previous) {
      next.doc.destroy()
      if (next.shared) previous.shared.item = next.shared.item
      const updated = { ...previous, info: next.info, label: next.label, saved: next.saved }
      commit(
        papers.map((p) => (p === previous ? updated : p)),
        updated,
      )
    } else {
      const paper = { ...next, id, view: {} }
      commit([...papers, paper], paper)
    }
  }
  // PDF.js extraction shares page mappings. Serialize the picker, library and OS requests.
  function show(input, options = {}) {
    const items = Array.isArray(input) ? input : [input]
    if (!items.length) return
    if (!options.stay) open('')
    load('Opening PDF…')
    const task = queue.current.then(async () => {
      let opened = false
      for (const item of items) {
        try {
          const report = (n, total) => load('Reading page ' + n + ' of ' + total + '…')
          add(await readPaper(item, report, options))
          opened = true
        } catch (e) {
          toast((items.length > 1 && item.name ? item.name + ' — ' : '') + e.message)
        }
      }
      if (queue.current === task) {
        load('')
        if (!opened && !latest.current.paper) open('library')
      }
    })
    queue.current = task
    return task
  }
  useEffect(() => {
    const over = (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      document.body.classList.add('dropping')
    }
    const leave = (e) => {
      if (!e.relatedTarget) document.body.classList.remove('dropping')
    }
    const drop = (e) => {
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      document.body.classList.remove('dropping')
      const files = Array.from(e.dataTransfer.files)
      const pdfs = files.filter((file) => /\.pdf$/i.test(file.name))
      if (pdfs.length !== files.length) toast('Only PDF files can be opened.')
      for (const file of pdfs) file.destination = document.body.dataset.destination || ''
      show(pdfs)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return { ...session, select, close, editPapers, show }
}

export function usePaperView(paper, scroll, mode, { page, anchor, index, highlights }, size) {
  const { view } = paper
  useLayoutEffect(() => {
    view.mode = mode
    view.state = { page, anchor, index, highlights }
  }, [view, mode, page, anchor, index, highlights])
  useLayoutEffect(() => {
    if (mode !== 'read') return
    const el = scroll.current
    return () => {
      view.reader = { top: el.scrollTop, width: el.firstElementChild.clientWidth, size }
    }
  }, [view, mode, scroll, size])
}

export function PaperTabs({ tabs, browse }) {
  const { papers, paper, select, close } = tabs
  const active = useRef()
  useLayoutEffect(() => {
    const tab = active.current
    if (!tab) return
    const reveal = () => tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const sized = new ResizeObserver(reveal)
    sized.observe(tab.parentElement)
    return () => sized.disconnect()
  }, [paper, papers])
  if (papers.length === 1 && paper.info.key === 'sample') return null
  function navigate(e, tab) {
    const index = papers.indexOf(tab)
    const target = {
      ArrowLeft: (index + papers.length - 1) % papers.length,
      ArrowRight: (index + 1) % papers.length,
      Home: 0,
      End: papers.length - 1,
    }[e.key]
    if (e.key === 'Delete') close(tab)
    else if (target !== undefined) select(papers[target])
    else return
    e.preventDefault()
    requestAnimationFrame(() => document.querySelector('.paperTab[aria-selected=true]')?.focus())
  }
  return (
    <div className="paperStrip">
      <div className="paperTabs" role="tablist" aria-label="Open papers">
        {papers.map((tab) => {
          const selected = tab === paper
          const sample = tab.info.key === 'sample'
          const name = sample ? 'Sample paper' : tab.label || tab.info.name
          return (
            <div
              key={tab.id}
              className={'paperSlot' + (selected ? ' current' : '')}
              ref={selected ? active : null}
              role="presentation"
            >
              <button
                className="paperTab"
                role="tab"
                aria-selected={selected}
                title={name}
                tabIndex={selected ? 0 : -1}
                onKeyDown={(e) => navigate(e, tab)}
                onClick={() => select(tab)}
              >
                {sample ? <BookOpen /> : <FileText />}
                <span>{name}</span>
              </button>
              <button
                className="closePaper"
                title="Close tab"
                aria-label={'Close tab ' + name}
                onClick={() => close(tab)}
              >
                <X />
              </button>
            </div>
          )
        })}
      </div>
      <button
        className="desktopOnly"
        title="Open PDF in new tab"
        aria-label="Open PDF in new tab"
        onClick={browse}
      >
        <Plus />
      </button>
    </div>
  )
}

export function EmptyReader({ browse, open }) {
  return (
    <div className="emptyReader">
      <img src="/icon.svg" width="48" height="48" alt="" />
      <h1>Folio</h1>
      <button className="primary" onClick={browse}>
        <Plus /> Open PDF
      </button>
      <button onClick={() => open('library')}>
        <Library /> My library
      </button>
    </div>
  )
}
