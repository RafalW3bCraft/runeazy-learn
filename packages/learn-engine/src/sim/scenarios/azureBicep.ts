import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What a Bicep deployment does to resources the template leaves out ──
//
// Microsoft Learn, "Azure Resource Manager deployment modes": the Bicep CLI converts a Bicep file to an ARM JSON
// template, and Resource Manager deploys it in incremental mode (the default and the recommended mode) or complete
// mode. Both create what is missing and update what changed. Incremental leaves resources that are in the resource
// group but not in the template unchanged; complete deletes them. Complete mode "is not recommended" and "will be
// gradually deprecated"; to delete resources, use deployment stacks. "Always use the what-if operation before
// deploying a template in complete mode." What-if (Bicep what-if page) changes nothing and reports change types:
// Create, Modify, NoChange, Ignore (exists but not in the template; not deployed or modified) and Delete, which for
// deployments only appears in complete mode. `az deployment group create --confirm-with-what-if` previews and asks
// before it continues. Deployment stacks ("Create and deploy Azure deployment stacks in Bicep"): a stack tracks the
// resources it manages; a resource removed from the template is detached or deleted by actionOnUnmanage (detachAll,
// deleteResources, deleteAll); deny settings and cleanup cover only the stack's managed resources, so resources the
// stack does not manage in the same resource group are not touched. Stack what-if reports Create, Modify, NoChange,
// Delete, Detach and Unsupported. "Deletion of Azure resources for complete mode deployments" lists
// Microsoft.Storage/storageAccounts, Microsoft.OperationalInsights/workspaces, Microsoft.Web/sites and serverFarms
// and Microsoft.KeyVault/vaults as deleted in complete mode.
//
// This example: resource group rg-shop holds an App Service plan, a web app and an old storage account, deployed
// from version 1 of main.bicep, plus a Log Analytics workspace the operations team created by hand in the portal.
// Version 2 changes a tag on the web app, adds a key vault and (with the toggle) removes the storage account.
// Simplifications: for the stack options, version 1 was deployed through the same stack, so the stack manages the
// plan, the web app and the storage account; with what-if on, this example's reviewer cancels when the preview
// deletes anything that was not removed from the template on purpose, and confirms otherwise; resource locks,
// deny settings, child resources and deployment times are not modelled.

export interface BicepSetup { mode: string; remove: boolean; whatif: boolean }

export const BICEP_MODES: Record<string, { label: string; stack: boolean; action: string }> = {
  incremental: { label: 'Incremental', stack: false, action: '' },
  complete: { label: 'Complete', stack: false, action: '' },
  detach: { label: 'Stack, detachAll', stack: true, action: 'detachAll' },
  delete: { label: 'Stack, deleteResources', stack: true, action: 'deleteResources' },
}
/** Resources in rg-shop before the deployment: plan, web app, storage account, log workspace. */
export const BICEP_EXISTING = 4

export function bicepParams(params: Params): BicepSetup {
  return { mode: String(p(params, 'mode', 'incremental')), remove: Boolean(p(params, 'remove', true)), whatif: Boolean(p(params, 'whatif', false)) }
}

export function bicepOutcome(s: BicepSetup) {
  const mode = BICEP_MODES[s.mode] ? s.mode : 'incremental'
  const m = BICEP_MODES[mode]
  // Change type of each resource as what-if would report it.
  const storageChange = !s.remove ? 'NoChange' : mode === 'incremental' ? 'Ignore' : mode === 'complete' ? 'Delete' : mode === 'detach' ? 'Detach' : 'Delete'
  const logsChange = mode === 'complete' ? 'Delete' : m.stack ? 'not in stack' : 'Ignore'
  const previewDeletes = (storageChange === 'Delete' ? 1 : 0) + (logsChange === 'Delete' ? 1 : 0)
  const unexpected = logsChange === 'Delete' ? 1 : 0
  const cancelled = s.whatif && unexpected > 0
  const ran = !cancelled
  const deleted = ran ? previewDeletes : 0
  const created = ran ? 1 : 0
  const modified = ran ? 1 : 0
  const storageGone = ran && storageChange === 'Delete'
  const logsGone = ran && logsChange === 'Delete'
  const orphaned = ran && (storageChange === 'Ignore' || storageChange === 'Detach') ? 1 : 0
  return {
    mode, label: m.label, stack: m.stack, action: m.action,
    storageChange, logsChange,
    /** Delete change types in the what-if result (only reported when what-if runs). */
    previewDeletes,
    unexpected,
    result: cancelled ? 'Cancelled at what-if' : 'Succeeded',
    created, modified, deleted,
    untouched: BICEP_EXISTING - modified - deleted,
    /** Removed from the template but still in the resource group, outside any template or stack. */
    orphaned,
    mistakes: logsGone ? 1 : 0,
    templateResources: s.remove ? 3 : 4,
    storage: !ran ? 'kept (not deployed)' : !s.remove ? 'kept, in template' : storageGone ? 'deleted' : storageChange === 'Detach' ? 'detached, still exists' : 'left, unmanaged',
    logs: logsGone ? 'deleted' : 'kept',
    webApp: ran ? 'Modify: tag' : 'unchanged',
  }
}

/** One deployment per cycle: submit (and preview), update the web app, the two resources outside the template, a summary, a pause. */
export function bicepCycle(round: number, ctx: SimContext) {
  const s = bicepParams(ctx.params)
  const o = bicepOutcome(s)
  const turn = round % 5
  if (turn === 4) return 1.6
  const cmd = o.stack ? 'az stack group create' : 'az deployment group create'
  if (turn === 0) {
    ctx.emit({ hops: ['dev', 'arm'], color: COLORS.request, tag: s.whatif ? `${o.stack ? 'stack-whatif' : 'what-if'}` : cmd })
    if (s.whatif) {
      ctx.emit({ hops: ['arm', 'dev'], color: o.unexpected ? COLORS.miss : COLORS.hit, tag: `${o.previewDeletes} to delete`, reply: true, delay: 0.9 })
      ctx.log('arm', `what-if: 1 create, 1 modify, ${o.previewDeletes} delete; storage account ${o.storageChange}, log workspace ${o.logsChange}`, o.unexpected ? 'warn' : 'info')
    } else {
      ctx.log('arm', `${cmd} (${o.label}): main.bicep converted to an ARM JSON template and deployed`, 'info')
    }
  } else if (turn === 1) {
    if (o.result !== 'Succeeded') {
      ctx.emit({ hops: ['dev', 'arm'], color: COLORS.miss, tag: 'n: cancel' })
      ctx.log('dev', 'the preview deletes log-ops, which no template ever held: the reviewer answers n and nothing is deployed', 'warn')
    } else {
      if (s.whatif) ctx.emit({ hops: ['dev', 'arm'], color: COLORS.request, tag: 'y: deploy' })
      ctx.emit({ hops: ['arm', 'app'], color: COLORS.sync, tag: 'Modify: tag', delay: s.whatif ? 0.6 : 0 })
      ctx.log('arm', 'web app app-shop updated (tag); key vault kv-shop created; plan-shop unchanged', 'ok')
    }
  } else if (turn === 2) {
    if (o.result !== 'Succeeded') {
      ctx.log('storage', 'stshopold and log-ops untouched: the deployment did not run', 'info')
      return 1.2
    }
    const sc = o.storageChange
    if (sc === 'Delete') ctx.emit({ hops: ['arm', 'storage'], color: o.mode === 'complete' ? COLORS.error : COLORS.miss, tag: 'delete', ...(o.mode === 'complete' ? { dropAt: 1 } : {}) })
    else if (sc === 'Detach') ctx.emit({ hops: ['arm', 'storage'], color: COLORS.sync, tag: 'detach' })
    if (o.logsChange === 'Delete') ctx.emit({ hops: ['arm', 'logs'], color: COLORS.error, tag: 'delete', dropAt: 1, delay: 0.4 })
    ctx.log('storage', `stshopold: ${o.storage}`, sc === 'Ignore' || sc === 'Detach' ? 'warn' : 'info')
    ctx.log('logs', `log-ops (made in the portal): ${o.logs}`, o.mistakes ? 'err' : 'ok')
  } else {
    ctx.emit({ hops: ['arm', 'dev'], color: o.mistakes ? COLORS.error : COLORS.hit, tag: o.result, reply: true })
    ctx.log('arm', `${o.result}: ${o.created} created, ${o.modified} modified, ${o.deleted} deleted, ${o.untouched} untouched; orphaned ${o.orphaned}, deleted by mistake ${o.mistakes}`, o.mistakes ? 'err' : o.orphaned ? 'warn' : 'ok')
  }
  return 1.5
}

export function bicepStats(ctx: SimContext): Stat[] {
  const s = bicepParams(ctx.params)
  const o = bicepOutcome(s)
  return [
    { node: 'storage', label: 'Orphaned resources', value: String(o.orphaned), num: o.orphaned, tone: o.orphaned ? 'bad' : 'good' },
    { node: 'storage', label: 'Storage account', value: o.storage, tone: o.orphaned ? 'bad' : 'neutral' },
    { node: 'logs', label: 'Deleted by mistake', value: String(o.mistakes), num: o.mistakes, tone: o.mistakes ? 'bad' : 'good' },
    { node: 'logs', label: 'Log workspace', value: o.logs, tone: o.mistakes ? 'bad' : 'good' },
    { node: 'arm', label: 'Deployment result', value: o.result, tone: o.result === 'Succeeded' ? 'good' : 'neutral' },
    s.whatif
      ? { node: 'arm', label: 'What-if deletes', value: String(o.previewDeletes), num: o.previewDeletes, tone: o.unexpected ? 'bad' : 'neutral' }
      : { node: 'arm', label: 'What-if deletes', value: 'not run' },
    { node: 'arm', label: 'Resources deleted', value: String(o.deleted), num: o.deleted, tone: o.mistakes ? 'bad' : 'neutral' },
    { node: 'arm', label: 'Resources created', value: String(o.created), num: o.created },
    { node: 'arm', label: 'Left untouched', value: String(o.untouched), num: o.untouched },
    { node: 'app', label: 'Web app', value: o.webApp },
    { node: 'app', label: 'Resources modified', value: String(o.modified), num: o.modified },
    { node: 'dev', label: 'Removed from template', value: String(s.remove ? 1 : 0), num: s.remove ? 1 : 0 },
  ]
}

export function bicepConfig(ctx: SimContext): ConfigFile[] {
  const s = bicepParams(ctx.params)
  const o = bicepOutcome(s)
  const command = o.stack
    ? `az stack group create \\\n  --name shop-stack \\\n  --resource-group rg-shop \\\n  --template-file main.bicep \\\n  --action-on-unmanage ${o.action} \\\n  --deny-settings-mode none`
    : `az deployment group create \\\n  --resource-group rg-shop \\\n  --template-file main.bicep \\\n  --mode ${o.mode === 'complete' ? 'Complete' : 'Incremental'}${s.whatif ? ' \\\n  --confirm-with-what-if' : ''}`
  const storage = s.remove ? `- resource old 'Microsoft.Storage/storageAccounts@2025-06-01' = {...}` : `  resource old 'Microsoft.Storage/storageAccounts@2025-06-01' = {...}`
  return [
    { node: 'dev', path: 'main.bicep (version 2, the edit)', text: `  resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {...}\n  resource app 'Microsoft.Web/sites@2023-12-01' = {\n~   tags: { team: 'shop', release: '2' }\n  }\n+ resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {...}\n${storage}` },
    { node: 'arm', path: o.stack ? 'stack command' : 'deployment command', text: command + (o.stack && s.whatif ? '\n# previewed first with az stack-whatif group create' : '') },
    { node: 'storage', path: 'this example: what-if per resource', text: `kv-shop       Create\napp-shop      Modify\nplan-shop     NoChange\nstshopold     ${o.storageChange}\nlog-ops       ${o.logsChange}\nresult: ${o.result}` },
  ]
}
