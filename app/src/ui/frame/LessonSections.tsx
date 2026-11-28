export const LESSON_STAGE = 'lesson-visual'
export const LESSON_READING = 'lesson-reading'
export const LESSON_CONTROLS = 'lesson-controls'
export const CASE_SOURCES = 'case-sources'

/** Jump within the current lesson without replacing its canonical URL. */
export function showLessonSection(id: string) {
  const section = document.getElementById(id)
  if (!section) return
  for (let parent = section.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true
  }
  section.focus({ preventScroll: true })
  section.scrollIntoView({ block: section.closest('.phone-lesson-body') ? 'start' : 'nearest' })
}

type Jump = [target: string, label: string]
const sections: Record<string, Jump[]> = {
  idea: [[LESSON_STAGE, 'Visual'], [LESSON_READING, 'Read the idea']],
  examples: [[LESSON_STAGE, 'Walkthrough'], [LESSON_READING, 'Read the example']],
  try: [[LESSON_READING, 'Task and results'], [LESSON_STAGE, 'Live system'], [LESSON_CONTROLS, 'Controls']],
  real: [[LESSON_STAGE, 'Walkthrough'], [LESSON_READING, 'Read the case']],
}

export function LessonSections({ screen, sources }: { screen: string; sources?: boolean }) {
  const links = sections[screen]
  if (!links) return null
  return (
    <nav className="lesson-sections" aria-label="In this activity">
      {links.map(([target, label]) => (
        <button key={target} type="button" onClick={() => showLessonSection(target)}>{label}</button>
      ))}
      {screen === 'real' && sources && (
        <button type="button" onClick={() => showLessonSection(CASE_SOURCES)}>Sources</button>
      )}
    </nav>
  )
}
