import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Tokens: how text becomes the units a language model reads, and how many fit ──
//
// Tokenizers split text into tokens from a fixed vocabulary. Llama 3's tokenizer averages 3.94 characters per token
// on English text, Llama 2's 3.17 (both from the Llama 3 paper). Context windows: 2,048 tokens for GPT-3 and 128K
// (131,072) for Llama 3. Document sizes are illustrations: a 3,000-character page, a 60,000-character report and a
// 500,000-character book. Space is reserved for the model's answer: 500 tokens (assumed).

export const CPT: Record<string, number> = { llama2: 3.17, llama3: 3.94 }
export const WINDOWS: Record<string, number> = { gpt3: 2048, llama3: 131072 }
export const DOCS: Record<string, { label: string; chars: number }> = {
  page: { label: 'a page', chars: 3000 },
  report: { label: 'a report', chars: 60000 },
  book: { label: 'a book', chars: 500000 },
}
export const ANSWER = 500
export interface TokSetup { doc: string; tokenizer: string; window: string }

export function tokParams(params: Params): TokSetup {
  return {
    doc: String(p(params, 'doc', 'page')),
    tokenizer: String(p(params, 'tokenizer', 'llama3')),
    window: String(p(params, 'window', 'gpt3')),
  }
}

export function tokOutcome(s: TokSetup) {
  const d = DOCS[s.doc] ?? DOCS.page
  const cpt = CPT[s.tokenizer] ?? CPT.llama3
  const win = WINDOWS[s.window] ?? WINDOWS.gpt3
  const tokens = Math.round(d.chars / cpt)
  const room = win - ANSWER
  const fits = tokens <= room
  return {
    d, cpt, win, tokens, room, fits,
    pctOfWindow: Math.round((tokens / win) * 100),
    pieces: Math.ceil(tokens / room),
    charsPerWindow: Math.round(room * cpt),
  }
}

/** Text is split into tokens; the tokens must fit the window with room left for the answer. */
export function tokCycle(round: number, ctx: SimContext) {
  const s = tokParams(ctx.params)
  const o = tokOutcome(s)
  ctx.emit({ hops: ['text', 'tokenizer'], color: COLORS.request, tag: `${o.d.chars.toLocaleString('en-GB')} characters` })
  ctx.emit({ hops: ['tokenizer', 'window'], color: o.fits ? COLORS.hit : COLORS.error, tag: `${o.tokens.toLocaleString('en-GB')} tokens`, delay: 0.5, ...(o.fits ? {} : { dropAt: 1, dropTag: `window ${o.win.toLocaleString('en-GB')}` }) })
  if (o.fits) ctx.emit({ hops: ['window', 'model'], color: COLORS.hit, tag: `+ ${ANSWER} for the answer`, delay: 0.9 })
  if (round % 2 === 0) ctx.log('window', o.fits ? `${o.tokens.toLocaleString('en-GB')} tokens fit in ${o.win.toLocaleString('en-GB')} with room to answer` : `${o.tokens.toLocaleString('en-GB')} tokens: split into ${o.pieces} pieces of ${o.room.toLocaleString('en-GB')}`, o.fits ? 'ok' : 'warn')
  return 2.4
}

export function tokStats(ctx: SimContext): Stat[] {
  const s = tokParams(ctx.params)
  const o = tokOutcome(s)
  return [
    { node: 'tokenizer', label: 'Tokens', value: o.tokens.toLocaleString('en-GB'), num: o.tokens },
    { node: 'tokenizer', label: 'Characters per token', value: String(o.cpt), num: o.cpt },
    { node: 'window', label: 'Share of the window', value: `${o.pctOfWindow}%`, num: o.pctOfWindow, tone: o.fits ? 'good' : 'bad' },
    { node: 'window', label: 'Fits with the answer', value: o.fits ? 'yes' : 'no', num: o.fits ? 1 : 0, tone: o.fits ? 'good' : 'bad', ...(o.fits ? {} : { failure: `${o.tokens.toLocaleString('en-GB')} tokens do not fit a ${o.win.toLocaleString('en-GB')}-token window` }) },
    { node: 'model', label: 'Pieces needed', value: String(o.pieces), num: o.pieces },
  ]
}

export function tokConfig(ctx: SimContext): ConfigFile[] {
  const s = tokParams(ctx.params)
  const o = tokOutcome(s)
  return [
    { node: 'tokenizer', path: 'tokenize', text: `${o.d.label}: ${o.d.chars.toLocaleString('en-GB')} characters\n${s.tokenizer === 'llama3' ? 'Llama 3' : 'Llama 2'} tokenizer: ${o.cpt} characters per token\n= ${o.tokens.toLocaleString('en-GB')} tokens` },
    { node: 'window', path: 'context', text: `window: ${o.win.toLocaleString('en-GB')} tokens (${s.window === 'gpt3' ? 'GPT-3' : 'Llama 3'})\nreserved for the answer: ${ANSWER}\nroom for input: ${o.room.toLocaleString('en-GB')} tokens, about ${o.charsPerWindow.toLocaleString('en-GB')} characters` },
  ]
}
