import { useState } from 'react'
import { fixtureLsn, quorumRead, replicaReplies, walChecks, walGap, walSamples, walStages, type ReplicaId } from './replicaReads'

export function WalDiagnosis() {
  const [standby, setStandby] = useState(0)
  const [choice, setChoice] = useState<number | null>(null)
  const [checked, setChecked] = useState(false)
  const sample = walSamples[standby]
  const before = choice === null ? 0 : walGap(sample.first, choice)
  const after = choice === null ? 0 : walGap(sample.last, choice)
  return <>
    <p>The standby serves old data. Compare two reports from the primary, ten seconds apart. Which adjacent pair of WAL positions is moving farther apart?</p>
    <div className="incident-controls"><label>Report pair<select value={standby} onChange={(e) => {
      setStandby(Number(e.target.value)); setChoice(null); setChecked(false)
    }}>{walSamples.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}</select></label></div>
    <section><table><caption>WAL positions for {sample.name}</caption>
      <thead><tr><th scope="col">Stage</th><th scope="col">At 0 s</th><th scope="col">At 10 s</th></tr></thead>
      <tbody>{walStages.map((name, i) => <tr key={name}><th scope="row">{name}</th>
        <td>{fixtureLsn(sample.first[i])}</td><td>{fixtureLsn(sample.last[i])}</td>
      </tr>)}</tbody></table>
      <p>Each log sequence number (LSN) is a hexadecimal byte position. In these reports, 0/1000000 is 16 MiB and each 0/100000 increment is 1 MiB.</p>
    </section>
    <fieldset className="policy-options"><legend>Which gap should you investigate first?</legend>
      {walChecks.map((check, i) => <label key={check.label}>
        <input type="radio" name="wal-boundary" checked={choice === i} onChange={() => { setChoice(i); setChecked(false) }} />{check.label}
      </label>)}
    </fieldset>
    <div className="incident-controls"><button type="button" className="btn" disabled={choice === null} onClick={() => setChecked(true)}>Check diagnosis</button></div>
    <div aria-live="polite">{checked && choice !== null && <p className="incident-verdict" data-recovered={after > before}>
      <strong>{after > before ? 'Growing gap' : 'No growth here'} · {before} → {after} MiB</strong>
      {after > before ? walChecks[choice].next : 'This pair moved together. Compare each stage with the one immediately upstream in both reports.'}
    </p>}</div>
  </>
}

export function QuorumDeadline() {
  const [required, setRequired] = useState(2)
  const [onTime, setOnTime] = useState<ReplicaId[]>(['C'])
  const result = quorumRead(required, onTime)
  return <>
    <p>A and B acknowledged version 12 of one pickup order. C still holds version 11. The write is complete. Choose which replicas reply within 40 ms, then see what the coordinator can return.</p>
    <div className="incident-controls"><label>Distinct replies required (R)<select value={required} onChange={(e) => setRequired(Number(e.target.value))}>
      {[1, 2, 3].map((r) => <option key={r}>{r}</option>)}</select></label></div>
    <fieldset className="policy-options"><legend>Replies before the deadline</legend>
      {replicaReplies.map((r) => <label key={r.id}><input type="checkbox" checked={onTime.includes(r.id)} onChange={(e) => {
        const enabled = e.target.checked
        setOnTime((current) => enabled ? [...current, r.id] : current.filter((id) => id !== r.id))
      }} />{r.id} · version {r.version} at {r.at} ms</label>)}
    </fieldset>
    <section aria-live="polite" aria-atomic="true"><table><caption>Read trace</caption>
      <thead><tr><th scope="col">Replica</th><th scope="col">Stored</th><th scope="col">At coordinator</th></tr></thead>
      <tbody>{replicaReplies.map((r) => <tr key={r.id}><th scope="row">{r.id}</th><td>v{r.version}</td>
        <td>{result.used.includes(r) ? 'Counted at ' + r.at + ' ms' : onTime.includes(r.id) ? 'After decision' : 'No timely reply'}</td></tr>)}</tbody>
    </table>
    <p><strong>{result.version === null ? 'Timed out at 40 ms' : 'Returned v' + result.version + ' at ' + result.used[result.used.length - 1].at + ' ms'}</strong>
      {' · '}{result.used.length} of {required} required replies counted. {result.version === null ? 'The caller receives no value.' : 'The coordinator takes the newest version among the counted replies.'}</p>
    <p>Write acknowledgers among counted replies: {result.observedOverlap}. Minimum overlap for any completed R={required} read: {result.minimumOverlap}.</p></section>
    <p>Try only C at R=2, add B, then lower R to 1. The earliest reply can change the value a caller sees. This trace assumes fixed membership and a single completed write.</p>
  </>
}
