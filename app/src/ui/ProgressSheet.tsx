import { X } from 'lucide-react'
import { useEffect } from 'react'
import { COURSE } from '../lib/course'
import { useAppStore } from '../store/useAppStore'
import { IconButton } from './parts/IconButton'
import { useDialogFocus } from './parts/useDialogFocus'
import { Seg } from './parts/Seg'
import { PlayerCard } from './PlayerCard'

/**
 * The progress sheet under the bar (DESIGN.md 3, the bar's progress): points and level, today and the week, the roads,
 * the boss round, the badges and the sound; and the sheet switch, which the phone's top bar has no room for.
 */
export function ProgressSheet({ onClose }: { onClose: () => void }) {
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const home = useAppStore((s) => s.home)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [onClose])
  const box = useDialogFocus<HTMLDivElement>()
  return (
    <>
      <div className="sheet-scrim" onMouseDown={onClose} />
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-labelledby="progress-h">
        <div className="sheet-h">
          <b id="progress-h">Progress</b>
          {/* The sheet is chosen here too: the phone's top bar has no room for its switch. */}
          <Seg
            small
            label="Sheet"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: 'Paper' },
              { value: 'dark', label: 'Blueprint' },
            ]}
          />
          <IconButton label="Close (Esc)" onClick={onClose}>
            <X className="ic" aria-hidden />
          </IconButton>
        </div>
        <div className="sheet-body">
          <PlayerCard total={COURSE.length} onClose={onClose} onTopics={home ? undefined : () => useAppStore.getState().navigate({})} />
        </div>
      </div>
    </>
  )
}
