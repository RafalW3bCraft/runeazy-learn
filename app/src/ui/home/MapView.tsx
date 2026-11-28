import { FloorPlan } from './FloorPlan'

/**
 * Map (DESIGN.md 4: its own toggle beside the browse modes): the same 48 topics as one building drawn as a floor plan
 *. By company keeps every cell and shows each company's system in it.
 */
export default function MapView({ real }: { real: boolean }) {
  return (
    <div className="c-map">
      <FloorPlan real={real} />
    </div>
  )
}
