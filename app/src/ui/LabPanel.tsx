import { lazy, Suspense, useCallback, useState, type PropsWithChildren } from 'react'
import { Check, ChevronDown, CircleStop, Eye, Lightbulb, Play, RefreshCw, Rocket, RotateCcw, X } from 'lucide-react'
import type { Lab, LabRun } from '@runeazy/learn-engine/lab/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { md, mdInline } from '../lib/markdown'
import { useAppStore } from '../store/useAppStore'
import { Button, Chip, KeyCap } from './parts'

const CodeEditor = lazy(() => import('./CodeEditor'))

/**
 * The code lab in the margin (DESIGN.md 4: Try it, for a topic that has one): the brief, the editor, Run tests, then
 * run the code in the live system on the stage. Hints one at a time, the solution and a reset, each asked first.
 * The results: every test, passed or failed with its message, and what the code printed.
 */
export function LabPanel({ lessonId, lab, children }: PropsWithChildren<{ lessonId: string; lab: Lab }>) {
  const code = useAppStore((s) => s.code)
  const setCode = useAppStore((s) => s.setCode)
  const runTests = useAppStore((s) => s.runTests)
  const busy = useAppStore((s) => s.labBusy)
  const run = useAppStore((s) => s.labRun)
  const deployed = useAppStore((s) => s.deployedCode)
  const policyError = useAppStore((s) => s.policyError)
  const deploy = useAppStore((s) => s.deploy)
  const undeploy = useAppStore((s) => s.undeploy)
  const resetCode = useAppStore((s) => s.resetCode)
  const passedBefore = useAppStore((s) => Boolean(s.progress[lessonId]?.lab))

  const [hints, setHints] = useState(0)
  const [briefOpen, setBriefOpen] = useState(true)
  const onRun = useCallback(() => {
    setBriefOpen(false) // make room for the results; the task is one click away
    void runTests()
  }, [runTests])

  const live = deployed !== null
  const stale = live && deployed !== code

  return (
    <div className="m-body is-lab">
      <h1 className="lesson-heading">{lab.title}</h1>
      {children}
      <details className="lab-b" open={briefOpen} onToggle={(e) => setBriefOpen(e.currentTarget.open)}>
        <summary>
          <ChevronDown className="ic is-s" aria-hidden />
          <b>Lab brief</b>
          {passedBefore && (
            <Chip kind="answer">
              <Check className="ic is-s" aria-hidden />
              Passed
            </Chip>
          )}
        </summary>
        <div className="prose" dangerouslySetInnerHTML={{ __html: md(lab.brief) }} />
      </details>

      <div className="lab-ed">
        <div className="lab-ed-h">
          <span className="num">solution.js</span>
          <span>
            JavaScript · <KeyCap>⌘</KeyCap> or <KeyCap>Ctrl</KeyCap> + <KeyCap>Enter</KeyCap> runs the tests
          </span>
        </div>
        <Suspense fallback={<pre className="lab-wait">{code}</pre>}>
          <CodeEditor value={code} onChange={setCode} onRun={onRun} />
        </Suspense>
      </div>

      <div className="row-b">
        <Button size="s" onClick={onRun} disabled={busy}>
          <Play className="ic is-s" aria-hidden />
          {busy ? 'Running the tests' : 'Run tests'}
        </Button>
        {!live && (
          <Button size="s" variant="ghost" onClick={deploy} title="The live system on the stage runs on your code">
            <Rocket className="ic is-s" aria-hidden />
            Run in the live system
          </Button>
        )}
        {stale && (
          <Button size="s" variant="ghost" onClick={deploy}>
            <RefreshCw className="ic is-s" aria-hidden />
            Update running code
          </Button>
        )}
        {live && (
          <Button size="s" variant="ghost" onClick={undeploy}>
            <CircleStop className="ic is-s" aria-hidden />
            Stop my code
          </Button>
        )}
      </div>
      <div className="row-b">
        {hints < lab.hints.length && (
          <Button size="s" variant="quiet" onClick={() => setHints((h) => h + 1)}>
            <Lightbulb className="ic is-s" aria-hidden />
            Hint {hints + 1} of {lab.hints.length}
          </Button>
        )}
        <Button
          size="s"
          variant="quiet"
          onClick={() => window.confirm('Replace your code with the reference solution? You learn more by trying first.') && setCode(lab.solution)}
        >
          <Eye className="ic is-s" aria-hidden />
          Solution
        </Button>
        <Button size="s" variant="quiet" title="Throw away your code and start from the starter again" onClick={() => window.confirm('Reset to the starter code? Your code will be lost.') && resetCode()}>
          <RotateCcw className="ic is-s" aria-hidden />
          Start again
        </Button>
      </div>

      {live && !policyError && (
        <p className="lab-live" role="status">
          <span className="live-dot" aria-hidden />
          {stale ? 'The live system is still running your previous version.' : 'Your code is running the live system on the stage. Watch where the requests go.'}
        </p>
      )}
      {policyError && (
        <p className="lab-err" role="alert">
          <b>Your code was stopped in the live system.</b> {policyError} It is back on its built-in behaviour.
        </p>
      )}

      {hints > 0 && (
        <ol className="lab-hints">
          {lab.hints.slice(0, hints).map((h, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: mdInline(h) }} />
          ))}
        </ol>
      )}

      <LabResults run={run} lab={lab} />
    </div>
  )
}

function LabResults({ run, lab }: { run: LabRun | null; lab: Lab }) {
  if (!run) {
    return <p className="lab-note">{lab.tests.length} tests check your code. Run them as often as you like: a failing test tells you what to fix next.</p>
  }
  if (!run.ok) {
    return (
      <div className="lab-res">
        <p className="lab-err" role="alert">
          <b>Could not run your code.</b> {run.error}
        </p>
        <LabConsole logs={run.logs} />
      </div>
    )
  }
  const allPass = run.passed === run.total
  let group: string | undefined
  return (
    <div className="lab-res">
      <p className={cls('lab-sum', allPass ? 'is-pass' : 'is-fail')} role="status">
        <Chip kind={allPass ? 'answer' : 'failed'}>
          {allPass ? <Check className="ic is-s" aria-hidden /> : <X className="ic is-s" aria-hidden />}
          {run.passed} of {run.total}
        </Chip>
        <span>{allPass ? `All ${run.total} tests pass. Now run it in the live system.` : `${run.passed} of ${run.total} tests pass`}</span>
        <span className="num">{run.ms} ms</span>
      </p>
      <ul className="lab-tests">
        {run.results.map((r, i) => {
          const heading = r.group !== group ? (group = r.group) : undefined
          return (
            <li key={i} className={r.pass ? 'is-pass' : 'is-fail'}>
              {heading && <span className="lab-g">{heading}</span>}
              <span className="lab-t">
                {r.pass ? <Check className="ic is-s" aria-label="Passed" /> : <X className="ic is-s" aria-label="Failed" />}
                <span>{r.name}</span>
              </span>
              {!r.pass && r.message && <code>{r.message}</code>}
            </li>
          )
        })}
      </ul>
      <LabConsole logs={run.logs} />
    </div>
  )
}

function LabConsole({ logs }: { logs: string[] }) {
  if (!logs.length) return null
  return (
    <details className="lab-con" open>
      <summary>What your code printed ({logs.length})</summary>
      <pre>{logs.join('\n')}</pre>
    </details>
  )
}
