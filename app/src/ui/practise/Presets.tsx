import { Seg } from '../parts'

/** Traffic in one tap (lib/controls.ts trafficPresets): Quiet, Busy, Rush hour, as a segmented choice; on is ink. */
export function Presets({ label, unit, levels, value, onPick, touch }: { label: string; unit?: string; levels: { name: string; value: number }[]; value: number; onPick: (value: number, name: string) => void; touch?: boolean }) {
  const words = unit === 'req/s' ? (n: number) => `${n} ${n === 1 ? 'request' : 'requests'} a second` : (n: number) => `${n}${unit ? ` ${unit}` : ''}`
  return (
    <Seg
      label={`${label} presets`}
      className={touch ? 'is-touch' : undefined}
      options={levels.map((l) => ({ value: l.value, label: l.name, title: words(l.value) }))}
      value={levels.some((l) => l.value === value) ? value : undefined}
      onChange={(v) => onPick(v, levels.find((l) => l.value === v)?.name ?? String(v))}
    />
  )
}
