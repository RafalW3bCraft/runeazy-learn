import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Machine learning: a spam filter that learns a score, and the threshold that turns it into a decision ──
//
// A million emails a day, half of them spam (an assumption). Each model gives every email a spam score; spam and
// legitimate mail scores are modelled as normal distributions with standard deviation 0.12. Hand-written rules
// separate them weakly (means 0.62 and 0.38); a learned model separates them well (0.80 and 0.20), as learned
// filters weigh thousands of signals together. When spammers adapt, their messages start to look legitimate to a
// model trained on old examples (spam mean falls to 0.50); retraining on new examples restores the separation.
// Every email scoring above the threshold is blocked. All numbers are illustrations, not Gmail's.

export const PER_DAY = 1_000_000
export const SPAM_SHARE = 0.5
export const SD = 0.12
export interface SpamSetup { model: string; adapt: string; retrain: string; threshold: number }

export function spamParams(params: Params): SpamSetup {
  return {
    model: String(p(params, 'model', 'rules')),
    adapt: String(p(params, 'adapt', 'no')),
    retrain: String(p(params, 'retrain', 'no')),
    threshold: Number(p(params, 'threshold', 0.5)),
  }
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 via erf). */
function phi(z: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2)
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

export function spamOutcome(s: SpamSetup) {
  let muSpam = s.model === 'learned' ? 0.8 : 0.62
  const muHam = s.model === 'learned' ? 0.2 : 0.38
  if (s.adapt === 'yes' && !(s.model === 'learned' && s.retrain === 'yes')) muSpam = s.model === 'learned' ? 0.5 : 0.45
  const spamBlocked = 1 - phi((s.threshold - muSpam) / SD)
  const hamBlocked = 1 - phi((s.threshold - muHam) / SD)
  const spam = PER_DAY * SPAM_SHARE
  const ham = PER_DAY - spam
  return {
    muSpam, muHam,
    spamBlockedPct: Math.round(spamBlocked * 1000) / 10,
    hamBlockedPct: Math.round(hamBlocked * 10000) / 100,
    spamInbox: Math.round(spam * (1 - spamBlocked)),
    goodLost: Math.round(ham * hamBlocked),
  }
}

/** Emails are scored; the threshold decides inbox or spam folder. */
export function spamCycle(round: number, ctx: SimContext) {
  const s = spamParams(ctx.params)
  const o = spamOutcome(s)
  ctx.emit({ hops: ['mail', 'model', 'threshold', 'spamfolder'], color: COLORS.error, tag: `${o.spamBlockedPct}% of spam blocked` })
  ctx.emit({ hops: ['mail', 'model', 'threshold', 'inbox'], color: COLORS.hit, tag: 'legitimate mail', delay: 0.4 })
  if (o.spamInbox > 1000) ctx.emit({ hops: ['threshold', 'inbox'], color: COLORS.miss, tag: `${o.spamInbox.toLocaleString('en-GB')} spam a day`, delay: 0.8 })
  if (o.goodLost > 100) ctx.emit({ hops: ['threshold', 'spamfolder'], color: COLORS.miss, tag: `${o.goodLost.toLocaleString('en-GB')} good mails lost`, delay: 1 })
  if (s.adapt === 'yes' && round % 2 === 1) ctx.log('model', s.model === 'learned' && s.retrain === 'yes' ? 'retrained on new spam: the model recognises it again' : 'spammers changed tactics: their mail now scores like legitimate mail', s.retrain === 'yes' && s.model === 'learned' ? 'ok' : 'warn')
  ctx.log('threshold', `threshold ${s.threshold}: ${o.spamInbox.toLocaleString('en-GB')} spam reach inboxes, ${o.goodLost.toLocaleString('en-GB')} good mails blocked, per million`, 'info')
  return 2.6
}

export function spamStats(ctx: SimContext): Stat[] {
  const s = spamParams(ctx.params)
  const o = spamOutcome(s)
  return [
    { node: 'spamfolder', label: 'Spam blocked', value: `${o.spamBlockedPct}%`, num: o.spamBlockedPct, tone: o.spamBlockedPct >= 99 ? 'good' : 'bad' },
    { node: 'inbox', label: 'Spam in inboxes a day', value: o.spamInbox.toLocaleString('en-GB'), num: o.spamInbox, tone: o.spamInbox > 5000 ? 'bad' : 'neutral' },
    { node: 'spamfolder', label: 'Good mail blocked', value: `${o.hamBlockedPct}%`, num: o.hamBlockedPct, tone: o.hamBlockedPct > 1 ? 'bad' : 'good' },
    { node: 'inbox', label: 'Good mails lost a day', value: o.goodLost.toLocaleString('en-GB'), num: o.goodLost },
    { node: 'model', label: 'Average spam score', value: o.muSpam.toFixed(2), num: o.muSpam },
  ]
}

export function spamConfig(ctx: SimContext): ConfigFile[] {
  const s = spamParams(ctx.params)
  const o = spamOutcome(s)
  return [
    { node: 'model', path: 'model', text: `${s.model === 'learned' ? 'learned from labelled examples' : 'hand-written rules'}\naverage score: spam ${o.muSpam.toFixed(2)}, legitimate ${o.muHam.toFixed(2)} (spread 0.12)\nspammers adapted: ${s.adapt}${s.model === 'learned' ? `, retrained: ${s.retrain}` : ''}` },
    { node: 'threshold', path: 'decision', text: `block if score > ${s.threshold}\nspam blocked: ${o.spamBlockedPct}%\ngood mail blocked: ${o.hamBlockedPct}%\nper ${PER_DAY.toLocaleString('en-GB')} emails, half spam (assumed)` },
  ]
}
