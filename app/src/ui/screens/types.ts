import type { FC, ReactNode } from 'react'

/**
 * THE SCREEN CONTRACT (docs/FRAME.md). Every screen of the app is one module that default-exports a Screen; the frame
 * (src/ui/frame/) draws the bar, the lane, the stage with its bands and key line, the margin, the strip and the
 * title block around it, and puts the screen's slots in them. Frozen: a package changes only its own screen files.
 */
export type ScreenKind = 'live' | 'narrated' | 'plain'

/** What the title block (and the phone's BottomGo) says and does: the position line, Back, the one Next, Then. */
export interface NextSpec {
  /** 'Caching', 'Try it', 'Experiment 2 of 5', 'Watch': the last one is drawn bold. */
  position: string[]
  /** Positional labels already shown by the stage caption. */
  positionInCaption?: string[]
  back?: { label: string; name?: string; icon?: 'back' | 'review' | 'topics'; onClick: () => void; disabled?: boolean }
  /** `waiting`: drawn dashed and not pressable (a guess not made yet); `small` then says what it waits for. */
  next: { small: string; large: string; onClick?: () => void; waiting?: boolean }
  /** "Then **lead** rest". */
  then?: { lead: string; rest?: string }
}

export interface Screen {
  /** The kind of visual shown on the stage. */
  kind: ScreenKind
  /** The visual's heading and optional explanation or live status. */
  Caption?: FC
  /** Replaces the default stage drawing (the topic's <Scene>): Inside boards, the canvas. */
  Stage?: FC
  /** The left part of the key line (default: the topic's legend as KeyItems). */
  Key?: FC
  /** Show 3D / Sequence in the key line. */
  sequence?: boolean
  /** The reading pane, with optional Teacher guidance below its heading. */
  Margin: FC<{ children?: ReactNode }>
  /** The strip's content (inside section.strip). */
  Strip: FC
  /** Drives the title block and the phone's BottomGo. A hook: called once per render of the title block. */
  useNext: () => NextSpec
  /** HomeFrame and CanvasFrame only: the lane-height bar under the bar (nav.lane.is-cat). */
  Lane?: FC
  /** HomeFrame only: the contents (inside main.contents). */
  Contents?: FC
  /** The phone's slots (DESIGN.md 2, phone). A screen without them stacks its Margin then its Strip under the camera. */
  phone?: { Top?: FC; Lane?: FC; Words?: Screen['Margin']; Run?: FC; Parts?: FC; Controls?: FC }
  /**
   * Modifier classes for the regions the frame draws, as the mock-ups write them: { strip: 'is-play' } gives
   * section.strip.is-play, { margin: 'margin-pro' } aside.margin.margin-pro. Optional.
   */
  regions?: { stage?: string; margin?: string; strip?: string; contents?: string }
  /** An aria-label for the margin and the strip, as the mock-ups give them ("The experiment"). Optional. */
  labels?: { stage?: string; margin?: string; strip?: string }
}
