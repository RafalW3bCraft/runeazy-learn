import { ChevronDown, ClipboardCopy, Download, FolderOpen, Image, Link2, Pencil, Plus, Redo2, Share2, Undo2 } from 'lucide-react'
import { useRef } from 'react'
import { courseTopic } from '../../lib/course'
import { designCount, type DesignFrom } from '../../lib/design'
import { PATH, type PathStep } from '../../lib/path'
import { Button } from '../parts/Button'
import { IconButton } from '../parts/IconButton'
import { useMenu } from '../parts/useMenu'
import { useCanvas } from './canvasStore'
import { ToolSeg } from './PartsPalette'
import { copyLink, copyText, openFile, savePicture, saveFile } from './exports'

/** Where a design was started from, in words: "Caching, Sandbox". */
export function fromWords(from: DesignFrom | undefined): string | undefined {
  const topic = courseTopic(from?.lessonId)
  if (!topic || !from) return undefined
  const step = from.step === 'sandbox' ? 'Sandbox' : (PATH[from.step as PathStep]?.label ?? '')
  return step ? `${topic.title}, ${step}` : topic.title
}

const SHARE = [
  { label: 'Copy link', about: 'Anyone with it opens this design', Icon: Link2, on: () => void copyLink() },
  { label: 'Save picture', about: 'A PNG of the drawing', Icon: Image, on: savePicture },
  { label: 'Copy as text', about: 'Requirements, estimates and parts', Icon: ClipboardCopy, on: () => void copyText() },
  { label: 'Download file', about: 'A .json file that opens here again', Icon: Download, on: saveFile },
]

/** One menu for every way to take the design away: a link, a picture, text, a file. */
function ShareMenu() {
  const { open, setOpen, box } = useMenu()
  return (
    <div className="menu-anchor" ref={box}>
      <Button size="s" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Share2 className="ic is-s" aria-hidden />
        Share
        <ChevronDown className="ic is-s" aria-hidden />
      </Button>
      {open && (
        <div className="menu design-share" role="menu" aria-label="Share this design">
          {SHARE.map(({ label, about, Icon, on }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              className="menu-i"
              onClick={() => {
                on()
                setOpen(false)
              }}
            >
              <Icon className="ic is-s" aria-hidden />
              <span>
                {label}
                <small>{about}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The canvas's toolbar, in the lane's place (17). Left: the design's name, then Undo and Redo.
 * Middle: what just happened, or where the design was started from. Right: New, Open, and Share (a link, a
 * picture, text, a file).
 */
export function CanvasToolbar() {
  const title = useCanvas((s) => s.design.title)
  const from = useCanvas((s) => s.design.from)
  const canUndo = useCanvas((s) => s.past.length > 0)
  const canRedo = useCanvas((s) => s.future.length > 0)
  const note = useCanvas((s) => s.note)
  const count = useCanvas((s) => designCount(s.design))
  const opener = useRef<HTMLInputElement>(null)
  const c = useCanvas.getState
  const started = fromWords(from)
  return (
    <>
      {/* Keep the design name next to its rename control. */}
      <label className="topic-id design-crumb">
        <input
          className="design-name"
          value={title}
          maxLength={80}
          size={Math.max(8, Math.min(title.length + 1, 40))}
          aria-label="Name of the design"
          title="Click to rename"
          onChange={(e) => c().change((d) => ({ ...d, title: e.target.value }), 'title')}
          onBlur={(e) => !e.target.value.trim() && c().change((d) => ({ ...d, title: 'Untitled design' }))}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
        />
        <Pencil className="ic is-s design-name-pen" aria-hidden />
      </label>
      <div className="design-history" role="group" aria-label="History">
        <IconButton label="Undo (Cmd or Ctrl Z)" onClick={() => c().undo()} disabled={!canUndo}>
          <Undo2 className="ic is-s" aria-hidden />
        </IconButton>
        <IconButton label="Redo (Shift Cmd Z, or Ctrl Y)" onClick={() => c().redo()} disabled={!canRedo}>
          <Redo2 className="ic is-s" aria-hidden />
        </IconButton>
      </div>
      <ToolSeg />
      <span className="hint design-from" role="status">
        {note || [count, started ? `started from ${started}` : '', 'saved in this browser'].filter(Boolean).join(' · ')}
      </span>
      <div className="design-file" role="group" aria-label="Designs">
        <Button size="s" variant="quiet" onClick={() => c().startNew()} title="Start an empty design (Undo brings this one back)">
          <Plus className="ic is-s" aria-hidden />
          New
        </Button>
        <Button size="s" variant="quiet" onClick={() => opener.current?.click()} title="Open a design file">
          <FolderOpen className="ic is-s" aria-hidden />
          Open
        </Button>
        <input ref={opener} type="file" accept=".json,application/json" hidden onChange={(e) => (void openFile(e.target.files?.[0]), (e.target.value = ''))} />
        <ShareMenu />
      </div>
    </>
  )
}
