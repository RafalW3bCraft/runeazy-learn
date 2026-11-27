import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, clock, every, p } from '../types'

/**
 * Infrastructure as code: the shop's servers, load balancer, network and database, changed by a team of 12.
 *
 * Time is squeezed: the team makes a change about every 3 seconds on the stage, which stands for a busy week.
 *
 * How changes are made ("how"):
 *   console   clicked in the cloud console, straight to the cloud. Nothing is written down ("Not in Git"), and
 *             each change is clicked twice, once in staging and once in production; every other time the two come
 *             out a little different ("Differs from prod")
 *   laptops   Terraform code in Git, but each engineer runs plan and apply on their own laptop, with their own copy
 *             of the state file. A copy is current only for the engineer who applied last; anyone else's copy does
 *             not know about the newest resources, so their apply creates them again ("Duplicates created"). The
 *             plan never leaves the laptop, so reviewers see only the code diff
 *   pipeline  a pull request on GitHub; the pipeline runs `terraform plan` and posts it on the pull request; after
 *             approval it runs `terraform apply`, with one shared state that is locked while an apply runs
 *
 * One change in 5 is a slip (a security group rule that cuts off 2 of the 6 web servers for 8 s). Reading the plan
 * ("review") stops 9 slips in 10 in the pipeline; in laptop mode reviewers see only the code, and stop half.
 *
 * "rename": a pull request renames the database. The plan says the database must be replaced: 1 to destroy. A
 * reviewer who reads the plan stops it. Unread, it is applied: with prevent_destroy the apply fails safely; without
 * it the database is destroyed and restored from last night's snapshot RESTORE seconds later. In laptop mode the
 * plan is not in the review, so only prevent_destroy helps.
 *
 * "hand": someone changes production by hand in the console every HAND_EVERY seconds (a hot fix: a security group rule
 * letting the payment provider's new addresses in). That is drift:
 * the cloud no longer matches the code. The next apply puts back what the code says, undoing the hand fix. With
 * "driftCheck" a refresh-only plan runs on a schedule and before every apply in the pipeline; drift is found and
 * the hand fix is written into the code instead.
 *
 * "update": a new release of the web servers every ROLLOUT_EVERY seconds. Patch in place: one server after another,
 * one patch in 6 fails and leaves a broken server until someone fixes it by hand (a snowflake). Replace: 6 new
 * servers from one image, swapped in once healthy, the old ones destroyed.
 */
const ENGINEERS = 12
const SERVERS = 6
const CHANGE_MIN = 2.5
const CHANGE_SPREAD = 1
const SLIP = 0.2
const SLIP_CUT = 1 / 3
const SLIP_FOR = 8
const PLAN_AFTER = 0.5
const PLAN_SPREAD = 1
const APPLY_AFTER = 0.8
const APPLY_TAKES = 2
const HAND_EVERY = 2.5
const CHECK_EVERY = 2
const ROLLOUT_EVERY = 8
const PATCH_GAP = 0.8
const PATCH_FAILS = 1 / 6
const HAND_FIX = 8
const BUILD = 2
const RESTORE = 30
const SHOPPER_RATE = 10
const WINDOW = 40
const RESOURCES = ['web', 'web', 'lb', 'network', 'web'] as const

type How = 'console' | 'laptops' | 'pipeline'

interface Change {
  id: number
  by: number
  what: string
  res: string
  slip: boolean
  rename: boolean
}

interface Job {
  at: number
  kind: 'plan' | 'apply'
  change: Change
}

interface Server {
  ver: number
  hand: boolean
  brokenUntil: number
}

interface S {
  nextChange: number
  seq: number
  jobs: Job[]
  lockUntil: number
  lastApplier: number
  made: number
  notInGit: number
  inGit: number
  stopped: number
  applies: number
  waited: number
  stagingDiff: number
  consoleTwice: number
  duplicates: number
  drift: number
  undone: number
  found: number
  slipUntil: number
  servers: Server[]
  release: number
  rolloutAt: number
  patchQueue: { at: number; i: number }[]
  swapAt: number
  db: 'up' | 'gone'
  dbBackAt: number
  renameDone: boolean
  destroysRefused: number
  destroyed: number
  served: boolean[]
  handAcc: { t: number }
  handOn: boolean
  checkAcc: { t: number }
  shopAcc: { t: number }
  lastHow: How
}

const settings = (ctx: SimContext) => ({
  how: p(ctx.params, 'how', 'console') as How,
  review: p(ctx.params, 'review', true),
  rename: p(ctx.params, 'rename', false),
  protect: p(ctx.params, 'protect', false),
  hand: p(ctx.params, 'hand', false),
  driftCheck: p(ctx.params, 'driftCheck', false),
  update: p(ctx.params, 'update', 'patch') as 'patch' | 'replace',
})

const WHAT: Record<string, string[]> = {
  web: ['add a web server', 'raise web disk to 40 GB', 'tag web servers team=shop'],
  lb: ['add a listener on 443', 'set idle timeout 60 s'],
  network: ['open 5432 to the app subnet', 'add a route to the VPN'],
}

function newChange(s: S, ctx: SimContext): Change {
  const set = settings(ctx)
  const res = RESOURCES[Math.floor(ctx.rand() * RESOURCES.length)]
  const list = WHAT[res]
  const slip = ctx.rand() < SLIP
  const rename = set.rename && !s.renameDone && set.how !== 'console'
  return {
    id: ++s.seq,
    by: Math.floor(ctx.rand() * ENGINEERS),
    res: rename ? 'db' : res,
    what: rename ? 'rename the database' : slip ? 'tidy security group rules' : list[Math.floor(ctx.rand() * list.length)],
    slip: slip && !rename,
    rename,
  }
}

function slipHits(s: S, ctx: SimContext, how: string) {
  s.slipUntil = ctx.time + SLIP_FOR
  ctx.log('prod', `${clock(ctx.time)} 1 in 3 shoppers get no answer: the security group lost the rule for port 443 from one subnet (${how})`, 'err')
}

function destroyDb(s: S, ctx: SimContext) {
  s.db = 'gone'
  s.dbBackAt = ctx.time + RESTORE
  s.destroyed++
  ctx.emit({ hops: ['cloud', 'db'], color: COLORS.error, dropAt: 1, tag: '- destroy', dropTag: 'database gone' })
  ctx.log('db', `${clock(ctx.time)} aws_db_instance.shop: Destroying... Destruction complete after 41s`, 'err')
  ctx.log('db', `${clock(ctx.time)} restoring from last night's 02:00 snapshot: orders since then are lost`, 'warn')
}

/** Clicked in the console, in staging and then in production. */
function consoleChange(s: S, ctx: SimContext, c: Change) {
  s.notInGit++
  s.consoleTwice++
  if (s.consoleTwice % 2 === 0) s.stagingDiff++
  ctx.emit({ hops: ['eng', 'cloud', 'staging'], color: COLORS.miss, tag: 'console click' })
  ctx.emit({ hops: ['eng', 'cloud', 'prod'], color: COLORS.miss, tag: c.what, delay: 0.4 })
  ctx.log('cloud', `${clock(ctx.time)} console user engineer-${c.by + 1}: ${c.what} (no record of why)`, 'warn')
  if (c.slip) slipHits(s, ctx, 'clicked in the console, nobody checked')
}

/** Puts every managed setting back to what the code says: drift is undone. */
function reconcile(s: S, ctx: SimContext) {
  if (s.drift > 0) {
    s.undone += s.drift
    ctx.log('cloud', `${clock(ctx.time)} apply: - ingress 203.0.113.0/24 on aws_security_group.web (a hand fix, removed)`, 'warn')
    s.drift = 0
  }
}

function applyEffects(s: S, ctx: SimContext, c: Change, from: 'eng' | 'runner') {
  const set = settings(ctx)
  s.applies++
  if (s.stagingDiff > 0) s.stagingDiff--
  reconcile(s, ctx)
  if (c.rename) {
    s.renameDone = true
    if (set.protect) {
      s.destroysRefused++
      ctx.emit({ hops: [from, 'cloud', 'db'], color: COLORS.write, dropAt: 2, tag: '-/+ replace db', dropTag: 'prevent_destroy' })
      ctx.log('db', `${clock(ctx.time)} Error: Instance cannot be destroyed: aws_db_instance.shop has lifecycle.prevent_destroy set`, 'ok')
      return
    }
    destroyDb(s, ctx)
    return
  }
  ctx.emit({ hops: [from, 'cloud', 'staging'], color: COLORS.write, tag: c.what })
  ctx.emit({ hops: [from, 'cloud', 'prod'], color: COLORS.write, delay: 0.3 })
  ctx.log('cloud', `${clock(ctx.time)} Apply complete! ${c.what}: 0 added, 1 changed, 0 destroyed`, 'ok')
  if (c.slip) slipHits(s, ctx, 'applied without reading the plan')
}

/** Terraform from a laptop, with the laptop's own copy of the state. */
function laptopChange(s: S, ctx: SimContext, c: Change) {
  const set = settings(ctx)
  s.inGit++
  ctx.emit({ hops: ['eng', 'repo'], color: COLORS.request, tag: 'git push' })
  if (c.slip && set.review && ctx.rand() < 0.5) {
    s.stopped++
    ctx.log('repo', `${clock(ctx.time)} review: change #${c.id} sent back, the diff looked wrong`, 'ok')
    return
  }
  const stale = c.by !== s.lastApplier
  s.lastApplier = c.by
  if (stale && !c.rename) {
    s.duplicates++
    ctx.emit({ hops: ['eng', 'cloud', 'prod'], color: COLORS.error, tag: '+ create (again)' })
    ctx.log('cloud', `${clock(ctx.time)} engineer-${c.by + 1}'s laptop state is out of date: created a second aws_instance.web`, 'err')
  }
  applyEffects(s, ctx, c, 'eng')
}

function pipelinePlan(s: S, ctx: SimContext, c: Change) {
  const set = settings(ctx)
  ctx.emit({ hops: ['repo', 'runner', 'state'], color: COLORS.sync, back: true, backColor: COLORS.sync, tag: 'plan' })
  const caught = c.rename ? set.review : c.slip && set.review && ctx.rand() < 0.9
  if (caught) {
    s.stopped++
    if (c.rename) s.renameDone = true
    ctx.emit({ hops: ['runner', 'repo'], color: COLORS.error, dropAt: 1, tag: c.rename ? '1 to destroy' : 'plan', dropTag: 'changes requested' })
    ctx.log('repo', `${clock(ctx.time)} PR #${400 + c.id}: ${c.rename ? 'plan says the database must be replaced (1 to destroy): changes requested' : 'plan removes the 443 rule: changes requested'}`, 'ok')
    return
  }
  ctx.emit({ hops: ['runner', 'repo'], color: COLORS.sync, tag: c.rename ? '1 to destroy' : 'Plan: 0 to destroy' })
  s.jobs.push({ at: ctx.time + APPLY_AFTER, kind: 'apply', change: c })
}

function pipelineApply(s: S, ctx: SimContext, job: Job) {
  if (s.lockUntil > ctx.time) {
    s.waited++
    job.at = s.lockUntil + 0.05
    s.jobs.push(job)
    ctx.log('state', `${clock(ctx.time)} Acquiring state lock... held by another apply: waiting`, 'info')
    return
  }
  s.lockUntil = ctx.time + APPLY_TAKES
  ctx.emit({ hops: ['runner', 'state'], color: COLORS.sync, back: true, backColor: COLORS.sync, tag: 'lock' })
  if (settings(ctx).driftCheck) check(s, ctx, false)
  applyEffects(s, ctx, job.change, 'runner')
}

/** A refresh-only plan: compares the real cloud with the code and the state. */
function check(s: S, ctx: SimContext, scheduled: boolean) {
  if (scheduled) ctx.emit({ hops: ['runner', 'cloud'], color: COLORS.sync, back: true, backColor: COLORS.sync, tag: 'refresh-only' })
  if (s.drift > 0) {
    s.found += s.drift
    ctx.log('runner', `${clock(ctx.time)} drift: aws_security_group.web has a rule the code lacks (203.0.113.0/24). Issue opened; rule written into the code`, 'warn')
    s.drift = 0
  }
}

function handFix(s: S, ctx: SimContext) {
  const set = settings(ctx)
  ctx.emit({ hops: ['eng', 'cloud', 'prod'], color: COLORS.miss, tag: 'hand fix' })
  if (set.how === 'console') {
    s.notInGit++
    ctx.log('cloud', `${clock(ctx.time)} console: added 203.0.113.0/24 to the web security group, by hand`, 'warn')
    return
  }
  s.drift++
  ctx.log('cloud', `${clock(ctx.time)} console: added 203.0.113.0/24 to the web security group, by hand: not in the code`, 'warn')
}

function rollout(s: S, ctx: SimContext) {
  const set = settings(ctx)
  s.release++
  if (set.update === 'replace') {
    s.swapAt = ctx.time + BUILD
    // In the pipeline the new image goes out as a Terraform apply of its own, holding the state lock.
    if (set.how === 'pipeline') {
      if (s.lockUntil > ctx.time) s.waited++
      s.lockUntil = Math.max(s.lockUntil, ctx.time) + BUILD
      ctx.emit({ hops: ['runner', 'state'], color: COLORS.sync, back: true, backColor: COLORS.sync, tag: 'lock' })
    }
    ctx.emit({ hops: ['cloud', 'prod'], color: COLORS.write, tag: `6 new from image v${s.release}` })
    ctx.log('prod', `${clock(ctx.time)} launching 6 web servers from image shop-v${s.release}; old ones go once these are healthy`, 'info')
    return
  }
  s.patchQueue = Array.from({ length: SERVERS }, (_, i) => ({ at: ctx.time + i * PATCH_GAP, i }))
  ctx.log('prod', `${clock(ctx.time)} patching web-1..web-6 in place to v${s.release}, one at a time`, 'info')
}

function patchOne(s: S, ctx: SimContext, i: number) {
  const srv = s.servers[i]
  ctx.emit({ hops: ['cloud', 'prod'], color: COLORS.sync, tag: `patch web-${i + 1}` })
  if (ctx.rand() < PATCH_FAILS) {
    srv.brokenUntil = ctx.time + HAND_FIX
    srv.hand = true
    ctx.log('prod', `${clock(ctx.time)} web-${i + 1}: apt-get upgrade failed half way (dpkg was interrupted): out of service`, 'err')
    return
  }
  srv.ver = s.release
  srv.hand = false
}

function versions(s: S) {
  return new Set(s.servers.map((x) => (x.hand ? `${x.ver}-hand` : String(x.ver)))).size
}

function shopperRequest(s: S, ctx: SimContext) {
  // The load balancer's health checks keep a broken server out of service, so it costs capacity, not errors.
  const healthy = s.servers.filter((x) => !(x.brokenUntil > ctx.time)).length
  let ok = true
  let hops = ['shoppers', 'prod', 'db']
  let drop: number | undefined
  if (!healthy || (s.slipUntil > ctx.time && ctx.rand() < SLIP_CUT)) {
    ok = false
    hops = ['shoppers', 'prod']
    drop = 1
  } else if (s.db !== 'up') {
    ok = false
    drop = 2
  }
  s.served.push(ok)
  if (s.served.length > WINDOW) s.served.shift()
  if (drop !== undefined) ctx.emit({ hops, color: COLORS.request, dropAt: drop })
  else ctx.emit({ hops, color: COLORS.request, back: true, backColor: COLORS.hit })
}

export const infrastructureAsCode: Scenario<S> = {
  init: () => ({
    nextChange: 1,
    seq: 0,
    jobs: [],
    lockUntil: 0,
    lastApplier: 0,
    made: 0,
    notInGit: 0,
    inGit: 0,
    stopped: 0,
    applies: 0,
    waited: 0,
    stagingDiff: 0,
    consoleTwice: 0,
    duplicates: 0,
    drift: 0,
    undone: 0,
    found: 0,
    slipUntil: 0,
    servers: Array.from({ length: SERVERS }, () => ({ ver: 12, hand: false, brokenUntil: 0 })),
    release: 12,
    rolloutAt: 4,
    patchQueue: [],
    swapAt: 0,
    db: 'up',
    dbBackAt: 0,
    renameDone: false,
    destroysRefused: 0,
    destroyed: 0,
    served: [],
    handAcc: { t: 0 },
    handOn: false,
    checkAcc: { t: 0 },
    shopAcc: { t: 0 },
    lastHow: 'console',
  }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    if (!set.rename) s.renameDone = false
    if (set.how !== s.lastHow) {
      s.lastHow = set.how
      s.jobs = []
    }

    // The database comes back from the snapshot.
    if (s.db === 'gone' && ctx.time >= s.dbBackAt) {
      s.db = 'up'
      ctx.log('db', `${clock(ctx.time)} restored from snapshot as a new instance: up, orders since 02:00 lost`, 'warn')
    }
    for (const srv of s.servers)
      if (srv.brokenUntil && ctx.time >= srv.brokenUntil) {
        srv.brokenUntil = 0
        srv.ver = s.release
        ctx.log('prod', `${clock(ctx.time)} a web server fixed by hand over ssh: back in service, set up a little differently`, 'warn')
      }

    // The team's next change.
    if (ctx.time >= s.nextChange) {
      s.nextChange = ctx.time + CHANGE_MIN + ctx.rand() * CHANGE_SPREAD
      const c = newChange(s, ctx)
      s.made++
      if (set.how === 'console') consoleChange(s, ctx, c)
      else if (set.how === 'laptops') laptopChange(s, ctx, c)
      else {
        s.inGit++
        ctx.emit({ hops: ['eng', 'repo'], color: COLORS.request, tag: `PR: ${c.what}` })
        s.jobs.push({ at: ctx.time + PLAN_AFTER + ctx.rand() * PLAN_SPREAD, kind: 'plan', change: c })
      }
    }

    const due = s.jobs.filter((j) => ctx.time >= j.at)
    s.jobs = s.jobs.filter((j) => ctx.time < j.at)
    for (const job of due) {
      if (job.kind === 'plan') pipelinePlan(s, ctx, job.change)
      else pipelineApply(s, ctx, job)
    }

    // The first hand fix comes soon after someone starts making them.
    if (set.hand && !s.handOn) s.handAcc.t = HAND_EVERY - 0.5
    s.handOn = set.hand
    every(s.handAcc, set.hand ? 1 / HAND_EVERY : 0, dt, () => handFix(s, ctx))
    every(s.checkAcc, set.driftCheck && set.how === 'pipeline' ? 1 / CHECK_EVERY : 0, dt, () => check(s, ctx, true))

    // Releases of the web servers.
    if (ctx.time >= s.rolloutAt) {
      s.rolloutAt = ctx.time + ROLLOUT_EVERY
      rollout(s, ctx)
    }
    const patches = s.patchQueue.filter((q) => ctx.time >= q.at)
    s.patchQueue = s.patchQueue.filter((q) => ctx.time < q.at)
    for (const q of patches) patchOne(s, ctx, q.i)
    if (s.swapAt && ctx.time >= s.swapAt) {
      s.swapAt = 0
      s.servers = s.servers.map(() => ({ ver: s.release, hand: false, brokenUntil: 0 }))
      ctx.emit({ hops: ['cloud', 'prod'], color: COLORS.error, tag: '- 6 old servers' })
      ctx.log('prod', `${clock(ctx.time)} 6 new servers healthy on shop-v${s.release}: traffic moved, old servers destroyed`, 'ok')
    }

    every(s.shopAcc, SHOPPER_RATE * ctx.traffic, dt, () => shopperRequest(s, ctx))
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const healthy = s.servers.filter((x) => !(x.brokenUntil > ctx.time)).length
    const served = s.served.length ? s.served.filter(Boolean).length / s.served.length : 0
    const v = versions(s)
    const copies = set.how === 'laptops' ? ENGINEERS : set.how === 'pipeline' ? 1 : 0
    const out: Stat[] = [
      { node: 'eng', label: 'Changes made', value: String(s.made), num: s.made },
      { node: 'eng', label: 'Not in Git', value: String(s.notInGit), num: s.notInGit, tone: s.notInGit ? 'bad' : 'good' },
      { node: 'repo', label: 'Changes in Git', value: String(s.inGit), num: s.inGit },
      { node: 'repo', label: 'Stopped in review', value: String(s.stopped), num: s.stopped, tone: s.stopped ? 'good' : 'neutral' },
      { node: 'runner', label: 'Applies', value: String(s.applies), num: s.applies },
      { node: 'runner', label: 'Waited for lock', value: String(s.waited), num: s.waited },
      { node: 'state', label: 'Copies of state', value: copies === 0 ? 'none' : copies === 1 ? '1, locked' : `${copies}, one per laptop`, num: copies, tone: copies === 1 ? 'good' : 'bad' },
      { node: 'cloud', label: 'Drift', value: String(s.drift), num: s.drift, tone: s.drift ? 'bad' : 'good' },
      { node: 'cloud', label: 'Hand fixes undone', value: String(s.undone), num: s.undone, tone: s.undone ? 'bad' : 'good' },
      { node: 'cloud', label: 'Drift found', value: String(s.found), num: s.found },
      { node: 'cloud', label: 'Duplicates created', value: String(s.duplicates), num: s.duplicates, tone: s.duplicates ? 'bad' : 'good' },
      { node: 'staging', label: 'Differs from prod', value: String(s.stagingDiff), num: s.stagingDiff, tone: s.stagingDiff ? 'bad' : 'good' },
      { node: 'prod', label: 'Healthy servers', value: `${healthy} of ${SERVERS}`, num: healthy, tone: healthy === SERVERS ? 'good' : 'bad' },
      { node: 'prod', label: 'Server versions', value: String(v), num: v, tone: v === 1 ? 'good' : 'neutral' },
      { node: 'db', label: 'Database', value: s.db === 'up' ? 'up' : `destroyed, restoring`, num: s.db === 'up' ? 1 : 0, tone: s.db === 'up' ? 'good' : 'bad' },
      { node: 'db', label: 'Destroys refused', value: String(s.destroysRefused), num: s.destroysRefused },
      { node: 'shoppers', label: 'Shoppers served', value: s.served.length ? `${Math.round(served * 100)}%` : '–', num: Math.round(served * 100), tone: served > 0.95 ? 'good' : served < 0.7 ? 'bad' : 'neutral' },
    ]
    return out
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'repo',
        path: '/infra/modules/shop/main.tf',
        text: [
          '# One module for the whole shop. Staging and production both use it.',
          'variable "env" {}',
          'variable "web_count" {}',
          'variable "web_size" {}',
          '',
          'resource "aws_instance" "web" {',
          '  count         = var.web_count',
          `  ami           = data.aws_ami.shop.id   # ${set.update === 'replace' ? 'a new image: new servers, old ones destroyed' : 'servers are patched in place'}`,
          '  instance_type = var.web_size',
          '  lifecycle {',
          set.update === 'replace' ? '    create_before_destroy = true' : '    ignore_changes = [ami]   # patched by hand, never replaced',
          '  }',
          '}',
          '',
          'resource "aws_db_instance" "shop" {',
          `  identifier     = "${set.rename ? 'shop-orders' : 'shop-db'}"${set.rename ? '   # renamed: forces a new database' : ''}`,
          '  engine         = "postgres"',
          '  instance_class = "db.r6g.large"',
          ...(set.protect ? ['  lifecycle {', '    prevent_destroy = true', '  }'] : []),
          '}',
        ].join('\n'),
      },
      {
        node: 'repo',
        path: '/infra/envs/prod/main.tf',
        text: [
          'module "shop" {',
          '  source    = "../../modules/shop"',
          '  env       = "prod"',
          '  web_count = 6',
          '  web_size  = "m6i.large"',
          '}',
          '',
          '# infra/envs/staging/main.tf is the same module with',
          '# env = "staging", web_count = 2, web_size = "t3.medium"',
        ].join('\n'),
      },
      {
        node: 'state',
        path: '/infra/envs/prod/backend.tf',
        text:
          set.how === 'laptops'
            ? ['# no backend block: state is kept in terraform.tfstate', '# on the laptop of whoever runs apply'].join('\n')
            : [
                'terraform {',
                '  backend "s3" {',
                '    bucket       = "shop-terraform-state"',
                '    key          = "prod/terraform.tfstate"',
                '    region       = "eu-west-2"',
                '    encrypt      = true',
                '    use_lockfile = true   # one apply at a time',
                '  }',
                '}',
              ].join('\n'),
      },
      {
        node: 'runner',
        path: '/.github/workflows/terraform.yml',
        text: [
          'on: [pull_request, push]',
          'jobs:',
          '  plan:',
          '    if: github.event_name == \'pull_request\'',
          '    steps:',
          ...(set.driftCheck ? ['      - run: terraform plan -refresh-only -detailed-exitcode   # stop on drift'] : []),
          '      - run: terraform plan -out=tfplan',
          '      - run: gh pr comment --body-file plan.txt   # the plan, on the pull request',
          '  apply:',
          '    if: github.ref == \'refs/heads/main\'',
          `    environment: production   # ${set.review ? 'merge needs an approval of the plan' : 'merged and applied with no approval'}`,
          '    steps:',
          '      - run: terraform apply tfplan',
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    if (cmd === 'plan') {
      if (set.how === 'console') {
        ctx.print('Error: No configuration files', 'err')
        ctx.print('# changes are clicked in the console: there is no code to plan from', 'warn')
        return
      }
      ctx.print('Terraform will perform the following actions:')
      let add = 0
      let change = 0
      let destroy = 0
      if (s.drift > 0) {
        ctx.print('  # aws_security_group.web will be updated in-place', 'warn')
        ctx.print('  - ingress 203.0.113.0/24 port 443   # added by hand, not in the code', 'warn')
        change++
      }
      if (set.rename && !s.renameDone) {
        ctx.print('  # aws_db_instance.shop must be replaced', 'err')
        ctx.print('-/+ identifier = "shop-db" -> "shop-orders" # forces replacement', 'err')
        add++
        destroy++
      }
      if (set.how === 'laptops') {
        ctx.print('  # aws_instance.web[6] will be created   # this laptop\'s state does not know it exists', 'err')
        add++
      }
      if (!add && !change && !destroy) ctx.print('No changes. Your infrastructure matches the configuration.', 'ok')
      else ctx.print(`Plan: ${add} to add, ${change} to change, ${destroy} to destroy.`, destroy ? 'err' : 'info')
      if (destroy && set.protect) ctx.print('# prevent_destroy is set: apply will stop with an error', 'ok')
      return
    }
    if (cmd === 'state') {
      if (set.how === 'console') {
        ctx.print('No state file was found!', 'warn')
        ctx.print('# nothing records what exists: only the console knows', 'info')
        return
      }
      ctx.print('module.shop.aws_db_instance.shop')
      ctx.print('module.shop.aws_lb.shop')
      ctx.print('module.shop.aws_security_group.web')
      for (let i = 0; i < SERVERS; i++) ctx.print(`module.shop.aws_instance.web[${i}]`)
      ctx.print(set.how === 'laptops' ? '# this is one laptop\'s copy: 11 other copies may disagree' : '# read from s3://shop-terraform-state/prod/terraform.tfstate', set.how === 'laptops' ? 'warn' : 'info')
      return
    }
    if (cmd === 'drift') {
      if (set.how === 'console') {
        ctx.print('Error: No configuration files', 'err')
        return
      }
      if (s.drift > 0) {
        ctx.print(`Terraform detected the following changes made outside of Terraform: ${s.drift}`, 'warn')
        ctx.print('  ~ aws_security_group.web: + ingress 203.0.113.0/24 port 443', 'warn')
      } else ctx.print('No changes. Your infrastructure still matches the configuration.', 'ok')
      return
    }
    if (cmd === 'log') {
      if (set.how === 'console') {
        ctx.print('(no commits since the team moved to the console)', 'warn')
        ctx.print(`# ${s.notInGit} changes made with no record of who, what or why`, 'warn')
        return
      }
      ctx.print(`a41c2e7 (#${400 + s.seq}) web: raise disk to 40 GB`)
      ctx.print(`9b07d13 (#${399 + s.seq}) lb: set idle timeout 60 s`)
      ctx.print(`5e2f8a0 (#${398 + s.seq}) network: open 5432 to the app subnet`)
      ctx.print('# every change has an author, a reviewer and a reason', 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
