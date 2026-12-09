import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The executor's nodes: a hybrid hash join that splits into batches, and a sort that goes to disk ──
//
// PostgreSQL 19 docs 51.6 Executor: the executor processes the plan tree as a demand-pull pipeline; each call of a
// node delivers one more row or reports that it is done; a Sort node calls its child until the input is exhausted
// before it can return its first row. 19.4 Resource Consumption: work_mem (default 4MB) is the base limit of one
// sort or hash operation before it writes temporary files; a hash table may use work_mem x hash_mem_multiplier
// (default 2.0; it was 1.0 before PostgreSQL 15, release notes 15); temp_file_limit (default -1, no limit) caps a
// process's temporary files. 19.8 log_temp_files (default -1) logs each temporary file and its size when deleted.
// 14.1 Using EXPLAIN: a Sort shows "Sort Method" (in memory or on disk) and a Hash shows Buckets and Batches; with
// more than one batch disk space is used but not shown. 27.2 pg_stat_database counts temp_files and temp_bytes.
// REL_19_STABLE source: nodeHash.c ExecChooseHashTableSize and get_hash_memory_limit, hashjoin.h, htup_details.h,
// nodeHashjoin.c (hybrid hash join; batches are a power of two; ExecHashJoinSaveTuple writes the 4-byte hash value
// and the minimal tuple to a batch file), tuplesort.c (sort in memory while the input fits in workMem; otherwise
// sorted runs on temporary tapes and a merge; method names quicksort and external merge), explain.c (output format).
//
// The query: SELECT ... FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.total. Plan: Sort over a
// Hash Join; the Hash Join pulls 500,000 orders from a Seq Scan (outer side) and builds its Hash from the customers
// (inner side). The batch count follows ExecChooseHashTableSize with skew optimization off (no MCV statistics on
// the outer key) and a serial, non-parallel plan: a customer row takes 16 bytes of HJTUPLE_OVERHEAD + 16 of minimal
// tuple header + 96 of data = 128 bytes; buckets are 8-byte pointers, NTUP_PER_BUCKET = 1, both counts powers of 2.
// Simplifications, all this example's: the planner's row estimate is exact, so the batch count chosen at plan time
// is the one used (the runtime doubling the executor does when a batch outgrows memory is described, not
// modelled); hash values spread rows evenly over batches; a row in a batch file is 116 bytes for a customer and 64
// for an order; a sorted row takes 128 bytes in memory (24-byte SortTuple + 104-byte tuple) and 104 on disk;
// tuplesort's exact memory accounting, run count and merge passes are reduced to "fits in work_mem or not";
// temp files are counted as one per batch file side and one for the sort's tape set; the hash's peak memory is
// the rows of one batch plus the bucket array.

export interface PgexecSetup { workMem: number; hashMult: number; rows: number }

export const PGEXEC_ORDERS = 500_000
/** HJTUPLE_OVERHEAD 16 + MAXALIGN(SizeofMinimalTupleHeader) 16 + MAXALIGN(96) */
export const PGEXEC_TUPSIZE = 128
const BLCKSZ = 8192
const MB = 1_048_576
const CUST_FILE_ROW = 116
const ORDER_FILE_ROW = 64
const SORT_MEM_ROW = 128
const SORT_DISK_ROW = 104

export function pgexecParams(params: Params): PgexecSetup {
  return {
    workMem: Number(p(params, 'workMem', '4')),
    hashMult: Number(p(params, 'hashMult', 2)),
    rows: Number(p(params, 'rows', 100)),
  }
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)))
const prevPow2 = (n: number) => 2 ** Math.floor(Math.log2(Math.max(1, n)))
const mb1 = (bytes: number) => Math.round((bytes / MB) * 10) / 10

/** ExecChooseHashTableSize (nodeHash.c), serial, no skew buckets. */
export function pgexecHashSize(ntuples: number, limitBytes: number) {
  const inner = ntuples * PGEXEC_TUPSIZE
  const maxPointers = prevPow2(Math.floor(limitBytes / 8))
  let nbuckets = nextPow2(Math.max(Math.min(ntuples, maxPointers), 1024))
  const single = inner + nbuckets * 8
  let nbatch = 1
  let space = limitBytes
  if (single > limitBytes) {
    const bucketSize = PGEXEC_TUPSIZE + 8
    nbuckets = Math.min(nextPow2(Math.floor(limitBytes / bucketSize)), maxPointers)
    const bucketBytes = nbuckets * 8
    nbatch = nextPow2(Math.max(2, Math.ceil(inner / (limitBytes - bucketBytes))))
  }
  // walk back while halving nbatch would lower hash table + batch file buffers (never for these sizes)
  while (nbatch > 1 && !(nbatch < space / BLCKSZ)) {
    nbuckets *= 2
    space *= 2
    nbatch /= 2
  }
  return { inner, single, nbatch, nbuckets, peak: inner / nbatch + nbuckets * 8 }
}

export function pgexecOutcome(s: PgexecSetup) {
  const n = s.rows * 1000
  const limit = s.workMem * s.hashMult * 1024 * 1024
  const h = pgexecHashSize(n, limit)
  const spillFrac = (h.nbatch - 1) / h.nbatch
  const hashTempBytes = h.nbatch > 1 ? (n * CUST_FILE_ROW + PGEXEC_ORDERS * ORDER_FILE_ROW) * spillFrac : 0
  const hashFiles = h.nbatch > 1 ? 2 * (h.nbatch - 1) : 0
  const sortNeedBytes = PGEXEC_ORDERS * SORT_MEM_ROW
  const workBytes = s.workMem * MB
  const external = sortNeedBytes > workBytes
  const sortDiskBytes = external ? PGEXEC_ORDERS * SORT_DISK_ROW : 0
  const sortMemBytes = external ? workBytes : sortNeedBytes
  const tempBytes = hashTempBytes + sortDiskBytes
  return {
    rows: n,
    batches: h.nbatch,
    buckets: h.nbuckets,
    hashLimit: mb1(limit),
    hashNeed: mb1(h.single),
    hashPeak: mb1(h.peak),
    hashPeakKb: Math.ceil(h.peak / 1024),
    hashTemp: mb1(hashTempBytes),
    hashFiles,
    sortMethod: external ? 'external merge' : 'quicksort',
    external,
    sortNeed: mb1(sortNeedBytes),
    sortDisk: mb1(sortDiskBytes),
    sortKb: Math.ceil((external ? sortDiskBytes : sortNeedBytes) / 1024),
    runs: external ? Math.ceil(sortNeedBytes / workBytes) : 0,
    sortMem: mb1(sortMemBytes),
    temp: mb1(tempBytes),
    tempFiles: hashFiles + (external ? 1 : 0),
    peak: mb1(h.peak + sortMemBytes),
  }
}

type Step = (ctx: SimContext) => void

function pgexecSteps(s: PgexecSetup): Step[] {
  const o = pgexecOutcome(s)
  const kRows = `${s.rows}k`
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'sort'], color: COLORS.request, tag: 'ExecProcNode(Sort)' })
      ctx.emit({ hops: ['sort', 'hashjoin'], color: COLORS.request, tag: 'next row?', delay: 0.4 })
      ctx.emit({ hops: ['hashjoin', 'hash'], color: COLORS.request, tag: 'build the hash', delay: 0.8 })
      ctx.log('app', 'SELECT ... FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.total;', 'info')
      ctx.log('sort', 'Sort asks the Hash Join for rows; it cannot return one before it has them all', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['hash', 'hashjoin'], color: o.batches > 1 ? COLORS.miss : COLORS.hit, tag: `${kRows} customers, ${o.batches} batch${o.batches > 1 ? 'es' : ''}` })
      if (o.batches > 1) ctx.emit({ hops: ['hash', 'temp'], color: COLORS.miss, tag: `batches 1-${o.batches - 1} to files`, delay: 0.4 })
      ctx.log('hash', `hash table needs ${o.hashNeed} MB; limit work_mem x hash_mem_multiplier = ${o.hashLimit} MB`, o.batches > 1 ? 'warn' : 'ok')
      ctx.log('hash', o.batches > 1
        ? `${o.batches} batches: batch 0 stays in memory, rows of the other ${o.batches - 1} go to inner batch files`
        : 'one batch: every customer row stays in memory', o.batches > 1 ? 'warn' : 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['hashjoin', 'sort'], color: COLORS.hit, tag: 'joined rows' })
      if (o.batches > 1) ctx.emit({ hops: ['hashjoin', 'temp'], color: COLORS.miss, tag: 'outer rows to files', delay: 0.3 })
      ctx.log('hashjoin', o.batches > 1
        ? `500k orders probed: those hashing to batch 0 join now, the rest wait in ${o.batches - 1} outer batch files`
        : '500k orders probed against the in-memory hash table', o.batches > 1 ? 'warn' : 'ok')
      if (o.batches > 1) ctx.log('hashjoin', `batches 1 to ${o.batches - 1}: each reloads its inner file and reads its outer file; ${o.hashTemp} MB written`, 'info')
    },
    (ctx) => {
      if (o.external) {
        ctx.emit({ hops: ['sort', 'temp'], color: COLORS.miss, tag: `about ${o.runs} sorted runs` })
        ctx.log('sort', `500k rows need ${o.sortNeed} MB > work_mem ${s.workMem} MB: sorted runs written, then merged`, 'warn')
      } else {
        ctx.emit({ hops: ['hashjoin', 'sort'], color: COLORS.hit, tag: 'all rows held in memory' })
        ctx.log('sort', `500k rows need ${o.sortNeed} MB <= work_mem ${s.workMem} MB: quicksort in memory`, 'ok')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['sort', 'app'], color: COLORS.hit, tag: 'first row, in order' })
      if (o.tempFiles) ctx.log('temp', `log_temp_files = 0: ${o.tempFiles} lines "LOG:  temporary file: path ..., size ...", ${o.temp} MB in all`, 'warn')
      else ctx.log('temp', 'no temporary files: nothing for log_temp_files to report', 'ok')
      ctx.log('app', `peak memory of the Sort and the Hash: ${o.peak} MB`, 'info')
    },
    () => {},
  ]
}

/** One stage of the query per cycle: pull, build, probe, sort, return; then a pause. */
export function pgexecCycle(round: number, ctx: SimContext) {
  const steps = pgexecSteps(pgexecParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgexecStats(ctx: SimContext): Stat[] {
  const s = pgexecParams(ctx.params)
  const o = pgexecOutcome(s)
  return [
    { node: 'hashjoin', label: 'Hash Batches', value: String(o.batches), num: o.batches, tone: o.batches > 1 ? 'bad' : 'good' },
    { node: 'hashjoin', label: 'Hash join spilled', value: `${o.hashTemp} MB`, num: o.hashTemp },
    { node: 'sort', label: 'Sort Method', value: o.sortMethod, tone: o.external ? 'bad' : 'good' },
    { node: 'sort', label: 'Sort spilled', value: `${o.sortDisk} MB`, num: o.sortDisk },
    { node: 'hash', label: 'Hash memory limit', value: `${o.hashLimit} MB`, num: o.hashLimit },
    { node: 'hash', label: 'Hash table needed', value: `${o.hashNeed} MB`, num: o.hashNeed },
    { node: 'temp', label: 'Temp written', value: `${o.temp} MB`, num: o.temp, tone: o.temp ? 'bad' : 'good' },
    { node: 'temp', label: 'Temp files', value: String(o.tempFiles), num: o.tempFiles },
    { node: 'app', label: 'Query memory, peak', value: `${o.peak} MB`, num: o.peak },
  ]
}

export function pgexecConfig(ctx: SimContext): ConfigFile[] {
  const s = pgexecParams(ctx.params)
  const o = pgexecOutcome(s)
  const sortLine = o.external ? `Sort Method: external merge  Disk: ${o.sortKb}kB` : `Sort Method: quicksort  Memory: ${o.sortKb}kB`
  return [
    {
      node: 'sort',
      path: 'EXPLAIN (ANALYZE) as this model computes it',
      text: [
        'Sort',
        '  Sort Key: o.total',
        `  ${sortLine}`,
        '  ->  Hash Join',
        '        Hash Cond: (o.customer_id = c.id)',
        '        ->  Seq Scan on orders o  (rows=500000)',
        '        ->  Hash',
        `              Buckets: ${o.buckets}  Batches: ${o.batches}  Memory Usage: ${o.hashPeakKb}kB`,
        `              ->  Seq Scan on customers c  (rows=${o.rows})`,
      ].join('\n'),
    },
    {
      node: 'hash',
      path: 'SHOW (this session)',
      text: [
        `work_mem = ${s.workMem}MB${s.workMem === 4 ? '   # the default' : ''}`,
        `hash_mem_multiplier = ${s.hashMult.toFixed(1)}${s.hashMult === 2 ? '   # the default since PostgreSQL 15' : ''}`,
        `hash limit = ${s.workMem} MB x ${s.hashMult.toFixed(1)} = ${o.hashLimit} MB`,
        `sort limit = work_mem = ${s.workMem} MB`,
      ].join('\n'),
    },
    {
      node: 'temp',
      path: 'this example',
      text: [
        o.batches > 1 ? `hash join batch files: ${o.hashFiles} (inner and outer, batches 1-${o.batches - 1}), ${o.hashTemp} MB` : 'hash join batch files: none (one batch)',
        `sort tapes: ${o.external ? `1 file, ${o.sortDisk} MB` : 'none'}`,
        `pg_stat_database: temp_files +${o.tempFiles}, temp_bytes +${Math.round(o.temp * MB)}`,
        'log_temp_files = 0 logs every file when it is deleted',
      ].join('\n'),
    },
  ]
}
