import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Multi-part AOF: the manifest, BASE, INCR and HISTORY files, a rewrite, a power cut and the restart that follows ──
//
// Valkey docs, Persistence (valkey.io/topics/persistence): Valkey uses a multi part AOF: one base file at most, an RDB
// or AOF format snapshot made when the AOF is rewritten, and incremental files with the changes since; all in a separate
// directory, tracked by a manifest. When a rewrite is scheduled the parent opens a new incremental file, the child writes
// a new base in a temporary file, and when it is done the parent builds a temp manifest and swaps it in atomically, then
// cleans up the old base and unused incremental files. If the rewrite fails, the old files plus the newly opened one are
// the complete dataset. Failed rewrites are retried at a slower and slower rate. A truncated last command is discarded
// on load "because aof-load-truncated is enabled".
// valkey.conf (9.2.2): appendfilename "appendonly.aof", appenddirname "appendonlydir", names such as
// appendonly.aof.1.base.rdb, appendonly.aof.1.incr.aof and appendonly.aof.manifest; aof-load-truncated yes;
// aof-use-rdb-preamble yes; auto-aof-rewrite-percentage 100; auto-aof-rewrite-min-size 64mb.
// Source, valkey-io/valkey 9.2.2 src/aof.c: manifest lines "file <name> seq <n> type <b|h|i>", base first, then history,
// then incr; writeAofManifestFile writes temp-appendonly.aof.manifest, fsyncs it, rename()s it over the manifest and
// fsyncs the directory; openNewIncrAofForAppend opens the next INCR file and persists the manifest before the fork;
// the child writes temp-rewriteaof-bg-<pid>.aof (in the working directory, not in appenddirname); on success
// backgroundRewriteDoneHandler renames it to the next BASE name, marks the old BASE and every INCR but the open one as
// HISTORY, persists the manifest, then aofDelHistoryFiles unlinks the history files in the background and persists the
// manifest again (the server also calls it at start, in server.c); loadAppendOnlyFiles loads the BASE then each INCR in
// manifest order, never HISTORY, fails if a listed file is missing, and accepts a truncated file only if it is the last
// one ("Fatal error: the truncated file is not the last file"); aofRewriteLimited delays the next automatic rewrite after
// AOF_REWRITE_LIMIT_THRESHOLD (3) consecutive failures by 1, 2, 4 ... minutes, at most 60; BGREWRITEAOF is not limited,
// and a successful rewrite resets the count.
// Redis PR #9788 (Redis 7.0), which Valkey inherited from its Redis 7.2.4 fork: the AOF rewrite buffer was removed.
//
// The story: the server starts with appendonly.aof.1.base.rdb and appendonly.aof.1.incr.aof. Some automatic rewrites
// may have failed before (each one left the INCR file it opened); this one opens the next INCR file and forks. The
// power is cut while the child writes the base, or just after the manifest swap, or not at all.
// Simplifications, all this example's: a power cut always tears the last write in the INCR file being appended to, and
// everything before it reached the disk (how much a power cut can lose depends on appendfsync, lesson 312); a failed
// rewrite fails before the child's temp file is renamed, so it only leaves its INCR file; the INCR files of failed
// rewrites are counted, not sized; without a power cut the server is shut down cleanly after the cleanup; the RDB
// snapshot, COW memory and the size rule that triggers a rewrite are not modelled.

export type VkmaofCut = 'none' | 'child' | 'swap'
export interface VkmaofSetup { cut: VkmaofCut; fails: number; truncated: boolean }

export const VKMAOF_THRESHOLD = 3
export const VKMAOF_MAX_DELAY_MIN = 60

const NAME = 'appendonly.aof'
export const vkmaofBase = (seq: number) => `${NAME}.${seq}.base.rdb`
export const vkmaofIncr = (seq: number) => `${NAME}.${seq}.incr.aof`

export function vkmaofParams(params: Params): VkmaofSetup {
  const c = String(p(params, 'cut', 'none'))
  return {
    cut: (c === 'child' || c === 'swap' ? c : 'none') as VkmaofCut,
    fails: Math.max(0, Math.round(Number(p(params, 'fails', 0)))),
    truncated: Boolean(p(params, 'truncated', true)),
  }
}

/** The delay aofRewriteLimited puts before the next automatic rewrite after `fails` consecutive failures. */
export function vkmaofDelay(fails: number) {
  if (fails < VKMAOF_THRESHOLD) return 0
  return Math.min(VKMAOF_MAX_DELAY_MIN, 2 ** (fails - VKMAOF_THRESHOLD))
}

export function vkmaofOutcome(s: VkmaofSetup) {
  // Before the rewrite: BASE 1 and INCR 1, plus one INCR file per failed rewrite.
  const incrBefore = s.fails + 1
  // This rewrite opens the next INCR file and lists it in the manifest before it forks.
  const open = incrBefore + 1
  const during = { base: 1, incr: open, history: 0 }
  let manifest: { base: number; incr: number; history: number }
  let filesInDir: number
  if (s.cut === 'child') {
    // The swap never happened: the manifest still names BASE 1 and every INCR file.
    manifest = during
    filesInDir = 1 + 1 + open
  } else if (s.cut === 'swap') {
    // New manifest: BASE 2, the old BASE and the closed INCR files as HISTORY, the open INCR file. Not yet deleted.
    manifest = { base: 2, incr: 1, history: 1 + incrBefore }
    filesInDir = 1 + 1 + 1 + incrBefore + 1
  } else {
    // Swapped and cleaned up: the manifest, BASE 2 and the INCR file still being appended to.
    manifest = { base: 2, incr: 1, history: 0 }
    filesInDir = 3
  }
  const torn = s.cut !== 'none'
  const starts = !torn || s.truncated
  const listed = 1 + manifest.incr
  const loaded = starts ? listed : 0
  // At start the server deletes HISTORY files; a failed start changes nothing.
  const filesAfter = starts ? filesInDir - manifest.history : filesInDir
  const baseFile = vkmaofBase(manifest.base)
  const lastFile = vkmaofIncr(open)
  return {
    ...s,
    incrBefore,
    open,
    openFile: lastFile,
    during,
    manifest,
    filesInDir,
    incrListed: manifest.incr,
    history: manifest.history,
    listed,
    loaded,
    starts,
    torn,
    filesAfter,
    baseFile,
    lastFile,
    newBase: s.cut === 'child' ? null : vkmaofBase(2),
    orphan: s.cut === 'child',
    delay: vkmaofDelay(s.fails),
    limited: s.fails >= VKMAOF_THRESHOLD,
  }
}

const cutName: Record<VkmaofCut, string> = {
  none: 'no power cut',
  child: 'a power cut while the child writes the base',
  swap: 'a power cut just after the manifest swap',
}

/** The manifest's lines, in the order aof.c writes them: BASE, then HISTORY, then INCR. */
export function vkmaofManifest(s: VkmaofSetup, phase: 'during' | 'after') {
  const o = vkmaofOutcome(s)
  const lines: string[] = []
  if (phase === 'during' || s.cut === 'child') {
    lines.push(`file ${vkmaofBase(1)} seq 1 type b`)
    for (let i = 1; i <= o.open; i++) lines.push(`file ${vkmaofIncr(i)} seq ${i} type i`)
    return lines
  }
  lines.push(`file ${vkmaofBase(2)} seq 2 type b`)
  if (s.cut === 'swap') {
    // Each file turned HISTORY is added at the head of the list: the old BASE first, then the INCR files from the
    // newest closed one back to INCR 1, so INCR 1 ends up first and the old BASE last.
    for (let i = 1; i <= o.incrBefore; i++) lines.push(`file ${vkmaofIncr(i)} seq ${i} type h`)
    lines.push(`file ${vkmaofBase(1)} seq 1 type h`)
  }
  lines.push(`file ${vkmaofIncr(o.open)} seq ${o.open} type i`)
  return lines
}

type Step = (ctx: SimContext) => void

function vkmaofSteps(s: VkmaofSetup): Step[] {
  const o = vkmaofOutcome(s)
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag: 'SET cart:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['parent', 'dir'], color: COLORS.sync, tag: `append: ${o.incrBefore}.incr.aof`, delay: 0.3 })
    ctx.log('parent', `appending writes to ${vkmaofIncr(o.incrBefore)}; the manifest lists BASE 1 and ${o.incrBefore} INCR file${o.incrBefore > 1 ? 's' : ''}`, 'info')
    if (s.fails > 0) ctx.log('parent', `${s.fails} automatic rewrite${s.fails > 1 ? 's' : ''} failed before; each left the INCR file it opened`, 'warn')
  }
  const start: Step = (ctx) => {
    if (o.limited) ctx.log('parent', `Background AOF rewrite has repeatedly failed and triggered the limit, will retry in ${o.delay} minutes`, 'warn')
    ctx.emit({ hops: ['parent', 'dir'], color: COLORS.sync, tag: `open ${o.open}.incr.aof, manifest` })
    ctx.emit({ hops: ['parent', 'child'], color: COLORS.sync, tag: 'fork()', delay: 0.4 })
    ctx.log('parent', `Creating AOF incr file ${o.openFile} on background rewrite`, 'info')
    ctx.log('dir', 'temp-appendonly.aof.manifest written, fsynced and renamed over appendonly.aof.manifest', 'info')
    ctx.log('parent', 'Background append only file rewriting started by pid 4242', 'info')
  }
  const child: Step = (ctx) => {
    ctx.emit({ hops: ['child', 'dir'], color: COLORS.sync, tag: 'temp-rewriteaof-bg-4242.aof' })
    ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag: 'SET cart:43', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.2 })
    ctx.emit({ hops: ['parent', 'dir'], color: COLORS.sync, tag: `append: ${o.open}.incr.aof`, delay: 0.5 })
    ctx.log('child', 'writing the dataset as RDB to temp-rewriteaof-bg-4242.aof; no rewrite buffer in the parent', 'info')
    if (s.cut === 'child') {
      ctx.emit({ hops: ['parent', 'dir'], color: COLORS.request, tag: 'SET cart:44, half written', dropAt: 1, dropTag: 'power cut', delay: 0.8 })
      ctx.log('dir', `power cut: the last write in ${o.openFile} is torn; the manifest still names BASE 1`, 'err')
    }
  }
  const swap: Step = (ctx) => {
    if (s.cut === 'child') {
      ctx.emit({ hops: ['child', 'dir'], color: COLORS.request, tag: 'rename to 2.base.rdb', dropAt: 1, dropTag: 'never happened' })
      ctx.log('child', 'the temp base was never renamed; no manifest names it', 'warn')
      return
    }
    ctx.emit({ hops: ['child', 'parent'], color: COLORS.hit, tag: 'exit 0' })
    ctx.emit({ hops: ['parent', 'dir'], color: COLORS.sync, tag: 'rename, new manifest', delay: 0.4 })
    ctx.log('parent', `Successfully renamed the temporary AOF base file temp-rewriteaof-bg-4242.aof into ${vkmaofBase(2)}`, 'ok')
    ctx.log('dir', `manifest swapped: BASE 2, ${1 + o.incrBefore} HISTORY, INCR ${o.open}`, 'ok')
    if (s.cut === 'swap') {
      ctx.emit({ hops: ['parent', 'dir'], color: COLORS.request, tag: 'SET cart:44, half written', dropAt: 1, dropTag: 'power cut', delay: 0.8 })
      ctx.log('dir', `power cut before the history files are deleted; the last write in ${o.openFile} is torn`, 'err')
    }
  }
  const cleanup: Step = (ctx) => {
    if (s.cut === 'none') {
      ctx.emit({ hops: ['parent', 'dir'], color: COLORS.sync, tag: 'unlink history, manifest' })
      ctx.log('parent', `Removing the history file ${vkmaofBase(1)} in the background`, 'info')
      ctx.log('parent', 'Background AOF rewrite finished successfully', 'ok')
    }
    ctx.emit({ hops: ['dir', 'restart'], color: COLORS.request, tag: 'read appendonly.aof.manifest', delay: 0.4 })
    ctx.log('restart', s.cut === 'none' ? 'clean shutdown, then a restart' : 'the power is back: a restart', 'info')
    ctx.log('restart', `the manifest lists ${o.listed} file${o.listed > 1 ? 's' : ''} to load: ${o.baseFile}, then ${o.incrListed} INCR`, 'info')
  }
  const load: Step = (ctx) => {
    if (!o.starts) {
      ctx.emit({ hops: ['dir', 'restart'], color: COLORS.request, tag: `${o.open}.incr.aof: short read`, dropAt: 1, dropTag: 'exit' })
      ctx.log('restart', `Unexpected end of file reading the append only file ${o.lastFile}. You can: 1) Make a backup of your AOF file, then use ./valkey-check-aof --fix <filename.manifest>.`, 'err')
      ctx.log('restart', 'the server exits; set aof-load-truncated yes or run valkey-check-aof --fix', 'err')
      return
    }
    ctx.emit({ hops: ['dir', 'restart'], color: COLORS.hit, tag: o.manifest.base === 2 ? '2.base.rdb' : '1.base.rdb' })
    ctx.emit({ hops: ['dir', 'restart'], color: COLORS.hit, tag: `${o.incrListed} INCR file${o.incrListed > 1 ? 's' : ''}`, delay: 0.4 })
    ctx.log('restart', `DB loaded from base file ${o.baseFile}`, 'ok')
    if (o.torn) {
      ctx.log('restart', `!!! Warning: short read while loading the AOF file ${o.lastFile}!!!`, 'warn')
      ctx.log('restart', `AOF ${o.lastFile} loaded anyway because aof-load-truncated is enabled`, 'warn')
    }
    if (o.history) ctx.log('restart', `${o.history} HISTORY files skipped, then removed at start`, 'info')
    if (o.orphan) ctx.log('restart', 'temp-rewriteaof-bg-4242.aof is not in the manifest: never read', 'info')
    ctx.log('restart', `${o.loaded} files loaded; appending continues in ${o.lastFile}`, 'ok')
  }
  return [write, start, child, swap, cleanup, load, () => {}]
}

/** One step of the rewrite, the power cut and the restart per cycle, then a pause before it repeats. */
export function vkmaofCycle(round: number, ctx: SimContext) {
  const steps = vkmaofSteps(vkmaofParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkmaofStats(ctx: SimContext): Stat[] {
  const s = vkmaofParams(ctx.params)
  const o = vkmaofOutcome(s)
  const m = o.manifest
  const lists = `BASE ${m.base}${m.history ? `, ${m.history} history` : ''}, ${m.incr} INCR`
  return [
    { node: 'app', label: 'Torn last write', value: !o.torn ? 'none: clean shutdown' : o.starts ? 'dropped on load' : 'stops the restart', tone: !o.torn ? 'good' : o.starts ? 'neutral' : 'bad' },
    { node: 'parent', label: 'Appends go to', value: o.openFile },
    { node: 'parent', label: 'Rewrite buffer', value: 'none: a new INCR file' , tone: 'good' },
    { node: 'parent', label: 'Retry delay', value: `${o.delay} min`, num: o.delay, tone: o.limited ? 'bad' : 'neutral' },
    { node: 'child', label: 'Child writes', value: 'temp-rewriteaof-bg-<pid>.aof' },
    { node: 'child', label: 'New base file', value: o.newBase ?? 'never renamed', tone: o.newBase ? 'good' : 'bad' },
    { node: 'dir', label: 'Files in appendonlydir', value: String(o.filesInDir), num: o.filesInDir },
    { node: 'dir', label: 'INCR files in manifest', value: String(o.incrListed), num: o.incrListed, tone: o.incrListed > 2 ? 'bad' : 'neutral' },
    { node: 'dir', label: 'History files', value: String(o.history), num: o.history },
    { node: 'dir', label: 'Manifest lists', value: lists },
    o.starts
      ? { node: 'restart', label: 'Files loaded on restart', value: String(o.loaded), num: o.loaded, tone: 'good' }
      : { node: 'restart', label: 'Files loaded on restart', value: '0: the server exits', num: 0, tone: 'bad', failure: 'Unexpected end of file reading the append only file' },
    { node: 'restart', label: 'Restart', value: !o.starts ? 'exits: short read' : o.torn ? 'up, last file truncated' : 'up', tone: o.starts ? 'good' : 'bad' },
    { node: 'restart', label: 'Files after restart', value: String(o.filesAfter), num: o.filesAfter },
  ]
}

export function vkmaofConfig(ctx: SimContext): ConfigFile[] {
  const s = vkmaofParams(ctx.params)
  const o = vkmaofOutcome(s)
  return [{
    node: 'parent',
    path: 'valkey.conf',
    text: [
      'appendonly yes',
      'appendfilename "appendonly.aof"',
      'appenddirname "appendonlydir"',
      'appendfsync everysec',
      'auto-aof-rewrite-percentage 100',
      'auto-aof-rewrite-min-size 64mb',
      `aof-load-truncated ${s.truncated ? 'yes' : 'no'}`,
      'aof-use-rdb-preamble yes',
    ].join('\n'),
  }, {
    node: 'dir',
    path: 'appendonlydir/appendonly.aof.manifest (during the rewrite)',
    text: vkmaofManifest(s, 'during').join('\n'),
  }, {
    node: 'restart',
    path: 'appendonlydir/appendonly.aof.manifest (at the restart)',
    text: vkmaofManifest(s, 'after').join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `failed rewrites before this one: ${s.fails}${o.limited ? `, so it waited ${o.delay} min` : ''}`,
      `this rewrite opens ${o.openFile}`,
      `fault: ${cutName[s.cut]}`,
      o.torn ? `the cut tears the last write in ${o.lastFile}` : 'no torn write',
    ].join('\n'),
  }]
}
