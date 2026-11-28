import { Undo2 } from 'lucide-react'
import { Button } from '../parts'

/** Undo on a control card: puts that one control back where it started. */
export function UndoChip({ label, to, onClick, touch }: { label: string; to: string; onClick: () => void; touch?: boolean }) {
  return (
    <Button size={touch ? 'm' : 's'} variant="ghost" className={touch ? 't44' : undefined} aria-label={`Put ${label} back to ${to}`} title={`Put ${label} back to ${to}`} onClick={onClick}>
      <Undo2 className="ic is-s" aria-hidden />
      Undo
    </Button>
  )
}
