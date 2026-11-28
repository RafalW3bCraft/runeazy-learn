import { useEffect, useRef, useState } from 'react'
import { createRecoveryWorker } from '@runeazy/learn-engine/recovery/worker'
import { verificationSql, type LabAction, type LabResult } from '@runeazy/learn-engine/recovery/protocol'
import { useAppStore } from '../../store/useAppStore'
import './recovery.css'

export default function RecoveryLab({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const worker = useRef<Worker | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [archive, setArchive] = useState(8)
  const [target, setTarget] = useState(10)
  const [orderId, setOrderId] = useState('42')
  const [busy, setBusy] = useState(true)
  const [fatal, setFatal] = useState(false)
  const [result, setResult] = useState<LabResult>({ message: 'Preparing a private PostgreSQL database…', canQuery: false })
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    setBusy(true)
    setFatal(false)
    setResult({ message: 'Preparing a private PostgreSQL database…', canQuery: false })
    const db = createRecoveryWorker()
    worker.current = db
    db.onmessage = ({ data }: MessageEvent<LabResult & { fatal?: boolean }>) => {
      setBusy(false)
      setFatal(Boolean(data.fatal))
      setResult(data)
      if (data.verified) useAppStore.getState().completeRecoveryLab()
    }
    db.onerror = () => {
      setBusy(false)
      setFatal(true)
      setResult({ message: 'The database could not start. Retry the lab or use the local PostgreSQL drill below.', canQuery: false })
    }
    db.postMessage({ type: 'start' } satisfies LabAction)
    return () => { db.terminate(); worker.current = null }
  }, [attempt])

  function run(action: LabAction) {
    setBusy(true)
    setResult({ message: action.type === 'restore' ? 'Restoring the backup…' : 'Running the query…', canQuery: false })
    worker.current?.postMessage(action)
  }
  function settingsChanged() {
    setResult({ message: 'Run Restore with the selected archive and target.', canQuery: false })
  }
  return <dialog ref={dialog} className="recovery-lab" aria-labelledby="recovery-title" onCancel={onClose}
    onKeyDown={(event) => event.stopPropagation()}>
    <header><h1 id="recovery-title">Restore a deleted order</h1><button type="button" className="btn" onClick={onClose}>Close</button></header>
    <p>Recover order 42 as it stood after payment and before deletion. It should be paid, with a total of 2950 cents.</p>
    <p>The browser restores a PostgreSQL snapshot and replays three teaching transactions. The local drill below uses physical WAL archives.</p>
    <ol className="recovery-history" aria-label="Incident history">
      <li><b>4</b> Base backup</li><li><b>8</b> Order created</li><li><b>10</b> Payment committed</li><li><b>11</b> Order deleted</li>
    </ol>
    <fieldset disabled={busy || fatal}><legend>Restore from the base backup</legend>
      <label>Available archive<select value={archive} onChange={(e) => { setArchive(Number(e.target.value)); settingsChanged() }}>
        <option value={8}>Ends at record 8</option><option value={11}>Complete through record 11</option>
      </select></label>
      <label>Stop after record<select value={target} onChange={(e) => { setTarget(Number(e.target.value)); settingsChanged() }}>
        {[4, 8, 10, 11].map((n) => <option key={n}>{n}</option>)}
      </select></label>
      <button className="btn" onClick={() => run({ type: 'restore', archive, target })}>Restore backup</button>
    </fieldset>
    <fieldset disabled={busy || fatal || !result.canQuery}><legend>Verify the restored row</legend>
      <code>{verificationSql}</code>
      <label>Order ID ($1)<input type="number" min={1} max={2147483647} value={orderId} onChange={(e) => setOrderId(e.target.value)} /></label>
      <button className="btn" disabled={!Number.isInteger(Number(orderId)) || Number(orderId) < 1 || Number(orderId) > 2147483647} onClick={() => run({ type: 'query', id: Number(orderId) })}>Run verification query</button>
    </fieldset>
    <div aria-live="polite" className="recovery-result"><strong>{result.message}</strong>
      {result.rows && <table><caption>Query result · {result.rows.length} {result.rows.length === 1 ? 'row' : 'rows'}</caption>
        <thead><tr><th>id</th><th>status</th><th>total_cents</th></tr></thead>
        <tbody>{result.rows.map((r) => <tr key={r.id}><td>{r.id}</td><td>{r.status}</td><td>{r.total_cents}</td></tr>)}</tbody>
      </table>}
    </div>
    {fatal && <button className="btn" onClick={() => setAttempt(attempt + 1)}>Retry lab</button>}
    <details><summary>Run the physical WAL restore on your computer</summary>
      <p>Take a physical base backup, replay PostgreSQL’s archived WAL to a named restore point, and inspect the restored row with psql.</p>
      <p>With PostgreSQL server tools on your PATH and Bash on macOS or Linux, download the script and run <code>bash postgres-recovery.sh</code>. Choose a target, then run the verification query at the prompt.</p>
      <a href="/labs/postgres-recovery.sh" download>Download PostgreSQL restore drill</a>
    </details>
  </dialog>
}
