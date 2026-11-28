import { useEffect, useRef } from 'react'
import { pickGuess } from './actions'
import type { TryNow } from './useTry'

/** Number keys can answer the current prediction. */
export function useTryKeys(task: TryNow | undefined) {
  const now = useRef(task)
  now.current = task
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, .cm-editor'))) return
      if (event.metaKey || event.ctrlKey || event.altKey || !/^[1-9]$/.test(event.key)) return
      const task = now.current
      if (task?.mode !== 'experiment' || task.phase !== 'predict' || !task.guess) return
      const option = Number(event.key) - 1
      if (option >= task.guess.options.length) return
      event.preventDefault()
      pickGuess(task.index, option)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}
