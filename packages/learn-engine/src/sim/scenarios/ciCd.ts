import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * CI/CD pipelines: every change built, tested and shipped by a machine.
 *
 * Time is squeezed: one second on the stage is one minute of the team's day, so a 17 minute pipeline plays in
 * 17 seconds and "per hour" means per 60 seconds of the stage.
 *
 * The shop's team pushes RATE changes an hour (20 by default, one every 3 minutes). Each change opens a pull
 * request on GitHub, and GitHub Actions runs the pipeline on it:
 *   build              npm ci and docker build: 3 minutes with the dependency cache, 9 without
 *   unit tests         8 minutes of tests on one runner, split across `jobs` parallel jobs
 *   integration tests  20 minutes on one runner (with a real PostgreSQL), split across `jobs`, plus 1 minute to start
 * With "fast checks first" the unit tests run before the integration tests; without it, after them.
 *
 * A share of changes (`bugs`) carries a bug. The unit tests catch 60% of bugs, the integration tests 25%, and 15%
 * pass every test and reach production. A red build blocks the merge: the developer takes FIX minutes to fix it and
 * pushes again, which runs the whole pipeline again. A flaky test fails a run of a good change at random (`flaky`
 * per run, mostly in the integration tests); the developer notices after NOTICE minutes and re-runs it.
 *
 * Green: the change is merged to main and its image pushed to the registry (1 minute). Argo CD then deploys it to
 * staging (2 minutes) and to production (3 minutes), one deploy at a time: a deploy takes every change waiting.
 * Build once: the image that passed the tests is promoted. Rebuild per environment: staging and production each
 * build the image again from main (a build's time more each), and DRIFT of rebuilds pull in a dependency version
 * nobody tested; half of those break something.
 *
 * Continuous deployment: production deploys as soon as a change has passed staging. Continuous delivery: every
 * change is ready to ship, and a person presses deploy every RELEASE_EVERY minutes, taking all that is waiting.
 * A deploy that carries a bug is bad (it counts against the change failure rate) and customers meet errors until
 * the next good deploy.
 */
const FIX = 8
const NOTICE = 2
const PUSH = 1
const STAGING = 2
const PROD = 3
const RELEASE_EVERY = 30
const UNIT_SERIAL = 8
const INTEG_SERIAL = 20
const INTEG_SETUP = 1
const BUG_UNIT = 0.6
const BUG_INTEG = 0.25
const DRIFT = 0.05
const DRIFT_BREAKS = 0.5
/** Share of flaky failures that happen in the integration tests (the rest in the unit tests). */
const FLAKY_INTEG = 0.7

type Test = 'build' | 'unit' | 'integ'
type Phase = Test | 'fix' | 'rerun' | 'push' | 'ready-staging' | 'staging' | 'ready-prod' | 'prod'

interface Change {
  id: number
  sha: string
  born: number
  phase: Phase
  ends: number
  bug: 'unit' | 'integ' | 'escape' | null
  /** A rebuild came out different from what was tested, and it breaks something. */
  driftBug: boolean
  drift: boolean
  runs: number
}

interface Lane {
  ends: number
  changes: Change[]
}

interface Deploy {
  at: number
  n: number
  bad: boolean
  sha: string
}

interface Run {
  sha: string
  ok: boolean
  why: string
  at: number
  minutes: number
}

interface S {
  arrive: { t: number }
  cust: { t: number }
  logAcc: { t: number }
  next: number
  changes: Change[]
  staging: Lane | null
  prod: Lane | null
  nextRelease: number | null
  releaseDue: boolean
  deploys: Deploy[]
  leads: number[]
  reruns: number[]
  merges: number[]
  runs: Run[]
  untested: number
  live: string
  onStaging: string
  buggy: boolean
  errors: RateMeter
  started: Map<number, number>
}

const settings = (ctx: SimContext) => ({
  rate: p(ctx.params, 'rate', 20),
  bugs: p(ctx.params, 'bugs', 20) / 100,
  flaky: p(ctx.params, 'flaky', 0) / 100,
  jobs: Math.max(1, p(ctx.params, 'jobs', 4)),
  cache: p(ctx.params, 'cache', true),
  fastFirst: p(ctx.params, 'fastFirst', true),
  buildOnce: p(ctx.params, 'buildOnce', true),
  release: p(ctx.params, 'release', 'deployment') as 'deployment' | 'delivery',
})
type Settings = ReturnType<typeof settings>

function times(set: Settings) {
  const build = set.cache ? 3 : 9
  const unit = UNIT_SERIAL / set.jobs
  const integ = INTEG_SERIAL / set.jobs + INTEG_SETUP
  const staging = STAGING + (set.buildOnce ? 0 : build)
  const prod = PROD + (set.buildOnce ? 0 : build)
  const order: Test[] = set.fastFirst ? ['build', 'unit', 'integ'] : ['build', 'integ', 'unit']
  const dur: Record<Test, number> = { build, unit, integ }
  const reach = (t: Test) => order.slice(0, order.indexOf(t) + 1).reduce((a, x) => a + dur[x], 0)
  const toRed = (BUG_UNIT * reach('unit') + BUG_INTEG * reach('integ')) / (BUG_UNIT + BUG_INTEG)
  return { build, unit, integ, staging, prod, order, dur, toRed, pipeline: build + unit + integ + PUSH + staging + prod }
}

const shaOf = (id: number) => ((Math.imul(id + 7, 2654435761) >>> 0).toString(16) + '0000000').slice(0, 7)
const mins = (n: number) => `${num(n, n < 10 && n % 1 ? 1 : 0)} min`

/** Events of the last hour (60 s of the stage), as a rate an hour; the first 20 s count as a short hour. */
function perHour(list: number[], now: number) {
  const w = Math.max(20, Math.min(60, now))
  return (list.filter((t) => now - t <= 60).length * 60) / w
}

/** Where a failure travels back to the developer. */
const BACK: Record<'unit' | 'integ', string[]> = { unit: ['unit', 'build', 'repo', 'devs'], integ: ['integ', 'build', 'repo', 'devs'] }

function startRun(s: S, c: Change, ctx: SimContext, tag: string) {
  const t = times(settings(ctx))
  c.phase = 'build'
  c.ends = ctx.time + t.build
  s.started.set(c.id, ctx.time)
  ctx.emit({ hops: ['devs', 'repo', 'build'], color: COLORS.request, tag })
}

export const ciCd: Scenario<S> = {
  init: () => ({
    arrive: { t: 0 },
    cust: { t: 0 },
    logAcc: { t: 0 },
    next: 1,
    changes: [],
    staging: null,
    prod: null,
    nextRelease: null,
    releaseDue: false,
    deploys: [],
    leads: [],
    reruns: [],
    merges: [],
    runs: [],
    untested: 0,
    live: shaOf(0),
    onStaging: shaOf(0),
    buggy: false,
    errors: new RateMeter(),
    started: new Map(),
  }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    const t = times(set)
    const now = ctx.time
    const down = (id: string) => ctx.failed.has(id)

    // New changes, pushed by the developers.
    every(s.arrive, (set.rate * ctx.traffic) / 60, dt, () => {
      const id = s.next++
      let bug: Change['bug'] = null
      if (ctx.rand() < set.bugs) {
        const r = ctx.rand()
        bug = r < BUG_UNIT ? 'unit' : r < BUG_UNIT + BUG_INTEG ? 'integ' : 'escape'
      }
      const c: Change = { id, sha: shaOf(id), born: now, phase: 'build', ends: 0, bug, drift: false, driftBug: false, runs: 1 }
      s.changes.push(c)
      startRun(s, c, ctx, `git push ${c.sha}`)
    })

    const nodeOf: Partial<Record<Phase, string>> = { build: 'build', unit: 'unit', integ: 'integ', push: 'registry' }
    for (const c of s.changes) {
      const at = nodeOf[c.phase]
      if (at && down(at)) {
        c.ends += dt
        continue
      }
      if (now < c.ends) continue
      if (c.phase === 'build' || c.phase === 'unit' || c.phase === 'integ') {
        const phase = c.phase
        const began = s.started.get(c.id) ?? c.born
        if (phase !== 'build' && c.bug === phase) {
          c.phase = 'fix'
          c.ends = now + FIX
          s.runs.push({ sha: c.sha, ok: false, why: phase === 'unit' ? 'unit tests failed' : 'integration tests failed', at: now, minutes: now - began })
          ctx.emit({ hops: BACK[phase], color: COLORS.error, tag: 'red: test failed', tagTone: 'err' })
          ctx.log(phase, phase === 'unit' ? `${clock(now)} FAIL src/cart/discount.test.ts  ● applies 10% off to the basket (${c.sha})` : `${clock(now)} FAIL tests/orders.int.test.ts  POST /orders expected 201, got 500 (${c.sha})`, 'err')
          continue
        }
        if (phase !== 'build') {
          const share = phase === 'integ' ? FLAKY_INTEG : 1 - FLAKY_INTEG
          if (ctx.rand() < set.flaky * share) {
            c.phase = 'rerun'
            c.ends = now + NOTICE
            s.reruns.push(now)
            s.runs.push({ sha: c.sha, ok: false, why: 'flaky test, no real bug', at: now, minutes: now - began })
            ctx.emit({ hops: BACK[phase], color: COLORS.error, tag: 'red: flaky', tagTone: 'warn' })
            ctx.log(phase, `${clock(now)} FAIL tests/checkout.int.test.ts  Timeout: no answer within 5000 ms (passes on a re-run) (${c.sha})`, 'warn')
            continue
          }
        }
        const i = t.order.indexOf(phase)
        const next = t.order[i + 1]
        if (next) {
          c.phase = next
          c.ends = now + t.dur[next]
          ctx.emit({ hops: [phase, next], color: COLORS.request })
        } else {
          c.phase = 'push'
          c.ends = now + PUSH
          s.runs.push({ sha: c.sha, ok: true, why: 'all checks passed', at: now, minutes: now - began })
          ctx.emit({ hops: [phase, 'registry'], color: COLORS.hit, tag: `merged · ${c.sha}`, tagTone: 'ok' })
        }
        continue
      }
      if (c.phase === 'fix') {
        c.bug = null
        c.runs++
        startRun(s, c, ctx, `fix ${c.sha}`)
        continue
      }
      if (c.phase === 'rerun') {
        c.runs++
        startRun(s, c, ctx, `re-run ${c.sha}`)
        continue
      }
      if (c.phase === 'push') {
        c.phase = 'ready-staging'
        s.merges.push(now)
        ctx.log('registry', `${clock(now)} pushed ghcr.io/shop/web:sha-${c.sha} digest sha256:${c.sha}${c.sha}…`, 'ok')
      }
    }
    if (s.runs.length > 30) s.runs.splice(0, s.runs.length - 30)

    const rebuild = (c: Change) => {
      if (set.buildOnce) return
      if (ctx.rand() < DRIFT) {
        c.drift = true
        if (ctx.rand() < DRIFT_BREAKS) c.driftBug = true
      }
    }

    // Staging: one deploy at a time, taking everything waiting.
    const cdUp = !down('cd')
    if (s.staging) {
      if (!cdUp) s.staging.ends += dt
      else if (now >= s.staging.ends) {
        for (const c of s.staging.changes) c.phase = 'ready-prod'
        s.onStaging = s.staging.changes[s.staging.changes.length - 1].sha
        s.staging = null
      }
    }
    if (!s.staging && cdUp) {
      const ready = s.changes.filter((c) => c.phase === 'ready-staging')
      if (ready.length) {
        for (const c of ready) {
          c.phase = 'staging'
          rebuild(c)
        }
        s.staging = { ends: now + t.staging, changes: ready }
        const sha = ready[ready.length - 1].sha
        ctx.emit({ hops: ['registry', 'cd', 'staging'], color: COLORS.sync, tag: set.buildOnce ? `sync ${sha}` : `rebuild ${sha}` })
        ctx.log('cd', `${clock(now)} level=info msg="sync started" application=shop-staging revision=${sha}`, 'info')
      }
    }

    // Production: deploys at once (continuous deployment), or when a person presses deploy (continuous delivery).
    if (set.release === 'delivery') {
      if (s.nextRelease === null) s.nextRelease = now + RELEASE_EVERY
      if (now >= s.nextRelease) {
        s.releaseDue = true
        s.nextRelease += RELEASE_EVERY
      }
    } else {
      s.nextRelease = null
      s.releaseDue = false
    }
    const prodUp = !down('prod')
    if (s.prod) {
      if (!cdUp || !prodUp) s.prod.ends += dt
      else if (now >= s.prod.ends) {
        const changes = s.prod.changes
        const bad = changes.some((c) => c.bug === 'escape' || c.driftBug)
        const sha = changes[changes.length - 1].sha
        s.deploys.push({ at: now, n: changes.length, bad, sha })
        if (s.deploys.length > 40) s.deploys.shift()
        s.untested += changes.filter((c) => c.drift).length
        for (const c of changes) s.leads.push(now - c.born)
        if (s.leads.length > 6) s.leads.splice(0, s.leads.length - 6)
        const gone = new Set(changes.map((c) => c.id))
        s.changes = s.changes.filter((c) => !gone.has(c.id))
        for (const id of gone) s.started.delete(id)
        s.live = sha
        s.buggy = bad
        s.prod = null
        ctx.log('prod', `${clock(now)} deployment "web" successfully rolled out: sha-${sha}, ${changes.length} change${changes.length === 1 ? '' : 's'}`, bad ? 'warn' : 'ok')
        if (bad) ctx.log('prod', `${clock(now)} 500s on POST /checkout since sha-${sha}: a bug no test caught`, 'err')
      }
    }
    if (!s.prod && cdUp && prodUp && (set.release === 'deployment' || s.releaseDue)) {
      const ready = s.changes.filter((c) => c.phase === 'ready-prod')
      if (ready.length) {
        for (const c of ready) {
          c.phase = 'prod'
          rebuild(c)
        }
        s.releaseDue = false
        s.prod = { ends: now + t.prod, changes: ready }
        const sha = ready[ready.length - 1].sha
        ctx.emit({ hops: ['registry', 'cd', 'prod'], color: COLORS.sync, tag: `deploy ${ready.length} change${ready.length === 1 ? '' : 's'}` })
        ctx.log('cd', `${clock(now)} level=info msg="sync started" application=shop-production revision=${sha} changes=${ready.length}`, 'info')
      }
    }

    // Customers use whatever is live.
    every(s.cust, 1.5, dt, () => {
      if (!prodUp) {
        s.errors.mark(now)
        ctx.emit({ hops: ['customers', 'prod'], color: COLORS.request, dropAt: 1, dropTag: '503' })
        return
      }
      if (s.buggy && ctx.rand() < 0.3) {
        s.errors.mark(now)
        ctx.emit({ hops: ['customers', 'prod'], color: COLORS.request, back: true, backColor: COLORS.error, backTag: '500', tagTone: 'err' })
        return
      }
      ctx.emit({ hops: ['customers', 'prod'], color: COLORS.request, back: true, backColor: COLORS.hit })
    })

    every(s.logAcc, 0.25, dt, () => {
      if (!down('build')) ctx.log('build', `${clock(now)} Run npm ci ${set.cache ? '(cache hit: ~/.npm restored, 412 MB)' : '(no cache: downloading 1,214 packages)'} · docker build ${num(t.build)} min`, set.cache ? 'info' : 'warn')
      if (set.release === 'delivery' && s.nextRelease !== null) ctx.log('cd', `${clock(now)} shop-production OutOfSync: ${s.changes.filter((c) => c.phase === 'ready-prod').length} changes waiting for a manual sync`, 'info')
    })
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const t = times(set)
    const now = ctx.time
    const out: Stat[] = []
    const changesNow = set.rate * ctx.traffic
    out.push({ node: 'devs', label: 'Changes / hour', value: num(changesNow, 0), num: changesNow })
    out.push({ node: 'devs', label: 'Time to red', value: mins(t.toRed), num: Math.round(t.toRed * 10) / 10, tone: t.toRed > 10 ? 'bad' : t.toRed > 7 ? 'neutral' : 'good' })
    const reruns = perHour(s.reruns, now)
    out.push({ node: 'devs', label: 'Reruns / hour', value: num(reruns, 0), num: Math.round(reruns), tone: reruns > 2 ? 'bad' : 'good' })
    const fixing = s.changes.filter((c) => c.phase === 'fix').length
    out.push({ node: 'devs', label: 'Fixing a red build', value: String(fixing), num: fixing })
    out.push({ node: 'repo', label: 'Pipeline time', value: mins(t.pipeline), num: Math.round(t.pipeline * 10) / 10, tone: t.pipeline > 30 ? 'bad' : t.pipeline > 20 ? 'neutral' : 'good' })
    const merges = perHour(s.merges, now)
    out.push({ node: 'repo', label: 'Merges / hour', value: num(merges, 0), num: Math.round(merges) })
    const inCi = s.changes.filter((c) => c.phase === 'build' || c.phase === 'unit' || c.phase === 'integ').length
    out.push({ node: 'repo', label: 'Pull requests in CI', value: String(inCi), num: inCi })
    out.push({ node: 'build', label: 'Build time', value: mins(t.build), num: t.build, tone: set.cache ? 'good' : 'bad' })
    out.push({ node: 'unit', label: 'Unit test time', value: mins(t.unit), num: Math.round(t.unit * 10) / 10 })
    out.push({ node: 'integ', label: 'Integration test time', value: mins(t.integ), num: Math.round(t.integ * 10) / 10 })
    out.push({ node: 'registry', label: 'Builds per change', value: set.buildOnce ? '1' : '3', num: set.buildOnce ? 1 : 3, tone: set.buildOnce ? 'good' : 'bad' })
    const waiting = s.changes.filter((c) => c.phase === 'ready-prod').length
    out.push({ node: 'cd', label: 'Waiting for production', value: String(waiting), num: waiting })
    out.push({ node: 'cd', label: 'Production deploys', value: set.release === 'deployment' ? 'automatic' : `manual, every ${RELEASE_EVERY} min` })
    out.push({ node: 'staging', label: 'On staging', value: `sha-${s.onStaging}` })
    const recent = s.deploys.filter((d) => now - d.at <= 60)
    const deploys = perHour(s.deploys.map((d) => d.at), now)
    out.push({ node: 'prod', label: 'Deploys / hour', value: num(deploys, 0), num: Math.round(deploys), tone: deploys >= 6 ? 'good' : deploys >= 2 ? 'neutral' : 'bad' })
    const lead = s.leads.length ? s.leads.reduce((a, b) => a + b, 0) / s.leads.length : 0
    out.push({ node: 'prod', label: 'Lead time', value: s.leads.length ? mins(Math.round(lead)) : '–', num: Math.round(lead), tone: !s.leads.length ? 'neutral' : lead > 30 ? 'bad' : lead > 20 ? 'neutral' : 'good' })
    const sample = recent.length ? recent : s.deploys.slice(-1)
    const perDeploy = sample.length ? sample.reduce((a, d) => a + d.n, 0) / sample.length : 0
    out.push({ node: 'prod', label: 'Changes per deploy', value: sample.length ? num(perDeploy, 1) : '–', num: Math.round(perDeploy * 10) / 10 })
    const last = s.deploys.slice(-20)
    const cfr = last.length ? last.filter((d) => d.bad).length / last.length : 0
    out.push({ node: 'prod', label: 'Change failure rate', value: `${Math.round(cfr * 100)}%`, num: Math.round(cfr * 100), tone: cfr > 0.15 ? 'bad' : 'good' })
    out.push({ node: 'prod', label: 'Untested builds shipped', value: String(s.untested), num: s.untested, tone: s.untested ? 'bad' : 'good' })
    out.push({ node: 'customers', label: 'Live version', value: `sha-${s.live}` })
    const errors = s.errors.rate(now)
    out.push({ node: 'customers', label: 'Errors / s', value: num(errors, 1), num: Math.round(errors * 10) / 10, tone: errors > 0.05 ? 'bad' : 'good' })
    return out
  },

  loads(s) {
    const inPhase = (ph: Phase) => s.changes.filter((c) => c.phase === ph).length
    return {
      build: Math.min(1, inPhase('build') / 4),
      unit: Math.min(1, inPhase('unit') / 4),
      integ: Math.min(1, inPhase('integ') / 4),
      cd: Math.min(1, inPhase('ready-prod') / 10),
    }
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const shards = Array.from({ length: set.jobs }, (_, i) => i + 1).join(', ')
    const files: ConfigFile[] = [
      {
        node: 'build',
        path: '/shop/.github/workflows/ci.yml',
        text: [
          'name: ci',
          'on: [pull_request]',
          'jobs:',
          '  build:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - uses: actions/checkout@v4',
          '      - uses: actions/setup-node@v4',
          '        with:',
          '          node-version: 20',
          ...(set.cache ? ['          cache: npm          # restore ~/.npm from the last run'] : ['          # no cache: every run downloads every package']),
          '      - run: npm ci',
          '      - run: docker build -t ghcr.io/shop/web:sha-${{ github.sha }} .',
          '  unit:',
          `    needs: ${set.fastFirst ? 'build' : 'integration'}`,
          '    strategy:',
          `      matrix: { shard: [${shards}] }`,
          '    steps:',
          `      - run: npx jest --shard=\${{ matrix.shard }}/${set.jobs}`,
          '  integration:',
          `    needs: ${set.fastFirst ? 'unit' : 'build'}`,
          '    services:',
          '      postgres: { image: "postgres:16" }',
          '    strategy:',
          `      matrix: { shard: [${shards}] }`,
          '    steps:',
          `      - run: npm run test:int -- --shard=\${{ matrix.shard }}/${set.jobs}`,
          '  publish:',
          `    needs: [${set.fastFirst ? 'integration' : 'unit'}]`,
          '    steps:',
          set.buildOnce
            ? '      - run: docker push ghcr.io/shop/web:sha-${{ github.sha }}   # the tested image'
            : '      - run: echo "staging and production build their own image"',
        ].join('\n'),
      },
      {
        node: 'cd',
        path: '/deploy/argocd/shop-production.yaml',
        text: [
          'apiVersion: argoproj.io/v1alpha1',
          'kind: Application',
          'metadata:',
          '  name: shop-production',
          'spec:',
          '  source:',
          '    repoURL: https://github.com/shop/deploy',
          '    path: production',
          '  destination:',
          '    server: https://kubernetes.default.svc',
          '    namespace: shop',
          ...(set.release === 'deployment'
            ? ['  syncPolicy:', '    automated:          # continuous deployment: sync every new image', '      prune: true', '      selfHeal: true']
            : ['  # no automated sync: continuous delivery.', `  # A person runs "argocd app sync" every ${RELEASE_EVERY} minutes.`]),
          set.buildOnce ? '# image: ghcr.io/shop/web:sha-<the commit that passed CI>' : '# image: built again from main for this environment',
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    if (cmd === 'runs') {
      const last = s.runs.slice(-5).reverse()
      if (!last.length) {
        ctx.print('no runs yet: press play and wait for the first pull request', 'info')
        return
      }
      ctx.print('STATUS  COMMIT   TOOK    WHAT')
      for (const r of last) ctx.print(`${r.ok ? '✓      ' : 'X      '} ${r.sha}  ${mins(Math.round(r.minutes)).padEnd(7)} ${r.why}`, r.ok ? 'ok' : r.why.startsWith('flaky') ? 'warn' : 'err')
      ctx.print(`# a red run blocks the merge; ${set.flaky ? `${Math.round(set.flaky * 100)}% of runs fail for no reason` : 'no flaky tests right now'}`, 'info')
      return
    }
    if (cmd === 'argocd') {
      const waiting = s.changes.filter((c) => c.phase === 'ready-prod').length
      ctx.print('Name:          shop-production')
      ctx.print(`Sync Policy:   ${set.release === 'deployment' ? 'Automated (Prune)' : 'Manual'}`)
      ctx.print(`Sync Status:   ${waiting ? `OutOfSync (${waiting} change${waiting === 1 ? '' : 's'} waiting)` : 'Synced'}`, waiting ? 'warn' : 'ok')
      ctx.print(`Health Status: ${ctx.failed.has('prod') ? 'Degraded' : s.buggy ? 'Healthy (but customers see 500s)' : 'Healthy'}`, ctx.failed.has('prod') || s.buggy ? 'err' : 'ok')
      ctx.print(`Image:         ghcr.io/shop/web:sha-${s.live}`)
      return
    }
    if (cmd === 'version') {
      if (ctx.failed.has('prod')) {
        ctx.print('curl: (7) Failed to connect to shop.example.com port 443', 'err')
        return
      }
      const lastDeploy = s.deploys[s.deploys.length - 1]
      ctx.print(`{"version":"sha-${s.live}","deployedMinutesAgo":${lastDeploy ? Math.round(ctx.time - lastDeploy.at) : 0}}`, 'ok')
      ctx.print(`# ${s.deploys.length} deploys so far; the last one carried ${lastDeploy ? lastDeploy.n : 0} change${lastDeploy?.n === 1 ? '' : 's'}`, 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
