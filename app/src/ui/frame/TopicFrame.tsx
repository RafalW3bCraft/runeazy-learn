import '../../styles/topic.css'
import { screenNow, useAppStore } from '../../store/useAppStore'
import { KeysSheet } from '../bar/KeysSheet'
import { SCREENS } from '../screens'
import { RegionOutline } from '../useStageRegion'
import { AppFrame } from './AppFrame'
import { ActivityIndex } from './ActivityIndex'
import { CanvasFrame } from './CanvasFrame'
import { PhoneFrame } from './PhoneFrame'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** Screen slots and the renderer are kept out of the catalogue's initial dependency graph. */
export default function TopicFrame() {
  const name = useAppStore(screenNow)
  const phone = useIsPhone()
  if (name === 'landing') return null
  if (name === 'outline') return <><ActivityIndex phone={phone} /><KeysSheet /></>
  const Frame = phone ? PhoneFrame : name === 'canvas' ? CanvasFrame : AppFrame
  return (
    <>
      <Frame key={name} name={name} screen={SCREENS[name]} />
      <KeysSheet />
      <RegionOutline />
    </>
  )
}
