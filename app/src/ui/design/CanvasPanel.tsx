import { Link2, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { TECH } from '@runeazy/learn-engine/tech'
import { NEED_FIELDS, aboutPart, needsEstimate, working, type Needs, type Sizing } from '../../lib/design'
import { Button } from '../parts/Button'
import { Slip } from '../parts/Slip'
import { useCanvas } from './canvasStore'

/** The figures the sizing from users a day is worked out from. `per` turns what is typed into what is kept. */
const SIZING: { key: keyof Sizing; label: string; unit: string; per?: number; step?: number }[] = [
  { key: 'dailyUsers', label: 'People using it a day', unit: 'users' },
  { key: 'requestsPerUser', label: 'Requests each makes a day', unit: 'requests' },
  { key: 'writePercent', label: 'Requests that change something', unit: 'in 100' },
  { key: 'peakFactor', label: 'Busiest moment, against the average', unit: 'times', step: 0.5 },
  { key: 'recordBytes', label: 'Size of one thing stored', unit: 'KB', per: 1000, step: 0.1 },
  { key: 'responseBytes', label: 'Size of one answer', unit: 'KB', per: 1000, step: 0.1 },
  { key: 'years', label: 'How long it is kept', unit: 'years', step: 0.5 },
  { key: 'copies', label: 'Copies of the data', unit: 'copies' },
]

const LISTS: { key: 'functional' | 'nonFunctional'; title: string; hint: string; add: string; suggest: string[] }[] = [
  {
    key: 'functional',
    title: 'What it must do',
    hint: 'A user can...',
    add: 'Add a feature: a user can...',
    suggest: ['A user can sign up and log in', 'A user can post something', 'A user can see a feed', 'A user can search', 'A user gets notified'],
  },
  {
    key: 'nonFunctional',
    title: 'How well it must do it',
    hint: 'How fast, how available, how consistent...',
    add: 'Add a quality: how fast, how available...',
    suggest: ['Answers in under 200 ms', 'Up 99.9% of the time', 'Reads may be a few seconds stale', 'No data is ever lost'],
  },
]

/** One requirement: a mono field that shows the figure as a person writes it, and reads back what is typed. */
function NeedInput({ field }: { field: (typeof NEED_FIELDS)[number] }) {
  const value = useCanvas((s) => s.design.needs[field.key])
  const [text, setText] = useState<string | null>(null)
  const commit = (raw: string) => {
    const v = field.read(raw)
    if (v !== undefined) useCanvas.getState().change((d) => ({ ...d, needs: { ...d.needs, [field.key]: v } as Needs }), `need-${field.key}`)
    setText(null)
  }
  return (
    <label className="req">
      <span>{field.label}</span>
      <input
        value={text ?? field.show(value)}
        aria-label={field.label}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value)
          if (e.key === 'Escape') setText(null)
        }}
      />
    </label>
  )
}

/** The selected part's slip (17): what it is; Settings (its name and product), Link, Remove. */
function SelectedSlip() {
  const part = useCanvas((s) => s.design.parts.find((p) => p.id === s.selected))
  const linking = useCanvas((s) => s.linking)
  const many = useCanvas((s) => s.design.parts.length > 1)
  const [settings, setSettings] = useState(false)
  const c = useCanvas.getState
  if (!part) return null
  return (
    <Slip title={`Selected: ${part.name}`}>
      <p className="hint design-about">{aboutPart(part)}</p>
      {settings && (
        <div className="design-settings">
          <label className="req">
            <span>Name</span>
            <input value={part.name} maxLength={40} aria-label="Name of the selected part" onChange={(e) => c().change((d) => ({ ...d, parts: d.parts.map((p) => (p.id === part.id ? { ...p, name: e.target.value.slice(0, 40) } : p)) }), `name-${part.id}`)} onBlur={(e) => c().rename(part.id, e.target.value)} />
          </label>
          <label className="req">
            <span>Product</span>
            <select value={part.tech ?? ''} aria-label="Product the selected part runs" onChange={(e) => c().change((d) => ({ ...d, parts: d.parts.map((p) => (p.id === part.id ? { ...p, tech: e.target.value || undefined } : p)) }))}>
              <option value="">None named</option>
              {Object.entries(TECH).map(([id, t]) => (
                <option key={id} value={id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="row-b">
        <Button size="s" pressed={settings} onClick={() => setSettings((on) => !on)}>
          <SlidersHorizontal className="ic is-s" aria-hidden />
          Settings
        </Button>
        <Button size="s" pressed={linking} disabled={!many} onClick={() => c().setLinking(!linking)} title="Link it to another part: click the other part next (L)">
          <Link2 className="ic is-s" aria-hidden />
          {linking ? 'Now click the other part' : 'Link'}
        </Button>
        <Button size="s" variant="danger" onClick={() => c().remove()} title="Take it away (Delete)">
          <Trash2 className="ic is-s" aria-hidden />
          Remove
        </Button>
      </div>
    </Slip>
  )
}

/**
 * A list of requirements in words: a numbered list, each line plain text until it is clicked to edit (an empty line
 * goes away), one row to add the next, and, until there are three, examples not used yet.
 */
function Lines({ list, bare }: { list: (typeof LISTS)[number]; bare?: boolean }) {
  const lines = useCanvas((s) => s.design[list.key])
  const c = useCanvas.getState
  const set = (items: string[]) => c().change((d) => ({ ...d, [list.key]: items }))
  const push = (value: string) => {
    const v = value.trim()
    if (!v || c().design[list.key].some((l) => l.trim().toLowerCase() === v.toLowerCase())) return false
    set([...c().design[list.key], v])
    return true
  }
  const unused = list.suggest.filter((t) => !lines.some((l) => l.trim().toLowerCase() === t.toLowerCase()))
  const add = (input: HTMLInputElement) => {
    if (push(input.value) || !input.value.trim()) input.value = ''
  }
  return (
    <div className="design-lines">
      {!bare && <span className="p-h">{list.title}</span>}
      <ol className="dl-list">
        {lines.map((line, i) => (
          <li key={i} className="dl-row">
            <span className="dl-n" aria-hidden>
              {i + 1}
            </span>
            <input
              className="dl-in"
              value={line}
              maxLength={300}
              aria-label={`${list.title}, line ${i + 1}`}
              onChange={(e) => c().change((d) => ({ ...d, [list.key]: d[list.key].map((l, j) => (j === i ? e.target.value : l)) }), `${list.key}-${i}`)}
              onBlur={(e) => !e.target.value.trim() && set(lines.filter((_, j) => j !== i))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.currentTarget.closest('.dl-list')?.querySelector<HTMLInputElement>('.dl-add input')?.focus()
              }}
            />
            <button type="button" className="ibtn dl-x" onClick={() => set(lines.filter((_, j) => j !== i))} aria-label={`Take away line ${i + 1}`} title="Take away">
              <X className="ic is-s" aria-hidden />
            </button>
          </li>
        ))}
        <li className="dl-row dl-add">
          <Plus className="ic is-s dl-n" aria-hidden />
          <input className="dl-in" placeholder={list.add} maxLength={300} aria-label={`Add to ${list.title}`} onKeyDown={(e) => e.key === 'Enter' && add(e.currentTarget)} onBlur={(e) => add(e.target)} />
        </li>
      </ol>
      {lines.length < 3 && unused.length > 0 && (
        <div className="dl-sug" aria-label="Examples">
          <span>{lines.length ? 'More ideas' : 'For example'}</span>
          {unused.map((t) => (
            <button key={t} type="button" className="dl-chip" onClick={() => push(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Sizing from users a day: today's back-of-the-envelope, worked out as it is typed. */
function FromUsers() {
  const sizing = useCanvas((s) => s.design.sizing)
  const c = useCanvas.getState
  return (
    <>
      <div className="reqs">
        {SIZING.map((f) => (
          <label key={f.key} className="req">
            <span>
              {f.label} <small>({f.unit})</small>
            </span>
            <input
              type="number"
              min={0}
              step={f.step ?? 1}
              value={Number((sizing[f.key] / (f.per ?? 1)).toPrecision(12))}
              onChange={(e) => c().change((d) => ({ ...d, sizing: { ...d.sizing, [f.key]: Math.max(0, Number(e.target.value) || 0) * (f.per ?? 1) } }), f.key)}
            />
          </label>
        ))}
      </div>
      <div className="kfacts is-1">
        {working(sizing).map((w) => (
          <div key={w.name}>
            <span>{w.name}</span>
            <b>{w.value}</b>
            <small className="hint">{w.how}</small>
          </div>
        ))}
      </div>
    </>
  )
}

/** A numbered step of the requirements: its number, its name and a short line on what goes in it. */
function Step({ n, title, hint, children }: { n: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="dstep" aria-labelledby={`dstep-${n}`}>
      <header className="dstep-h">
        <span className="dstep-n" aria-hidden>
          {n}
        </span>
        <span>
          <b id={`dstep-${n}`}>{title}</b>
          <small>{hint}</small>
        </span>
      </header>
      {children}
    </section>
  )
}

/**
 * The canvas's margin (17): the selected part's slip, then the requirements in the order
 * a design is worked through: 1 what it must do, 2 how big and how fast (with the sizing from users a day, folded),
 * 3 the estimates worked out from them, each with its sum.
 */
export function CanvasPanel() {
  const needs = useCanvas((s) => s.design.needs)
  // The margin may be drawn before the stage: the design is chosen by whichever comes first.
  useEffect(() => useCanvas.getState().open(), [])
  return (
    <>
      <div className="m-head">
        <span className="m-t">Requirements</span>
      </div>
      <div className="m-body design-body">
        <SelectedSlip />
        <Step n={1} title="What it must do" hint="The features, one per line">
          <Lines list={LISTS[0]} bare />
        </Step>
        <Step n={2} title="How big and how fast" hint="The numbers the design must handle">
          <div className="reqs">
            {NEED_FIELDS.map((f) => (
              <NeedInput key={f.key} field={f} />
            ))}
          </div>
          <Lines list={{ ...LISTS[1], title: 'Other qualities' }} />
          <details className="design-fold">
            <summary>Work the numbers out from users a day</summary>
            <FromUsers />
          </details>
        </Step>
        <Step n={3} title="Estimates" hint="Worked out from step 2, as you type">
          <div className="kfacts is-1 design-est">
            {needsEstimate(needs).map((e) => (
              <div key={e.name}>
                <span>{e.name}</span>
                <b>{e.value}</b>
                {e.how && <small>{e.how}</small>}
              </div>
            ))}
          </div>
        </Step>
      </div>
    </>
  )
}
