import { useLayoutEffect } from 'react'
import { GraduationCap, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { canSpeak, chooseTeacherVoice, presentTeacherCue, replayTeacher, setTeacherVoice, startTeacher, stopTeacher, teacherVoice, toggleTeacherPause, useTeacher, beatOf, type Beat } from '../../lib/teacher'
import type { TeacherVoice } from '../../slots/extensions'
import { cue, experimentCue, lead, quizCue } from '../../lib/teacherCues'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { splitTask, tryList } from '../../lib/markdown'
import { getLab } from '@runeazy/learn-content/lessons/labs'
import { useAppStore, insideNow, walkNow } from '../../store/useAppStore'
import { useExplainStep } from '../explain/ExplainBoard'
import { useExplain } from '../explain/useExplain'
import { Button } from '../parts/Button'
import { IconButton } from '../parts/IconButton'
import { useTry } from '../practise/useTry'
import { useQuizNow } from '../quiz/useQuiz'
import { useTopic } from '../screens/shared/topic'

/** The same opt-in control is available on every activity. */
export function TeacherButton({ compact }: { compact?: boolean } = {}) {
  const on = useTeacher(t => t.on)
  return (
    <Button size="s" className={compact ? 'teacher-toggle is-compact' : 'teacher-toggle'} aria-label="Teacher" pressed={on} onClick={on ? stopTeacher : startTeacher} title={on ? 'Turn teacher off' : 'Turn teacher on'}>
      <GraduationCap className="ic is-s" aria-hidden />
      {!compact && <span>Teacher</span>}
    </Button>
  )
}

function TeacherCue({ value }: { value?: Beat }) {
  // Commit the cue before the learner can enable voice or the stage begins its next timed step.
  useLayoutEffect(() => { if (value) presentTeacherCue(value) }, [value])
  return null
}

function PracticeGuide() {
  const task = useTry()
  const missionId = useAppStore(s => s.activeMission)
  const missionDone = useAppStore(s => Boolean(s.mission?.done))
  if (!task) return null
  const key = `${task.lesson.meta.id}|try|${task.mode}|${task.index}|${task.phase}`
  if (task.mode === 'experiment') {
    const [title] = splitTask(tryList(task.lesson.content)[task.index] ?? task.lesson.meta.title)
    return <TeacherCue value={experimentCue(key, task.phase, title, task.experiment, task.guess?.q)} />
  }
  if (task.mode === 'challenges') {
    const mission = task.lesson.missions.find(m => m.id === (task.challenge ?? missionId))
    const finished = mission?.id === missionId && missionDone
    if (mission) return <TeacherCue value={cue(`${key}|${mission.id}|${finished}`, finished ? 'Review the result' : 'Take on the challenge',
      finished ? lead(mission.debrief, 2) : lead(mission.story),
      finished ? 'Which reading showed that your change worked?' : lead(mission.goal))} />
    return <TeacherCue value={cue(key, 'Pick a challenge', 'Choose a situation to investigate. Once it starts, compare one change at a time against the goal.')} />
  }
  if (task.mode === 'lab') return <TeacherCue value={cue(key, 'Try it in code',
    getLab(task.lesson.meta.id)?.title, 'Read the goal, make a small change, then run the tests to check it.')} />
  return <TeacherCue value={cue(key, 'Explore the system', 'Change one setting, then compare the readings with the starting state.')} />
}

function QuizGuide() {
  const quiz = useQuizNow()
  if (!quiz) return null
  const key = `${quiz.lesson.meta.id}|quiz|${quiz.item?.question}|${quiz.item?.again}|${quiz.loop?.phase}`
  return <TeacherCue value={quizCue(key, quiz.loop?.phase ?? 'complete', quiz.q)} />
}

function VisualGuide({ screen }: { screen: string }) {
  const topic = useTopic()
  const walk = useAppStore(walkNow)
  const at = useAppStore(insideNow)
  const { showing, found } = useExplain()
  const diagramStep = useExplainStep(s => s.key === found?.key ? s.step : 0)
  if (!topic) return null
  const { lesson, view, walkthrough } = topic
  const base = `${lesson.meta.id}|${screen}`
  if (screen === 'inside') {
    const step = view?.steps[at.step]
    if (!view || !step) return <TeacherCue value={cue(base, 'Inside the system', 'Use the topic’s other activities to review how this system works.')} />
    return <TeacherCue value={cue(`${base}|${view.id}|${at.step}`, 'Inside the system',
      at.step === 0 ? `Let’s look inside. ${view.summary}` : undefined,
      lead(step.text, at.step === 0 ? 1 : 2))} />
  }
  if (screen === 'idea') {
    const idea = ideasOf(lesson)[walk.example]
    const context = idea && idea.id !== 'overview' ? `Let’s look at ${idea.term}.` : undefined
    if (showing && found) {
      const explainer = found.explainer
      if (diagramStep === 0 && lesson.meta.id === 'observability' && idea?.id === 'overview')
        return <TeacherCue value={cue(`${base}|${found.key}|0`, 'Read the diagram',
          'Imagine a shopper waiting 1.6 seconds for their cart. Where did that time go?',
          'We’ll use metrics to spot a slowdown, then follow a trace to find the cause. Start by watching how the request counter is measured.')} />
      return <TeacherCue value={cue(`${base}|${found.key}|${diagramStep}`, 'Read the diagram',
        diagramStep === 0 ? context : undefined, diagramStep === 0 ? lead(idea?.text) : undefined, explainer.steps[diagramStep])} />
    }
    if (walk.overview || !walkthrough) return <TeacherCue value={cue(`${base}|${idea?.id}|intro`, 'Start with the idea', context, lead(idea?.text || lesson.meta.summary), 'Follow what changes as the scene moves forward.')} />
  }
  if (screen === 'real' && (walk.overview || !walkthrough) && lesson.real)
    return <TeacherCue value={cue(`${base}|intro`, 'In a real system', `Let’s see how ${lesson.real.company} uses this idea.`, lead(lesson.real.story) || lesson.real.headline, 'As you follow the case, look for the design choice that made the difference.')} />
  if (screen === 'examples' && walk.overview && walkthrough)
    return <TeacherCue value={cue(`${base}|${walkthrough.id}|intro`, 'Work through an example', walkthrough.title, lead(walkthrough.overview?.text || walkthrough.summary), 'Follow the first change and see what happens next.')} />

  const beat = walkthrough ? beatOf(walkthrough, walk, screen === 'idea' ? 'Scene' : 'Step') : null
  if (!beat) {
    if (walkthrough) return null
    return <TeacherCue value={cue(base, 'Read the case', lead(lesson.meta.summary))} />
  }
  return <TeacherCue value={{ ...beat, key: base + '|' + beat.key, text: lead(beat.text, 3) }} />
}

/** Optional narration sits in the reading flow so the visual stays clear and usable. */
export function TeacherGuide({ screen }: { screen: string }) {
  return (
    <>
      {screen === 'try' ? <PracticeGuide /> : screen === 'quiz' ? <QuizGuide /> : <VisualGuide screen={screen} />}
      <TeacherTranscript />
    </>
  )
}

function TeacherTranscript() {
  const on = useTeacher(t => t.on)
  return on ? <Transcript /> : null
}

function Transcript() {
  const { cue: current, playing, voice, paused } = useTeacher()
  const speaker = teacherVoice()
  const available = canSpeak()
  return (
    <section className="teacher-guide" aria-label="Teacher guidance">
      <div className="teacher-guide-head">
        <span className="teacher-about"><GraduationCap className="ic is-s" aria-hidden />{current?.about ?? 'Teacher'}</span>
        <div className="teacher-actions">
          <IconButton label={playing ? 'Pause teacher' : paused ? 'Resume teacher' : 'Play teacher guidance'} disabled={!current} onClick={toggleTeacherPause}>
            {playing ? <Pause className="ic is-s" aria-hidden /> : <Play className="ic is-s" aria-hidden />}
          </IconButton>
          <IconButton label="Replay teacher guidance" disabled={!current} onClick={() => replayTeacher()}><RotateCcw className="ic is-s" aria-hidden /></IconButton>
          {available && (
            <IconButton label={voice ? 'Mute teacher voice' : 'Unmute teacher voice'} aria-pressed={!voice} onClick={() => setTeacherVoice(!voice)}>
              {voice ? <Volume2 className="ic is-s" aria-hidden /> : <VolumeX className="ic is-s" aria-hidden />}
            </IconButton>
          )}
        </div>
      </div>
      <p className="teacher-line" aria-live={voice && available ? 'off' : 'polite'}>{current?.text ?? 'Choose a lesson activity to hear its guidance.'}</p>
      {available && speaker && <VoiceSettings speaker={speaker} />}
    </section>
  )
}

/** Which voice says the captions, and the voice's state (a download, a fallback). Only in a build with a voice. */
function VoiceSettings({ speaker }: { speaker: TeacherVoice }) {
  const voiceName = useTeacher(t => t.voiceName)
  const status = speaker.useStatus()
  return (
    <details className="teacher-settings">
      <summary>Voice settings</summary>
      <label>
        Voice
        <select className="sel" value={voiceName} onChange={event => chooseTeacherVoice(event.target.value)}>
          {speaker.voices.map(v => <option key={v.id} value={v.id}>{v.name} ({v.gender})</option>)}
        </select>
      </label>
      <p>{status}</p>
    </details>
  )
}
