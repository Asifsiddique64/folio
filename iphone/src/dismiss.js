import { useEffect, useRef } from 'react'

// Escape closes what was opened last. On Android the back button does the same.
const layers = []
let tell = () => {}
const changed = () => tell(layers.length > 0)

export const dismiss = () => layers.at(-1)?.()
// `listener` learns now and after every change whether there is something to close.
export function watchLayers(listener) {
  tell = listener
  changed()
}
export function useDismiss(active, close) {
  const latest = useRef()
  latest.current = close
  useEffect(() => {
    if (!active) return
    const layer = () => latest.current()
    layers.push(layer)
    changed()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      changed()
    }
  }, [active])
}
