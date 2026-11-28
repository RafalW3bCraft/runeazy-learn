import type { Level } from '@runeazy/learn-engine/types'
import roads from '@runeazy/learn-content/lessons/roadmaps.json'

/** How many of the four bars a level fills. */
export const LEVEL_BARS: Record<Level, number> = { beginner: 1, associate: 2, professional: 3, expert: 4 }

/** The level's four bars, the ones up to it filled with ink. */
export function LevelBars({ level }: { level: Level }) {
  return (
    <span className="lvl" data-l={LEVEL_BARS[level]} aria-hidden>
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}

/** The goal of a level's road ("Understand the building blocks"). */
export const roadGoal = (level: Level) => (roads as Record<string, { goal?: string }>)[level]?.goal ?? ''
