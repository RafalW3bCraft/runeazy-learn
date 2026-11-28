import { useEffect, useId, useRef, type ReactNode } from 'react'
import './incident.css'

export function ExerciseDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={dialog} className="incident-lab" aria-labelledby={heading} onCancel={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <header><h1 id={heading}>{title}</h1><button type="button" className="btn" onClick={onClose}>Close</button></header>
    {children}
  </dialog>
}
