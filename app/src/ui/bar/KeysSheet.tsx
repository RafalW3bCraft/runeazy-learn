import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconButton } from '../parts/IconButton'
import { useDialogFocus } from '../parts/useDialogFocus'
import { SHORTCUT } from './SearchField'

/** Every key the app answers to, by where it works. */
const KEYS: { group: string; keys: [string[], string][] }[] = [
  {
    group: 'Everywhere',
    keys: [
      [[SHORTCUT], 'Search'],
      [['/'], 'Search'],
      [['?'], 'This list of keys'],
      [['N'], 'Next'],
      [['Esc'], 'Close a sheet or a menu, leave full screen'],
    ],
  },
  {
    group: 'The stage',
    keys: [
      [['+'], 'Zoom in'],
      [['-'], 'Zoom out'],
      [['0'], 'Fit the system to the stage'],
      [['F'], 'Full screen'],
      [['A'], 'In a scene: follow the story with the camera, or keep the view where you put it'],
    ],
  },
  {
    group: 'The live system',
    keys: [
      [['1', '2', '3'], 'Predict: pick a guess'],
    ],
  },
  {
    group: 'Topics and quiz',
    keys: [
      [['↑', '↓'], 'Home: the topic before or after'],
      [['Home', 'End'], 'Home: the first or the last topic'],
      [['Enter'], 'Home: open the topic'],
      [['1', '2', '3', '4'], 'The quiz and the boss round: pick an answer'],
      [['Esc'], 'Leave the boss round'],
    ],
  },
]

/** The keys sheet: "?" opens it from anywhere (not while typing), Esc closes it. */
export function KeysSheet() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (e.key === '?') setOpen((o) => !o)
      else if (e.key === 'Escape') setOpen(false)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  if (!open) return null
  return <KeysBody onClose={() => setOpen(false)} />
}

/** The open sheet: it takes the focus, keeps it, and gives it back when it closes. */
function KeysBody({ onClose }: { onClose: () => void }) {
  const box = useDialogFocus<HTMLDivElement>()
  return (
    <>
      <div className="sheet-scrim" onMouseDown={onClose} />
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-labelledby="keys-h">
        <div className="sheet-h">
          <b id="keys-h">Keys</b>
          <IconButton label="Close (Esc)" onClick={onClose}>
            <X className="ic" aria-hidden />
          </IconButton>
        </div>
        <div className="sheet-body">
          <table className="keys">
            {KEYS.map((g) => (
              <tbody key={g.group}>
                <tr>
                  <th colSpan={2}>{g.group}</th>
                </tr>
                {g.keys.map(([keys, what]) => (
                  <tr key={g.group + keys.join() + what}>
                    <td>
                      {keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </td>
                    <td>{what}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </div>
    </>
  )
}
