import { cameraBridge } from '@runeazy/learn-engine/FitCamera'
import { designAsText, designCount, designLink, needsEstimate } from '../../lib/design'
import { openDesign, sceneBridge, useCanvas } from './canvasStore'

/** Ways to take a design away: a picture, a link, text, a file; and to open a file again. Each says what it did. */

const fileName = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design'

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** A colour of the sheet on show (tokens.css), for drawing on a picture. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** The design as a picture: the 3D as it is on screen, the names where they stand, its title and its requirements. */
export function savePicture() {
  const { design, say } = useCanvas.getState()
  const shot = sceneBridge.picture?.()
  if (!shot) return
  const out = document.createElement('canvas')
  out.width = shot.canvas.width
  out.height = shot.canvas.height
  const g = out.getContext('2d')
  if (!g) return
  const k = out.width / shot.canvas.getBoundingClientRect().width
  const sans = token('--f-sans') || 'sans-serif'
  g.fillStyle = token('--paper-0')
  g.fillRect(0, 0, out.width, out.height)
  g.drawImage(shot.canvas, 0, 0)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `600 ${14 * k}px ${sans}`
  for (const n of shot.names) {
    const w = g.measureText(n.text).width + 16 * k
    g.fillStyle = token('--paper-2')
    g.fillRect(n.x - w / 2, n.y - 12 * k, w, 24 * k)
    g.strokeStyle = token('--line')
    g.lineWidth = k
    g.strokeRect(n.x - w / 2, n.y - 12 * k, w, 24 * k)
    g.fillStyle = token('--ink')
    g.fillText(n.text, n.x, n.y)
  }
  g.textAlign = 'left'
  g.fillStyle = token('--ink')
  g.font = `600 ${22 * k}px ${sans}`
  g.fillText(design.title, 24 * k, 34 * k)
  g.fillStyle = token('--ink-2')
  g.font = `400 ${14 * k}px ${sans}`
  const [db, memory] = needsEstimate(design.needs)
  g.fillText(`${designCount(design)} · ${db.name}: ${db.value} · ${memory.name}: ${memory.value}`, 24 * k, 60 * k)
  out.toBlob((blob) => blob && download(`${fileName(design.title)}.png`, blob), 'image/png')
  say('Picture saved')
}

/** A link that opens this design, copied (or shown, where the clipboard is not allowed). */
export async function copyLink() {
  const { design, say } = useCanvas.getState()
  const link = designLink(design, location.origin)
  try {
    await navigator.clipboard.writeText(link)
    say('Link copied: it opens this design')
  } catch {
    window.prompt('A link to this design', link)
  }
}

/** The requirements, the estimates, the parts and the links as text. */
export async function copyText() {
  const { design, say } = useCanvas.getState()
  const text = designAsText(design)
  try {
    await navigator.clipboard.writeText(text)
    say('Copied as text')
  } catch {
    download(`${fileName(design.title)}.md`, new Blob([text], { type: 'text/markdown' }))
    say('Saved as text')
  }
}

/** A file that opens here again. */
export function saveFile() {
  const { design, say } = useCanvas.getState()
  download(`${fileName(design.title)}.design.json`, new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' }))
  say('File saved')
}

/** A design file opened: one step for Undo. */
export async function openFile(file: File | undefined) {
  const { say } = useCanvas.getState()
  if (!file) return
  try {
    if (!openDesign(JSON.parse(await file.text()))) return say('That file is not a design')
    setTimeout(() => cameraBridge.fit(), 60)
    say('Opened. Undo brings the last one back.')
  } catch {
    say('That file could not be read')
  }
}
