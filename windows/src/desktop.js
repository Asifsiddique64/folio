import { useEffect, useRef } from 'react'

export const desktop = import.meta.env.MODE === 'desktop'
export const ubuntu = !!window.folio?.ubuntu
export const explorerPaper = ({ name, bytes, path }) =>
  path ? { path, name } : new File([bytes], name, { type: 'application/pdf' })

export function useDesktopFiles(show, browse, open, toast) {
  const current = useRef(show)
  current.current = show
  useEffect(() => {
    if (!desktop) return
    const unsubscribe = window.folio?.onPaper((data) => {
      current.current(explorerPaper(data))
    })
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
      e.preventDefault()
      document.body.classList.remove('dropping')
      const files = e.dataTransfer?.files
      if (files?.length !== 1 || !/\.pdf$/i.test(files[0].name)) {
        toast('Drop one PDF at a time.')
        return
      }
      files[0].destination = document.body.dataset.destination || ''
      current.current(files[0])
    }
    const keys = (e) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      const key = e.key.toLowerCase()
      if (key === 'o' || key === 'l') {
        e.preventDefault()
        if (key === 'o') browse()
        else open('library')
      }
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('keydown', keys)
    return () => {
      unsubscribe?.()
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('keydown', keys)
    }
  }, [])
}
