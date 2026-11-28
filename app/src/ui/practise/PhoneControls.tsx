import { SquareTerminal } from 'lucide-react'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'
import { Terminal } from '../Terminal'
import { Button } from '../parts'
import { ControlCard } from './ControlCard'
import { PartSlip } from './PartSlip'
import { usePractise } from './state'
import { useTry } from './useTry'

/**
 * The phone's controls (06, 18 phone): the control the task names, full width, then the others two to a row, each
 * name above its switch so neither covers the other. 44 px targets.
 */
export function PhoneControls() {
  const t = useTry()
  const terminal = usePractise((s) => s.terminal)
  const selected = useAppStore((s) => s.selectedNodeId)
  if (!t) return null
  const sim = t.lesson.scene.sim
  const controls = sim?.controls ?? []
  const commands = sim?.commands ?? []
  const task = t.mode === 'experiment' ? t.control : undefined
  const first = task ?? controls.find((c) => c.key === 'rps') ?? controls[0]
  const rest = controls.filter((c) => c !== first)
  const parts = t.lesson.scene.nodes.filter((n) => !n.walkOnly)
  return (
    <>
      {parts.length > 0 && (
        <label className="phone-part-picker">
          Inspect a part
          <select className="sel t44" value={selected ?? ''} onChange={(e) => useAppStore.getState().selectNode(e.target.value || null)}>
            <option value="">Choose a part</option>
            {parts.map((node) => <option key={node.id} value={node.id}>{plain(node.label ?? node.id)}</option>)}
          </select>
        </label>
      )}
      <PartSlip lesson={t.lesson} />
      {commands.length > 0 && (
        <Button className="phone-terminal-toggle t44" pressed={terminal} onClick={() => usePractise.getState().setTerminal(!terminal)}>
          <SquareTerminal className="ic is-s" aria-hidden /> Terminal
        </Button>
      )}
      {terminal && commands.length > 0 ? (
        <Terminal key={t.lesson.meta.id} commands={commands} />
      ) : sim && first && (
        <>
          <ControlCard control={first} sim={sim} nodes={t.lesson.scene.nodes} task={Boolean(task)} locked={Boolean(task) && t.locked} touch />
          {rest.length > 0 && (
            <div className="row2">
              {rest.map((c) => (
                <ControlCard key={c.key} control={c} sim={sim} nodes={t.lesson.scene.nodes} touch stack={c.type === 'toggle'} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}
