import { lazy, Suspense, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { LABS_SHOWN, RECOVERY_LESSON } from '@runeazy/learn-content/lessons/labs'

const RecoveryLab = lazy(() => import('./RecoveryLab'))

export function RecoveryLabDoor() {
  const [open, setOpen] = useState(false)
  const done = useAppStore((s) => s.progress[RECOVERY_LESSON]?.recoveryVerified)
  if (!LABS_SHOWN) return null
  return <>
    <button type="button" className="btn recovery-door" onClick={() => setOpen(true)}>{done ? 'Repeat recovery lab' : 'Open recovery lab'}</button>
    {open && <Suspense fallback={<span role="status">Opening lab…</span>}><RecoveryLab onClose={() => setOpen(false)} /></Suspense>}
  </>
}
