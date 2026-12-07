import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The cloud API: an asynchronous create, a client token for retries, and per-account request token buckets ──
//
// Amazon EC2 Developer Guide, "Ensuring idempotency in Amazon EC2 API requests": a mutating request typically returns
// before the operation's asynchronous workflows have completed, and a retry of a request that succeeded "is completed
// multiple times", creating more resources than intended. RunInstances takes a client token, a unique case-sensitive
// string of up to 64 ASCII characters; a retry with the same token and parameters succeeds without further action;
// the same token with different parameters (other than Region or Availability Zone) fails with
// IdempotentParameterMismatch. RunInstances API reference: if no ClientToken is given, a randomly generated one is
// used. Amazon Builders' Library, "Making retries safe with idempotent APIs" (Malcolm Featonby): the AWS SDK and CLI
// generate a token when the caller gives none and reuse it on their own retries; the reply to a retry is semantically
// equivalent (the same instance, its current state).
// "Request throttling for the Amazon EC2 API": throttled per AWS account per Region with the token bucket algorithm,
// error code RequestLimitExceeded; each API has its own bucket; DescribeInstances without a filter or pagination uses
// the "unfiltered and unpaginated non-mutating" bucket, maximum 50, refill 10 a second; DescribeInstances with a single
// resource ID uses a separate bucket of 500, refill 500 a second. RunInstances has a request bucket of 5, refill 2 a
// second, and a resource bucket of 1000 instances, refill 2 a second. "Eventual consistency in the Amazon EC2 API": a
// describe right after RunInstances may answer InvalidInstanceID.NotFound; that does not mean the instance does not
// exist. botocore's ec2 waiters-2.json: the instance_running waiter polls DescribeInstances every 15 s, 40 attempts.
//
// The story, all this example's: one account and Region; 20 deploy jobs each launch one instance. A network fault
// makes each job's HTTP client give up on its first RunInstances call after EC2 has already launched the instance,
// and the job's own code calls RunInstances again: with the same ClientToken, or (the default here) as a new call,
// which the SDK gives a new random token. Then every job polls DescribeInstances until its instance is running; an
// instance reaches running 32 s after launch.
// Simplifications: the jobs start a second apart, so their RunInstances calls (two per job) stay inside that action's
// own buckets and are not counted; all 20 jobs are counted as polling at the same time; throttled calls are the steady
// excess over the refill rate once the bucket is empty; "seen running" assumes the first poll after 32 s gets through
// (a throttled poll would make it later); the duplicate instances keep running because no job knows about them.

export const CBAPI_JOBS = 20
/** This example's: seconds from RunInstances to the running state. */
export const CBAPI_BOOT_S = 32
/** DescribeInstances buckets from the EC2 throttling page: maximum tokens and refill per second. */
export const CBAPI_BUCKETS: Record<string, { label: string; size: number; refill: number }> = {
  all: { label: 'Unfiltered, all instances', size: 50, refill: 10 },
  id: { label: 'One InstanceId', size: 500, refill: 500 },
}
export interface CbapiSetup { token: boolean; describe: string; poll: number }

export function cbapiParams(params: Params): CbapiSetup {
  const d = String(p(params, 'describe', 'all'))
  const poll = Number(p(params, 'poll', 1))
  return { token: Boolean(p(params, 'token', false)), describe: d === 'id' ? 'id' : 'all', poll: poll > 0 ? poll : 1 }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function cbapiOutcome(s: CbapiSetup) {
  const bucket = CBAPI_BUCKETS[s.describe]
  const launched = s.token ? CBAPI_JOBS : 2 * CBAPI_JOBS
  const duplicates = launched - CBAPI_JOBS
  const runCalls = 2 * CBAPI_JOBS
  const matched = s.token ? CBAPI_JOBS : 0
  const rate = round1(CBAPI_JOBS / s.poll)
  const throttled = round1(Math.max(0, rate - bucket.refill))
  /** Seconds until a full bucket is empty when the jobs call faster than it refills. */
  const emptyAfter = throttled > 0 ? round1(bucket.size / (rate - bucket.refill)) : null
  const seen = Math.ceil(CBAPI_BOOT_S / s.poll) * s.poll
  const pollsPerJob = Math.ceil(CBAPI_BOOT_S / s.poll)
  return { ...s, bucket, launched, duplicates, runCalls, matched, rate, throttled, emptyAfter, seen, pollsPerJob }
}

type Step = (ctx: SimContext) => void

function cbapiSteps(s: CbapiSetup): Step[] {
  const o = cbapiOutcome(s)
  const describe = s.describe === 'id' ? 'DescribeInstances i-0a1b' : 'DescribeInstances (all)'
  const first: Step = (ctx) => {
    ctx.emit({ hops: ['jobs', 'api'], color: COLORS.request, tag: 'RunInstances, token t-1' })
    ctx.emit({ hops: ['api', 'fleet'], color: COLORS.request, tag: 'launch i-0a1b', delay: 0.4 })
    ctx.emit({ hops: ['api', 'jobs'], color: COLORS.hit, tag: 'pending i-0a1b', dropAt: 0.6, dropTag: 'client timed out', delay: 0.6 })
    ctx.log('fleet', 'i-0a1b pending: EC2 launched it', 'info')
    ctx.log('jobs', 'RunInstances: read timeout, no reply', 'warn')
  }
  const retry: Step = (ctx) => {
    if (s.token) {
      ctx.emit({ hops: ['jobs', 'api'], color: COLORS.request, tag: 'RunInstances, token t-1' })
      ctx.emit({ hops: ['api', 'ledger'], color: COLORS.sync, tag: 'token t-1 seen', back: true, backColor: COLORS.hit, backTag: 'i-0a1b', delay: 0.4 })
      ctx.log('ledger', 'ClientToken t-1, same parameters: answer with i-0a1b', 'ok')
      ctx.log('jobs', `retry answered with the same instance: ${o.duplicates} duplicates across ${CBAPI_JOBS} jobs`, 'ok')
    } else {
      ctx.emit({ hops: ['jobs', 'api'], color: COLORS.request, tag: 'RunInstances, token t-2' })
      ctx.emit({ hops: ['api', 'fleet'], color: COLORS.error, tag: 'launch i-0c3d', delay: 0.4 })
      ctx.log('ledger', 'ClientToken t-2 never seen: a new request', 'warn')
      ctx.log('fleet', `i-0c3d pending: a second instance for the same job (${o.duplicates} across ${CBAPI_JOBS} jobs)`, 'err')
    }
  }
  const poll: Step = (ctx) => {
    ctx.emit({ hops: ['jobs', 'api'], color: COLORS.request, tag: describe })
    if (o.throttled > 0) {
      ctx.emit({ hops: ['api', 'bucket'], color: COLORS.request, tag: 'take a token', back: true, backColor: COLORS.error, backTag: 'bucket empty', delay: 0.4 })
      ctx.emit({ hops: ['api', 'jobs'], color: COLORS.error, tag: 'RequestLimitExceeded', delay: 1 })
      ctx.log('bucket', `${o.rate} calls a second, refill ${o.bucket.refill}: empty after ${o.emptyAfter} s, then ${o.throttled} a second refused`, 'err')
    } else {
      ctx.emit({ hops: ['api', 'bucket'], color: COLORS.request, tag: 'take a token', back: true, backColor: COLORS.hit, backTag: 'ok', delay: 0.4 })
      ctx.emit({ hops: ['api', 'jobs'], color: COLORS.hit, tag: 'pending', delay: 1 })
      ctx.log('bucket', `${o.rate} calls a second, refill ${o.bucket.refill}: never empty`, 'ok')
    }
  }
  const running: Step = (ctx) => {
    ctx.emit({ hops: ['jobs', 'api'], color: COLORS.request, tag: describe, back: true, backColor: COLORS.hit, backTag: 'running' })
    ctx.emit({ hops: ['api', 'fleet'], color: COLORS.sync, tag: 'state: running', delay: 0.3 })
    ctx.log('jobs', `running at ${CBAPI_BOOT_S} s, seen at ${o.seen} s (poll every ${s.poll} s, ${o.pollsPerJob} polls a job)`, 'ok')
    if (o.duplicates) ctx.log('fleet', `${o.launched} instances running for ${CBAPI_JOBS} jobs`, 'err')
  }
  return [first, retry, poll, running, () => {}]
}

/** One step of the launch, the retry and the polling per cycle, then a pause before it repeats. */
export function cbapiCycle(round: number, ctx: SimContext) {
  const steps = cbapiSteps(cbapiParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbapiStats(ctx: SimContext): Stat[] {
  const s = cbapiParams(ctx.params)
  const o = cbapiOutcome(s)
  return [
    { node: 'fleet', label: 'Duplicate instances', value: String(o.duplicates), num: o.duplicates, tone: o.duplicates ? 'bad' : 'good', failure: o.duplicates ? 'Retries launched a second instance' : undefined },
    { node: 'fleet', label: 'Instances launched', value: String(o.launched), num: o.launched },
    { node: 'bucket', label: 'Throttled calls per second', value: `${o.throttled}/s`, num: o.throttled, tone: o.throttled ? 'bad' : 'good' },
    { node: 'bucket', label: 'Bucket size', value: String(o.bucket.size), num: o.bucket.size },
    { node: 'bucket', label: 'Bucket refill per second', value: `${o.bucket.refill}/s`, num: o.bucket.refill },
    o.emptyAfter === null
      ? { node: 'bucket', label: 'Bucket empty after', value: 'never', tone: 'good' }
      : { node: 'bucket', label: 'Bucket empty after', value: `${o.emptyAfter} s`, num: o.emptyAfter, tone: 'bad' },
    { node: 'api', label: 'Describe calls per second', value: `${o.rate}/s`, num: o.rate },
    { node: 'api', label: 'RunInstances calls', value: String(o.runCalls), num: o.runCalls },
    { node: 'ledger', label: 'Retries matched by token', value: String(o.matched), num: o.matched, tone: s.token ? 'good' : 'bad' },
    { node: 'jobs', label: 'Seen running after', value: `${o.seen} s`, num: o.seen },
    { node: 'jobs', label: 'Polls per job', value: String(o.pollsPerJob), num: o.pollsPerJob },
  ]
}

export function cbapiConfig(ctx: SimContext): ConfigFile[] {
  const s = cbapiParams(ctx.params)
  const o = cbapiOutcome(s)
  return [{
    node: 'jobs',
    path: 'deploy job (boto3)',
    text: [
      s.token ? 'token = str(uuid.uuid4())  # once per launch' : '# no token: each call gets a new random one',
      'ec2.run_instances(ImageId=ami, InstanceType=t,',
      `    MinCount=1, MaxCount=1${s.token ? ', ClientToken=token' : ''})`,
      '# read timeout -> call run_instances again',
      s.describe === 'id' ? 'ec2.describe_instances(InstanceIds=[iid])' : 'ec2.describe_instances()',
      `time.sleep(${s.poll})`,
    ].join('\n'),
  }, {
    node: 'bucket',
    path: 'EC2 throttling, per account and Region',
    text: [
      `DescribeInstances ${s.describe === 'id' ? 'single resource ID' : 'unfiltered, unpaginated'}: ${o.bucket.size}, refill ${o.bucket.refill}/s`,
      'RunInstances request bucket: 5, refill 2/s',
      'RunInstances resource bucket: 1000 instances, refill 2/s',
      `this example: ${CBAPI_JOBS} jobs / ${s.poll} s = ${o.rate} calls a second`,
      o.throttled ? `${o.throttled} a second refused: RequestLimitExceeded` : 'no call refused',
    ].join('\n'),
  }]
}
