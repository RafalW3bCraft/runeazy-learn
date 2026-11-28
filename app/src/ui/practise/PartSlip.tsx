import { Power, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { getTech } from '@runeazy/learn-engine/tech'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'
import { Button, Chip, IconButton, LogoTile, Seg } from '../parts'

const NO_LINES: never[] = []

/**
 * A part, clicked on the stage (DESIGN.md 4, Inspector): its slip at the foot of the margin. What it really is, what
 * it does here, Simulate failure or Bring back online, its live log and its live config file.
 */
export function PartSlip({ lesson }: { lesson: Lesson }) {
  const id = useAppStore((s) => s.selectedNodeId)
  const node = lesson.scene.nodes.find((n) => n.id === id && !n.walkOnly)
  if (!node) return null
  return <Slip key={node.id} lesson={lesson} id={node.id} />
}

function Slip({ lesson, id }: { lesson: Lesson; id: string }) {
  const node = lesson.scene.nodes.find((n) => n.id === id)!
  const tech = getTech(node.tech)
  const down = useAppStore((s) => s.failedNodes.includes(id))
  const logs = useAppStore((s) => s.logs[id] ?? NO_LINES)
  const config = useAppStore((s) => s.config)
  const files = config.filter((f) => f.node === id)
  const [view, setView] = useState<'log' | 'config'>('log')
  const tail = useRef<HTMLDivElement>(null)
  const name = plain(node.label ?? node.id)
  const s = useAppStore.getState
  useEffect(() => {
    tail.current?.scrollTo({ top: tail.current.scrollHeight })
  }, [logs.length, view])
  return (
    <section className="panel slip ps" aria-label={`${name}, up close`}>
      <div className="ps-h">
        <LogoTile tech={node.tech} name={name} size={22} />
        <b>{name}</b>
        {node.failable && <Chip kind={down ? 'failed' : 'answer'}>{down ? 'Down' : 'Healthy'}</Chip>}
        <IconButton label="Close" className="ps-x" onClick={() => s().selectNode(null)}>
          <X className="ic is-s" aria-hidden />
        </IconButton>
      </div>
      {tech && (
        <p className="ps-t">
          <b>{tech.name}</b>: {tech.about}
        </p>
      )}
      {node.info && <p className="ps-i">{node.info}</p>}
      <div className="ps-row">
        {files.length > 0 ? (
          <Seg
            label="Show"
            options={[
              { value: 'log', label: 'Live log' },
              { value: 'config', label: 'Config' },
            ]}
            value={view}
            onChange={setView}
          />
        ) : (
          <span className="ps-k">Live log</span>
        )}
        {node.failable && (
          <Button size="s" variant={down ? 'default' : 'danger'} onClick={() => s().toggleFailed(id)}>
            <Power className="ic is-s" aria-hidden />
            {down ? 'Bring back online' : 'Simulate failure'}
          </Button>
        )}
      </div>
      <div className="ps-log" ref={tail} role="log" aria-label={`${name}: ${view === 'log' ? 'live log' : 'config'}`}>
        {view === 'log' || !files.length ? (
          logs.length ? (
            logs.slice(-40).map((l, i) => (
              <pre key={`${l.t}-${i}`} data-tone={l.tone}>
                {l.text}
              </pre>
            ))
          ) : (
            <p>No log lines yet. They appear as traffic reaches this part.</p>
          )
        ) : (
          files.map((f) => (
            <figure key={f.path}>
              <figcaption>{f.path}</figcaption>
              <pre>{f.text}</pre>
            </figure>
          ))
        )}
      </div>
    </section>
  )
}
