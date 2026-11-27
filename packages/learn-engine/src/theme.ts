import type { MessageKind } from './types'

/** The two themes: 'dark' is the server room (the default), 'light' the whiteboard. The engine draws the stage in either;
 *  the app decides which (src/lib/theme.ts saves and applies the visitor's choice). */
export type Theme = 'light' | 'dark'
export type { MessageKind }

/** The sheet on screen now (paper where there is no page, as in the tests). */
export function themeNow(): Theme {
  try {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/**
 * Colours the 3D stage draws itself with; everything in the DOM around it uses the tokens. The stage is the same
 * drawing on both sheets: one ink for the grid, the outlines of the parts and the connections, on paper or on the
 * blueprint. Only messages and failures bring other colours in.
 */
export interface StageColors {
  /** The one ink colour of the drawing. */
  ink: string
  /** How strong the floor's grid lines are (0 to 1). */
  grid: number
  /** Connections between parts: the ink, a little lighter. */
  edge: string
  /** The three visible faces of a part: top, lower left, lower right. */
  faces: [top: string, left: string, right: string]
  /** Small details on the parts: status lights, the picture on a screen. */
  accent: string
  /** The soft shadow under each part. */
  shadow: string
  shadowOpacity: number
}

/** The stage palette (`--stage-*` in tokens.css): the whiteboard's white parts, and the server room's graphite racks with indigo lights. */
export const STAGE: Record<Theme, StageColors> = {
  light: { ink: '#161d27', edge: '#7a8596', faces: ['#ffffff', '#e9edf2', '#d6dde5'], grid: 0.07, accent: '#161d27', shadow: '#161d27', shadowOpacity: 0.12 },
  dark: { ink: '#b3bcc6', edge: '#6c7580', faces: ['#3d434c', '#31363e', '#2a2f36'], grid: 0.05, accent: '#9aa2ff', shadow: '#000000', shadowOpacity: 0.4 },
}

/** The colour of each kind of message on each sheet (DESIGN.md 5, "The message code"). */
export const MESSAGE: Record<Theme, Record<MessageKind, string>> = {
  light: { request: '#0a0b12', answer: '#1e9a52', slow: '#d96c08', background: '#12a3c4', failed: '#df3340' },
  dark: { request: '#f5f6fa', answer: '#45d483', slow: '#ff7f50', background: '#3fd0ee', failed: '#ff5466' },
}
