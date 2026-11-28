import { Seg } from '../parts/Seg'
import { useAppStore, type StageView } from '../../store/useAppStore'
import { useExplainPref } from '../explain/ExplainBoard'
import { useExplain } from '../explain/useExplain'

type View = StageView | 'explain'

/** Explain (when the idea has an explainer), 3D or Sequence: how the idea is drawn (the key line, on screens that ask for it). */
export function SceneModeSeg() {
  const stageView = useAppStore((s) => s.stageView)
  const setView = useAppStore((s) => s.setStageView)
  const explain = useExplain()
  const value: View = explain.showing ? 'explain' : stageView
  const options: { value: View; label: string }[] = [
    ...(explain.found ? [{ value: 'explain' as const, label: 'Explain' }] : []),
    { value: '3d', label: '3D' },
    { value: 'sequence', label: 'Sequence' },
  ]
  return (
    <Seg<View>
      small
      label="Draw the idea as"
      value={value}
      onChange={(v) => {
        if (v === 'explain') return useExplainPref.setState({ view: 'explain' })
        useExplainPref.setState({ view: '3d' })
        setView(v)
      }}
      options={options}
    />
  )
}
