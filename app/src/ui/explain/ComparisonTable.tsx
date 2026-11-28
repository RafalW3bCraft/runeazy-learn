import { markText, markTone, type GridSpec } from '@runeazy/learn-content/lessons/explain/spec'
import { gridAt } from './state'

export function ComparisonTable({ spec, step, reveal = false }: { spec: GridSpec; step: number; reveal?: boolean }) {
  const { cells, note } = gridAt(spec, step)
  const previous = reveal && step > 0 ? gridAt(spec, step - 1).cells : undefined
  const { cols, rows } = spec.setup
  const comparesReadings = spec.setup.layout === 'comparison'
  return <div className={reveal ? 'comparison-table is-progressive' : 'comparison-table'} role="group" aria-label={spec.title}>
    <table aria-label={spec.title}>
      <thead><tr><th scope="col">{spec.setup.rowHeading ?? (comparesReadings ? 'Configuration' : 'Item')}</th>{cols.map((name) => <th scope="col" key={name}>{name}</th>)}</tr></thead>
      <tbody>{rows.map((name, i) => <tr key={name} className={comparesReadings && i === rows.length - 1 ? 'comparison-result' : undefined}>
        <th scope="row">{name}</th>
        {cells[i].map((cell, j) => {
          const value = markText(cell)
          const changed = comparesReadings && j > 0 && value !== '' && value !== markText(cells[i][0])
          const entered = reveal && value && (!previous || value !== markText(previous[i][j]))
          return <td key={j} data-changed={changed || undefined} data-tone={markTone(cell)}>
            {entered ? <span key={value} className="diagram-reveal">{value}</span> : value || '—'}
          </td>
        })}
      </tr>)}</tbody>
    </table>
    {note && <p>{note}</p>}
  </div>
}
