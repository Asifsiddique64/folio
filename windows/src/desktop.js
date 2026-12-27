import { useEffect, useRef } from 'react'

export const desktop = import.meta.env.MODE === 'desktop'
export const ubuntu = !!window.folio?.ubuntu
export const explorerPaper = ({ name, bytes, path }) =>
  path ? { path, name } : new File([bytes], name, { type: 'application/pdf' })

export function useDesktopFiles(tabs, browse, open, modal) {
  const current = useRef()
  current.current = { ...tabs, modal }
  useEffect(() => {
    if (!desktop) return
    const unsubscribe = window.folio?.onPaper((data) => {
      current.current.show(explorerPaper(data))
    })
    const keys = (e) => {
      if (!e.ctrlKey || e.altKey || e.repeat) return
      const { papers, paper, select, close, modal } = current.current
      const key = e.key.toLowerCase()
      if (paper && !modal && key === 'tab') {
        e.preventDefault()
        const step = e.shiftKey ? -1 : 1
        return select(papers[(papers.indexOf(paper) + step + papers.length) % papers.length])
      }
      if (e.shiftKey) return
      if (paper && !modal && key === 'w') {
        e.preventDefault()
        return close(paper)
      }
      if (key === 'o' || key === 'l') {
        e.preventDefault()
        if (key === 'o') browse()
        else open('library')
      }
    }
    window.addEventListener('keydown', keys)
    return () => {
      unsubscribe?.()
      window.removeEventListener('keydown', keys)
    }
  }, [])
}
