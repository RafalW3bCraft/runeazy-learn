import { Box, Cloud, Cog, Database, DoorOpen, Gauge, Globe, Layers, Monitor, MousePointer2, Radio, Server, Split, Workflow, Zap, type LucideIcon } from 'lucide-react'
import type { NodeType } from '@runeazy/learn-engine/types'
import { PALETTE } from '../../lib/design'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { Seg } from '../parts/Seg'
import { PART_DRAG, useCanvas } from './canvasStore'

/** The icon of a part with no product named. */
const ICON: Record<NodeType, LucideIcon> = { client: Monitor, dns: Globe, cdn: Radio, loadbalancer: Split, gateway: DoorOpen, ratelimiter: Gauge, server: Server, service: Box, worker: Cog, cache: Zap, database: Database, queue: Layers, cloud: Cloud }

/** The tool: Select, or Link (the next part clicked is linked to the selected one). */
export function ToolSeg() {
  const linking = useCanvas((s) => s.linking)
  return (
    <Seg<'select' | 'link'>
      small
      label="Tool"
      className="design-tool"
      value={linking ? 'link' : 'select'}
      onChange={(v) => useCanvas.getState().setLinking(v === 'link')}
      options={[
        {
          value: 'select',
          label: (
            <>
              <MousePointer2 className="ic is-s" aria-hidden />
              Select
            </>
          ),
        },
        {
          value: 'link',
          title: 'Link two parts (L)',
          label: (
            <>
              <Workflow className="ic is-s" aria-hidden />
              Link
            </>
          ),
        },
      ]}
    />
  )
}

/**
 * The strip of the canvas (17): the parts, each a card to drag onto the floor (or to click, which puts it where
 * the dashed box is), and the tool: Select or Link.
 */
export function PartsPalette() {
  const c = useCanvas.getState
  return (
    <>
      <div className="pal-h">
        <b>Parts</b>
        <span className="hint">drag onto the floor, or click to add</span>
      </div>
      <div className="palette design-palette">
        {PALETTE.map((p) => {
          const Icon = ICON[p.type]
          return (
            <button
              key={p.type}
              type="button"
              className="pcard"
              draggable
              title={`${p.about}. Drag it onto the floor, or click to put it where the dashed box is.`}
              onDragStart={(e) => {
                e.dataTransfer.setData(PART_DRAG, p.type)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => c().add(p.type)}
            >
              {p.tech ? <LogoTile tech={p.tech} name={p.name} size={20} /> : <Icon className="ic" aria-hidden />}
              <span>{p.name}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
