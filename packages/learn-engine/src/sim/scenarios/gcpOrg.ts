import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Organization policy inheritance down the resource hierarchy ──
//
// Resource Manager, "About resource hierarchy": every resource except the top one has exactly one parent: the
// organization at the root, optional folders, then projects; access and organization policies flow down. Organization
// Policy, "Hierarchy evaluation": a resource with no organization policy inherits from its lowest ancestor that has
// one, or the constraint's Google-managed default; a policy set on a resource supersedes its parent's; with
// inheritFromParent: true the parent's effective policy is inherited and merged for list rules, and DENY values always
// take precedence; default behaviour is never merged; reset (RestoreDefault) returns the resource to the constraint
// default and its children inherit that. "Restrict resource locations": gcp.resourceLocations is a legacy managed
// constraint with list rules that allows every location by default and takes value groups such as
// in:europe-locations. "Move a project": a moved project inherits organization policies from its new parent.
//
// Here the organization example.com has a folder (americas) holding the project us-shop, and a project analytics that
// sits under the organization or, when moved, in the folder. Each project's team tries to create one VM in
// europe-west1, one in us-central1 and one in asia-south1: this example's workload. Simplifications: one constraint;
// three value groups; projects set no policy of their own; rules have no tag conditions; the readings are the state
// after a change has taken effect (Google says up to 15 minutes); IAM is assumed to allow every create; resources
// that already exist are not modelled (a new policy is not retroactive).

export interface GorgSetup { org: string; folder: string; moved: boolean }

export const GORG_LOCATIONS = [
  { id: 'europe', name: 'Europe', group: 'in:europe-locations', region: 'europe-west1', zone: 'europe-west1-b' },
  { id: 'us', name: 'US', group: 'in:us-locations', region: 'us-central1', zone: 'us-central1-a' },
  { id: 'asia', name: 'Asia', group: 'in:asia-locations', region: 'asia-south1', zone: 'asia-south1-a' },
] as const
export type GorgLocation = (typeof GORG_LOCATIONS)[number]['id']

/** A list-rule policy: `allowed` null means no allow list was given, so anything not denied is allowed. */
export interface GorgPolicy { allowed: GorgLocation[] | null; denied: GorgLocation[] }

const DEFAULT: GorgPolicy = { allowed: null, denied: [] }
const ORG_POLICY: Record<string, GorgPolicy | undefined> = {
  'allow-eu': { allowed: ['europe'], denied: [] },
  'deny-us': { allowed: null, denied: ['us'] },
}
const FOLDER_ALLOWS: GorgPolicy = { allowed: ['us'], denied: [] }

export function gorgParams(params: Params): GorgSetup {
  return { org: String(p(params, 'org', 'allow-eu')), folder: String(p(params, 'folder', 'none')), moved: Boolean(p(params, 'moved', false)) }
}

/** inheritFromParent: true. Allowed lists and denied lists are each joined; a denied value stays denied. */
export function gorgMerge(parent: GorgPolicy, own: GorgPolicy): GorgPolicy {
  const allowed = parent.allowed || own.allowed ? [...new Set([...(parent.allowed ?? []), ...(own.allowed ?? [])])] : null
  return { allowed, denied: [...new Set([...parent.denied, ...own.denied])] }
}

export function gorgOpen(policy: GorgPolicy): GorgLocation[] {
  return GORG_LOCATIONS.map((l) => l.id).filter((id) => !policy.denied.includes(id) && (policy.allowed === null || policy.allowed.includes(id)))
}

function names(open: GorgLocation[]) {
  if (open.length === GORG_LOCATIONS.length) return 'All locations'
  if (!open.length) return 'Nothing'
  return GORG_LOCATIONS.filter((l) => open.includes(l.id)).map((l) => l.name).join(', ')
}

export function gorgOutcome(s: GorgSetup) {
  const orgSet = ORG_POLICY[s.org]
  const orgPolicy = orgSet ?? DEFAULT
  // The folder: no policy inherits; reset is the constraint default; replace is its own list; merge joins the
  // organization's policy when one is set (a default is never merged).
  const folderPolicy = s.folder === 'reset' ? DEFAULT
    : s.folder === 'replace' ? FOLDER_ALLOWS
    : s.folder === 'merge' ? (orgSet ? gorgMerge(orgSet, FOLDER_ALLOWS) : FOLDER_ALLOWS)
    : orgPolicy
  const folderFrom = s.folder === 'reset' ? 'constraint default' : s.folder === 'replace' ? 'folder' : s.folder === 'merge' ? (orgSet ? 'organization + folder' : 'folder') : orgSet ? 'organization' : 'constraint default'
  const orgOpen = gorgOpen(orgPolicy)
  const folderOpen = gorgOpen(folderPolicy)
  const shopOpen = folderOpen
  const analyticsOpen = s.moved ? folderOpen : orgOpen
  const created = shopOpen.length + analyticsOpen.length
  return {
    orgPolicy, folderPolicy, folderFrom, orgOpen, folderOpen, shopOpen, analyticsOpen,
    orgAllows: names(orgOpen), folderAllows: names(folderOpen),
    shop: shopOpen.length, analytics: analyticsOpen.length,
    created, denied: GORG_LOCATIONS.length * 2 - created,
    usVm: shopOpen.includes('us'),
    asia: Number(shopOpen.includes('asia')) + Number(analyticsOpen.includes('asia')),
  }
}

/** The same, as it reads in a sentence or on a packet: "any location", "Europe + US only", "no location". */
const tagOf = (policy: GorgPolicy) => {
  const open = gorgOpen(policy)
  if (open.length === GORG_LOCATIONS.length) return 'any location'
  return open.length ? GORG_LOCATIONS.filter((l) => open.includes(l.id)).map((l) => l.name).join(' + ') + ' only' : 'no location'
}

/** Each cycle: both teams try their three creates, then the policies are shown flowing down, then a pause. */
export function gorgCycle(round: number, ctx: SimContext) {
  const s = gorgParams(ctx.params)
  const o = gorgOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    for (const [node, open, id] of [['shop', o.shopOpen, 'us-shop'], ['analytics', o.analyticsOpen, 'analytics']] as const) {
      const refused = GORG_LOCATIONS.filter((l) => !open.includes(l.id))
      ctx.emit({ hops: ['dev', node], color: COLORS.request, tag: '3 VM creates', back: open.length > 0, backColor: COLORS.hit, backTag: `${open.length} created` })
      if (refused.length) ctx.emit({ hops: [node, 'dev'], color: COLORS.error, tag: `${refused.length} denied`, reply: true, delay: 1.1 })
      const first = refused[0]
      ctx.log(node, first
        ? `Location ZONE:${first.zone} violates constraint constraints/gcp.resourceLocations on the resource projects/${id}/zones/${first.zone}/instances/vm-1 (${refused.length} of 3 creates denied)`
        : `compute.instances.insert: 3 of 3 VMs created in ${id}`, refused.length ? 'err' : 'ok')
    }
  } else {
    ctx.emit({ hops: ['org', 'folder'], color: COLORS.sync, tag: s.folder === 'reset' || s.folder === 'replace' ? 'not inherited' : tagOf(o.orgPolicy) })
    ctx.emit({ hops: ['folder', 'shop'], color: COLORS.sync, tag: tagOf(o.folderPolicy), delay: 0.6 })
    ctx.emit({ hops: [s.moved ? 'folder' : 'org', 'analytics'], color: COLORS.sync, tag: tagOf(s.moved ? o.folderPolicy : o.orgPolicy), delay: 0.6 })
    ctx.log('folder', `effective gcp.resourceLocations at the americas folder allows ${tagOf(o.folderPolicy)} (from ${o.folderFrom})`, 'info')
  }
  return 1.3
}

export function gorgStats(ctx: SimContext): Stat[] {
  const s = gorgParams(ctx.params)
  const o = gorgOutcome(s)
  return [
    { node: 'dev', label: 'Creates denied', value: `${o.denied} of 6`, num: o.denied },
    { node: 'shop', label: 'us-shop VM in us-central1', value: o.usVm ? 'Created' : 'Denied', tone: o.usVm ? 'good' : 'bad' },
    { node: 'shop', label: 'us-shop open locations', value: `${o.shop} of 3`, num: o.shop },
    { node: 'analytics', label: 'analytics open locations', value: `${o.analytics} of 3`, num: o.analytics },
    { node: 'analytics', label: 'analytics parent', value: s.moved ? 'Americas folder' : 'Organization' },
    { node: 'folder', label: 'Folder allows', value: o.folderAllows },
    { node: 'org', label: 'Organization allows', value: o.orgAllows },
    { node: 'org', label: 'Projects open to Asia', value: String(o.asia), num: o.asia, tone: o.asia && s.org === 'allow-eu' ? 'bad' : 'neutral' },
  ]
}

const yaml = (name: string, lines: string[]) => [`name: ${name}/policies/gcp.resourceLocations`, 'spec:', ...lines].join('\n')
const list = (policy: GorgPolicy) => [
  `allowed: ${policy.allowed ? policy.allowed.map((id) => GORG_LOCATIONS.find((l) => l.id === id)!.group).join(', ') : '(no allow list)'}`,
  `denied: ${policy.denied.length ? policy.denied.map((id) => GORG_LOCATIONS.find((l) => l.id === id)!.group).join(', ') : '(none)'}`,
]

export function gorgConfig(ctx: SimContext): ConfigFile[] {
  const s = gorgParams(ctx.params)
  const o = gorgOutcome(s)
  const org = s.org === 'allow-eu' ? yaml('organizations/123456789012', ['  rules:', '  - values:', '      allowedValues:', '      - in:europe-locations'])
    : s.org === 'deny-us' ? yaml('organizations/123456789012', ['  rules:', '  - values:', '      deniedValues:', '      - in:us-locations'])
    : 'No policy set on the organization.\nThe constraint default applies:\nresources can be created in any location.'
  const folder = s.folder === 'merge' ? yaml('folders/456789012345', ['  inheritFromParent: true', '  rules:', '  - values:', '      allowedValues:', '      - in:us-locations'])
    : s.folder === 'replace' ? yaml('folders/456789012345', ['  rules:', '  - values:', '      allowedValues:', '      - in:us-locations'])
    : s.folder === 'reset' ? yaml('folders/456789012345', ['  reset: true'])
    : 'No policy set on the folder.\nIt inherits from its parent.'
  const verdicts = (open: GorgLocation[]) => GORG_LOCATIONS.map((l) => `${l.region}: ${open.includes(l.id) ? 'allowed' : 'denied'}`)
  return [
    { node: 'org', path: 'policy on organizations/123456789012', text: org },
    { node: 'folder', path: 'policy on folders/456789012345 (americas)', text: folder },
    { node: 'shop', path: 'effective policy at us-shop (this model)', text: [`from: ${o.folderFrom}`, ...list(o.folderPolicy), ...verdicts(o.shopOpen)].join('\n') },
    { node: 'analytics', path: 'effective policy at analytics (this model)', text: [`parent: ${s.moved ? 'folders/456789012345' : 'organizations/123456789012'}`, ...list(s.moved ? o.folderPolicy : o.orgPolicy), ...verdicts(o.analyticsOpen)].join('\n') },
  ]
}
