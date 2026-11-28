import { TryFlag } from '../practise/TryFlag'
import { TryMargin } from '../practise/TryMargin'
import { TryStrip } from '../practise/TryStrip'
import { useTryNext } from '../practise/useTryNext'
import { PhoneWords } from '../practise/PhoneWords'
import { RunBand } from '../practise/RunBand'
import { PhoneControls } from '../practise/PhoneControls'
import { Caption } from '../frame/Caption'
import type { Screen } from './types'

function TryCaption() {
  return <Caption claim="Live system" kicker={<TryFlag />} />
}

/**
 * Practise, Try it (03, 12, 14, 18): the experiments' loop in the margin and the live system's controls and Break it
 * in the strip; the Sandbox (every control, no task); a topic's challenges and its code lab and terminal. On a phone
 * (06, 18 phone): the words, the run band, the parts and the controls.
 */
const TryScreen: Screen = {
  kind: 'live',
  Caption: TryCaption,
  Margin: TryMargin,
  Strip: TryStrip,
  useNext: useTryNext,
  regions: { strip: 'is-play' },
  labels: { stage: 'The live system', margin: 'The experiment', strip: 'Controls of the live system' },
  phone: { Words: PhoneWords, Run: RunBand, Controls: PhoneControls },
}
export default TryScreen
