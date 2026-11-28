import { useEffect } from 'react'
import { Award, Flame, Plus, Star, Target } from 'lucide-react'
import { useAppStore, type Toast } from '../store/useAppStore'

const ICON = { points: Plus, level: Star, badge: Award, goal: Target, streak: Flame } as const
const STAYS = { points: 2200, level: 4200, badge: 4200, goal: 3600, streak: 3600 } as const

/**
 * The notes that something was won (points, a level, a badge, the daily goal, the streak), read out to a screen
 * reader and gone after a few seconds. Nothing floats over the frame (DESIGN.md 1, regions, not layers): on screen
 * the bar's progress button carries a dot while there is news, and the progress sheet has the rest.
 */
export function GameToasts() {
  const toasts = useAppStore((s) => s.toasts)
  return (
    <div className="g-toasts sr-only" aria-live="polite">
      {toasts.map((t) => (
        <ToastNote key={t.id} toast={t} />
      ))}
    </div>
  )
}

function ToastNote({ toast }: { toast: Toast }) {
  const dismiss = useAppStore((s) => s.dismissToast)
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), STAYS[toast.kind])
    return () => clearTimeout(timer)
  }, [toast, dismiss])
  const Icon = ICON[toast.kind]
  return (
    <button type="button" className={`g-toast is-${toast.kind}`} onClick={() => dismiss(toast.id)} aria-label={`${toast.title}${toast.text ? `. ${toast.text}` : ''}. Close`}>
      <span className="g-toast-mk">
        <Icon className="ic is-s" aria-hidden />
      </span>
      <span className="g-toast-t">
        <b>{toast.title}</b>
        {toast.text && <small>{toast.text}</small>}
      </span>
    </button>
  )
}
