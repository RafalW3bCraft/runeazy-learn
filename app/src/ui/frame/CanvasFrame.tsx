import { cls } from '@runeazy/learn-engine/lib/cls'
import { Bar } from '../bar/Bar'
import type { Screen } from '../screens/types'
import { StagePane } from './StagePane'
import { PracticeFooter } from '../design/PracticeFooter'

/** The design canvas in the frame (screen 17): the bar, the canvas's toolbar in the lane's place, the floor on the stage, the margin, the strip, the title block. */
export function CanvasFrame({ name, screen }: { name: string; screen: Screen }) {
  const { Lane, Margin, Strip } = screen
  return (
    <div className="frame" data-kind={screen.kind} data-screen={name}>
      <Bar />
      <nav className="lane is-cat" aria-label="The design">
        {Lane && <Lane />}
      </nav>
      <StagePane screen={screen} />
      <aside className={cls('margin', screen.regions?.margin)} aria-label={screen.labels?.margin}>
        <Margin />
      </aside>
      <section className={cls('strip', screen.regions?.strip)} aria-label={screen.labels?.strip}>
        <Strip />
      </section>
      <PracticeFooter />
    </div>
  )
}
