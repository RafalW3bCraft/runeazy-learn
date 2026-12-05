import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What a CloudFormation stack update does to a resource ──
//
// AWS CloudFormation User Guide and Template Reference: for each updated resource CloudFormation uses one of three
// update behaviours, fixed per property in the resource reference: no interruption, some interruptions, or
// replacement. A replacement creates the new resource first (new physical ID), points dependent resources at it, and
// deletes the old one during UPDATE_COMPLETE_CLEANUP_IN_PROGRESS. UpdateReplacePolicy decides what happens to the old
// one: Delete (the default), Snapshot or Retain; DeletionPolicy does not apply to a replaced resource. A change set
// lists each resource with Action, Replacement (True, False or Conditional) and PolicyAction before anything runs.
// If an update fails, CloudFormation rolls back to the previous working state (UPDATE_ROLLBACK_COMPLETE) and deletes
// the new resources it created. AWS::RDS::DBInstance reference: Tags "No interruption", DBInstanceClass "Some
// interruptions", DBInstanceIdentifier "Replacement"; a replaced DB instance loses its data unless a snapshot is
// restored. Resource B referenced by resource A is updated before A.
//
// Here the stack "orders" has a DB instance OrdersDb holding 40 GiB (this example's size) and an app server that
// reads the database endpoint with GetAtt, so the database is updated first. One update changes one property of
// OrdersDb. Simplifications: the UpdateReplacePolicy shown was set by an earlier update; the failing step is always
// the app server's, after the database step; a rollback of DBInstanceClass is counted as a second interruption
// (the old value is applied again); the replacement starts empty because no DBSnapshotIdentifier is given; update
// times are not modelled.

export interface CfnSetup { change: string; policy: string; fail: boolean }

export const CFN_DATA_GIB = 40
export const CFN_CHANGES: Record<string, { property: string; from: string; to: string; requires: string }> = {
  tags: { property: 'Tags', from: 'team=shop', to: 'team=shop, cost=orders', requires: 'No interruption' },
  class: { property: 'DBInstanceClass', from: 'db.m5.large', to: 'db.m5.xlarge', requires: 'Some interruptions' },
  name: { property: 'DBInstanceIdentifier', from: 'orders-db', to: 'orders-prod', requires: 'Replacement' },
}

export function cfnParams(params: Params): CfnSetup {
  return { change: String(p(params, 'change', 'name')), policy: String(p(params, 'policy', 'Delete')), fail: Boolean(p(params, 'fail', false)) }
}

export function cfnOutcome(s: CfnSetup) {
  const c = CFN_CHANGES[s.change] ?? CFN_CHANGES.name
  const policy = s.policy === 'Snapshot' || s.policy === 'Retain' ? s.policy : 'Delete'
  const replacement = c.requires === 'Replacement'
  const created = replacement ? 1 : 0
  const replaced = replacement && !s.fail ? 1 : 0
  const retained = replaced && policy === 'Retain' ? 1 : 0
  return {
    property: c.property,
    requires: c.requires,
    /** The Replacement field of the change set's ResourceChange. */
    replacement,
    policyAction: replacement ? `ReplaceAnd${policy}` : '',
    status: s.fail ? 'UPDATE_ROLLBACK_COMPLETE' : 'UPDATE_COMPLETE',
    /** New DB instances created during the update, and how many of them the rollback deleted again. */
    created,
    rolledBack: s.fail ? created : 0,
    replaced,
    interruptions: c.requires === 'Some interruptions' ? (s.fail ? 2 : 1) : 0,
    lost: replaced && policy === 'Delete' ? CFN_DATA_GIB : 0,
    snapshots: replaced && policy === 'Snapshot' ? 1 : 0,
    retained,
    instances: 1 + retained,
    /** Data in the database the app server points at after the update. */
    appData: replaced ? 0 : CFN_DATA_GIB,
    oldDb: !replaced ? 'in use' : policy === 'Delete' ? 'deleted' : policy === 'Snapshot' ? 'snapshot, then deleted' : 'retained, outside stack',
    newDb: !replacement ? 'not created' : s.fail ? 'deleted by rollback' : 'empty, in use',
  }
}

/** One update per cycle: change set, execute, the app server step, then cleanup or rollback, then a pause. */
export function cfnCycle(round: number, ctx: SimContext) {
  const s = cfnParams(ctx.params)
  const o = cfnOutcome(s)
  const c = CFN_CHANGES[s.change] ?? CFN_CHANGES.name
  const turn = round % 5
  if (turn === 4) return 1.6
  const queries = (to: string, ok: boolean, tag: string) =>
    ctx.emit({ hops: ['server', to], color: COLORS.request, tag, back: true, backColor: ok ? COLORS.hit : COLORS.miss, delay: 0.2 })
  if (turn === 0) {
    ctx.emit({ hops: ['dev', 'cfn'], color: COLORS.request, tag: 'create-change-set' })
    ctx.emit({ hops: ['cfn', 'dev'], color: o.replacement ? COLORS.miss : COLORS.hit, tag: `Replacement: ${o.replacement ? 'True' : 'False'}`, reply: true, delay: 0.9 })
    queries('db', true, `${CFN_DATA_GIB} GiB`)
    ctx.log('cfn', `change set: Modify OrdersDb, ${c.property} ${c.from} -> ${c.to}; Replacement: ${o.replacement ? `True, PolicyAction: ${o.policyAction}` : 'False'}`, o.replacement ? 'warn' : 'info')
  } else if (turn === 1) {
    ctx.emit({ hops: ['dev', 'cfn'], color: COLORS.request, tag: 'execute-change-set' })
    if (o.replacement) {
      ctx.emit({ hops: ['cfn', 'newdb'], color: COLORS.sync, tag: `create ${c.to}`, delay: 0.7 })
      queries('db', true, `${CFN_DATA_GIB} GiB`)
      ctx.log('cfn', `UPDATE_IN_PROGRESS: ${c.property} requires replacement; creating a new DB instance ${c.to} first`, 'warn')
    } else {
      const some = o.interruptions > 0
      ctx.emit({ hops: ['cfn', 'db'], color: COLORS.sync, tag: `set ${c.property}`, delay: 0.7 })
      queries('db', !some, some ? 'interrupted' : `${CFN_DATA_GIB} GiB`)
      ctx.log('cfn', `UPDATE_IN_PROGRESS: ${c.property} updated in place (${c.requires.toLowerCase()}), same physical ID`, some ? 'warn' : 'info')
    }
  } else if (turn === 2) {
    if (o.replacement || s.fail) ctx.emit({ hops: ['cfn', 'server'], color: COLORS.sync, tag: s.fail ? 'update app server' : 'new endpoint' })
    if (s.fail) {
      ctx.emit({ hops: ['server', 'cfn'], color: COLORS.error, tag: 'UPDATE_FAILED', reply: true, delay: 0.9 })
      queries('db', true, `${CFN_DATA_GIB} GiB`)
      ctx.log('cfn', 'AppServer UPDATE_FAILED: the stack update fails and CloudFormation starts rolling back', 'err')
    } else {
      queries(o.replacement ? 'newdb' : 'db', !o.replacement, o.replacement ? '0 GiB' : `${CFN_DATA_GIB} GiB`)
      if (o.replacement) ctx.log('cfn', `AppServer now points at ${c.to}: a new, empty DB instance`, 'warn')
    }
  } else if (s.fail) {
    if (o.replacement) ctx.emit({ hops: ['cfn', 'newdb'], color: COLORS.sync, tag: `delete ${c.to}` })
    else ctx.emit({ hops: ['cfn', 'db'], color: COLORS.sync, tag: `restore ${c.property}` })
    queries('db', o.interruptions === 0, o.interruptions ? 'interrupted' : `${CFN_DATA_GIB} GiB`)
    ctx.log('cfn', `UPDATE_ROLLBACK_COMPLETE: back to ${c.from}${o.replacement ? `; the new DB instance ${c.to} is deleted, ${c.from} keeps its ${CFN_DATA_GIB} GiB` : ''}`, 'ok')
  } else if (o.replacement) {
    const act = o.lost ? `delete ${c.from}` : o.snapshots ? 'snapshot, then delete' : 'retain (skip delete)'
    ctx.emit({ hops: ['cfn', 'db'], color: o.lost ? COLORS.error : COLORS.sync, tag: act, ...(o.lost ? { dropAt: 1 } : {}) })
    queries('newdb', false, '0 GiB')
    ctx.log('cfn', `UPDATE_COMPLETE_CLEANUP_IN_PROGRESS: old DB instance ${c.from}: ${o.oldDb}${o.lost ? `; ${o.lost} GiB lost` : ''}`, o.lost ? 'err' : 'ok')
  } else {
    queries('db', true, `${CFN_DATA_GIB} GiB`)
    ctx.log('cfn', `UPDATE_COMPLETE: OrdersDb ${c.property} is ${c.to}`, 'ok')
  }
  return 1.5
}

export function cfnStats(ctx: SimContext): Stat[] {
  const s = cfnParams(ctx.params)
  const o = cfnOutcome(s)
  return [
    { node: 'db', label: 'Data lost', value: `${o.lost} GiB`, num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'db', label: 'Old database', value: o.oldDb, tone: o.lost ? 'bad' : 'neutral' },
    { node: 'db', label: 'Snapshots kept', value: String(o.snapshots), num: o.snapshots },
    { node: 'cfn', label: 'Stack status', value: o.status, tone: s.fail ? 'bad' : 'good' },
    { node: 'cfn', label: 'Replacement', value: o.replacement ? 'True' : 'False', tone: o.replacement ? 'bad' : 'good' },
    { node: 'cfn', label: 'Resources replaced', value: String(o.replaced), num: o.replaced },
    { node: 'newdb', label: 'New database', value: o.newDb },
    { node: 'newdb', label: 'DB instances after update', value: String(o.instances), num: o.instances },
    { node: 'server', label: 'Data the app sees', value: `${o.appData} GiB`, num: o.appData, tone: o.appData ? 'good' : 'bad' },
    { node: 'server', label: 'Interruptions', value: String(o.interruptions), num: o.interruptions, tone: o.interruptions ? 'bad' : 'good' },
    { node: 'dev', label: 'Update requires', value: o.requires },
  ]
}

export function cfnConfig(ctx: SimContext): ConfigFile[] {
  const s = cfnParams(ctx.params)
  const o = cfnOutcome(s)
  const c = CFN_CHANGES[s.change] ?? CFN_CHANGES.name
  const policy = o.policyAction ? o.policyAction.slice('ReplaceAnd'.length) : s.policy === 'Snapshot' || s.policy === 'Retain' ? s.policy : 'Delete'
  const edit = c.property === 'Tags'
    ? `    Tags:\n      - { Key: team, Value: shop }\n+     - { Key: cost, Value: orders }`
    : `-   ${c.property}: ${c.from}\n+   ${c.property}: ${c.to}`
  return [
    { node: 'dev', path: 'orders.yaml (the edit)', text: `OrdersDb:\n  Type: AWS::RDS::DBInstance\n  UpdateReplacePolicy: ${policy}\n  Properties:\n${edit}\n# Update requires: ${c.requires}` },
    { node: 'cfn', path: 'describe-change-set (summary)', text: `LogicalResourceId: OrdersDb\nAction: Modify\nReplacement: ${o.replacement ? 'True' : 'False'}${o.policyAction ? `\nPolicyAction: ${o.policyAction}` : ''}\nStack status after execute: ${o.status}` },
    { node: 'db', path: 'this example', text: `OrdersDb holds ${CFN_DATA_GIB} GiB\nold DB instance: ${o.oldDb}\nnew DB instance: ${o.newDb}\ndata lost: ${o.lost} GiB, the app sees ${o.appData} GiB` },
  ]
}
