import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Canvas } from '@react-three/fiber'
import { MapControls } from '@react-three/drei'
import type { SceneConfig, SceneNode, Walkthrough } from './types'
import { Node } from './Node'
import { StageFloor } from './StageFloor'
import { StageGestures } from './StageGestures'
import { Edge } from './Edge'
import { Simulation } from './sim/Simulation'
import { NO_PLAN, newMarkRefs, StageProjector, type MarkRefs, type StagePlan } from './Labels'
import { LivePackets, TagLayer, TagProjector } from './PacketTags'
import { cameraBridge, FitCamera, ZoomReadout } from './FitCamera'
import { WalkPackets, type WalkRefs } from './WalkPackets'
import { presentScene } from './sceneData'
import { visibleAt } from './lib/walkthrough'
import { MESSAGE, STAGE } from './theme'
import { ROWS_AT_FIT } from './lib/labels'
import { cls } from './lib/cls'
import { plain } from './lib/text'
import { stageHost, useStage } from './host'
import { useIsPhone } from './stage/useIsPhone'
import { PartLabel, type LabelState } from './stage/PartLabel'
import { Note } from './stage/Note'
import { NarrationCard, useCardMessage } from './stage/NarrationCard'
import { MessageBalloon } from './stage/MessageBalloon'
import { MessageShape } from './stage/MessageShape'
import { PartBalloons } from './stage/PartBalloons'
import { PartList } from './stage/PartList'
import { useStageParts } from './stage/stageLayout'

/**
 * The isometric stage. In a walkthrough it shows only the parts introduced so far and plays one message at a time,
 * the message carrying its narration card; in the playground it shows the whole live system, every message drawn
 * as its kind's shape and every part labelled with its live numbers. Labels, notes and the card are placed by the
 * placement pass (lib/placement.ts) whenever the camera comes to rest (DESIGN.md 8 and 12.5).
 */
export function Scene({
  lessonId,
  config,
  walkthroughs,
  interactive = true,
}: {
  interactive?: boolean
  lessonId: string
  config: SceneConfig
  walkthroughs: Walkthrough[]
}) {
  const clearSelection = useStage((s) => s.selectNode)
  const marks = useRef<MarkRefs>(newMarkRefs())
  const tagRefs = useRef<(HTMLElement | null)[]>([])
  const walk: WalkRefs = {
    token: useRef<HTMLSpanElement>(null),
    card: useRef<HTMLDivElement>(null),
    leader: useRef<SVGLineElement>(null),
    balloon: useRef<HTMLSpanElement>(null),
  }
  const sceneRef = useRef<HTMLDivElement>(null)
  const theme = useStage((s) => s.theme)
  const colors = STAGE[theme]
  const autoFocus = useStage((s) => s.autoFocus)
  const calm = useStage((_, q) => q.calm())
  const setAutoFocus = useStage((s) => s.setAutoFocus)
  const params = useStage((s) => s.params)
  const cut = useStage((s) => s.cut)
  const phone = useIsPhone()
  // Only what changes the stage itself is read here. Messages are animated by <WalkPackets>
  // without re-rendering anything, so sending one costs nothing but its own frames.
  const example = useStage((_, q) => q.walk().example)
  const overview = useStage((_, q) => q.walk().overview)
  const stepIndex = useStage((_, q) => q.walk().step)
  const walking = useStage((s) => s.mode === 'walkthrough') && walkthroughs.length > 0
  const walkthrough = walking ? walkthroughs[example] : undefined
  // On the overview the whole example is on stage, zoomed out, and nothing is happening yet.
  const step = overview ? undefined : walkthrough?.steps[stepIndex]
  const positions = useMemo(() => new Map(config.nodes.map((n) => [n.id, n.pos])), [config])

  // Walkthrough: every part the walk uses is on stage from the start, so the camera never jumps; the ones not
  // introduced yet are drawn faint (DESIGN.md 4, Real system: "six parts; dimmed parts not in the step").
  // Playground: everything the controls have switched on.
  const visibleKey = walkthrough ? visibleAt(walkthrough, walkthrough.steps.length - 1).join(',') : ''
  const introducedKey = walkthrough ? visibleAt(walkthrough, overview ? walkthrough.steps.length - 1 : stepIndex).join(',') : ''
  const { nodes, edges } = useMemo(() => {
    if (!walkthrough) return presentScene(config, params)
    const ids = new Set(visibleKey.split(','))
    return {
      nodes: config.nodes.filter((n) => ids.has(n.id)),
      edges: config.edges.filter(([a, b]) => ids.has(a) && ids.has(b)),
    }
  }, [config, params, walkthrough, visibleKey])

  const playgroundNodes = useMemo(() => config.nodes.filter((n) => !n.walkOnly), [config])
  const down = useMemo(() => (walkthrough ? new Set(step?.down ?? []) : undefined), [walkthrough, step])
  // The camera keeps the whole system in view (DESIGN.md 12.5, 3): what a step is about is told by dimming the rest.
  const focusKey = step?.focus?.join(',') ?? ''
  // While a step is about a few parts, the others step back: drawn faint. Each says why: it joins the walk
  // later, or it is already part of the system and simply has nothing to do in this step.
  const dim = useMemo(() => {
    if (!walkthrough) return undefined
    const introduced = new Set(introducedKey.split(','))
    const focus = focusKey ? new Set(focusKey.split(',')) : null
    const out = new Set(nodes.filter((n) => !introduced.has(n.id) || (focus && !focus.has(n.id))).map((n) => n.id))
    return out.size ? out : undefined
  }, [walkthrough, nodes, focusKey, introducedKey])
  const later = useMemo(() => {
    if (!dim) return undefined
    const introduced = new Set(introducedKey.split(','))
    return new Set([...dim].filter((id) => !introduced.has(id)))
  }, [dim, introducedKey])
  // Dragging, scrolling or pinching the stage means the learner wants their own view: in a walkthrough
  // the camera stops following the story, and the hint about how to move the view has done its job.
  const tookView = useCallback(() => {
    if (stageHost().store.getState().mode === 'walkthrough') setAutoFocus(false)
    sceneRef.current?.closest('.stage-view')?.classList.add('has-moved')
  }, [setAutoFocus])
  // In a walkthrough, clicking a part brings the camera to it and its neighbours, and the view stays the learner's.
  const focusOn = useMemo(() => {
    if (!walkthrough) return undefined
    return (id: string) => {
      const near = new Set([id])
      for (const [a, b] of edges) {
        if (a === id) near.add(b)
        if (b === id) near.add(a)
      }
      setAutoFocus(false)
      cameraBridge.focusOn(nodes.filter((n) => near.has(n.id)))
    }
  }, [walkthrough, nodes, edges, setAutoFocus])
  const broken = walkthrough ? (step?.cut ?? []) : cut
  const isCut = (a: string, b: string) => broken.some(([x, y]) => (x === a && y === b) || (x === b && y === a))

  // The placement pass's plan; the labels show fewer numbers when it says so.
  const [plan, setPlan] = useState<StagePlan>(NO_PLAN)
  // A quiz question with no replay plays its idea instead: the parts carry their names only, as on Idea (05 no replay).
  const live = useStage((_, q) => !walkthrough && q.liveNumbers())
  const callouts = step?.callouts
  const notesKey = callouts ? Object.entries(callouts).join('|') : ''

  return (
    <div className="scene" ref={sceneRef}>
      <Canvas
        resize={{ offsetSize: true }}
        orthographic
        dpr={[1, 2]}
        camera={{ position: [10, 10, 10], zoom: 40, near: 0.1, far: 200 }}
        onPointerMissed={() => clearSelection(null)}
      >
        <MapControls
          makeDefault
          enabled={interactive}
          enableRotate={false}
          minZoom={10}
          maxZoom={220}
          zoomSpeed={1.6}
          zoomToCursor
          // The mouse is handled by <StageGestures>; these controls keep the touch-screen gestures.
          mouseButtons={{ LEFT: undefined, MIDDLE: undefined, RIGHT: undefined }}
          onStart={tookView}
        />
        {/* Mouse, touchpad and wheel: drag or two-finger scroll to move, pinch to zoom. */}
        {interactive && <StageGestures onUse={tookView} />}
        {/* The playground frames every part a control could add, so the view never jumps. */}
        <FitCamera nodes={walkthrough ? nodes : playgroundNodes} all={walkthrough ? nodes : playgroundNodes} auto={!walkthrough || autoFocus} top={walkthrough || calm ? 70 : 156} narrowTop={walkthrough ? 70 : calm ? 104 : 190} bottom={walkthrough ? 150 : calm ? 40 : 70} />
        <StageFloor colors={colors} />
        {edges.map(([a, b]) => (
          <Edge key={`${a}-${b}`} from={positions.get(a)!} to={positions.get(b)!} cut={isCut(a, b)} color={colors.edge} cutColor={MESSAGE[theme].failed} />
        ))}
        {nodes.map((n) => (
          <Node key={n.id} node={n} down={down ? down.has(n.id) : undefined} onPick={focusOn} />
        ))}
        {/* The simulation runs here; its own spheres stay out of sight, and its messages are drawn as their shapes. */}
        {!walkthrough && config.sim && (
          <group visible={false}>
            <Simulation lessonId={lessonId} scene={config} />
          </group>
        )}
        {!walkthrough && config.sim && <LivePackets />}
        {walkthrough && <WalkPackets key={walkthrough.id} walkthrough={walkthrough} positions={positions} refs={walk} labels={marks.current.labels} />}
        <StageProjector nodes={nodes} edges={edges} positions={positions} refs={marks.current} plan={plan} onPlan={setPlan} phone={phone} live={live} notes={notesKey} />
        <ZoomReadout />
        {!walkthrough && <TagProjector refs={tagRefs} />}
      </Canvas>
      <StageMarks
        nodes={nodes}
        refs={marks.current}
        walk={walk}
        plan={plan}
        phone={phone}
        quiet={!live}
        down={down}
        dim={dim}
        later={later}
        badges={step?.badges}
        callouts={callouts}
        walking={Boolean(walkthrough)}
        onPick={focusOn}
      />
      <TagLayer refs={tagRefs} />
    </div>
  )
}

/**
 * Everything the stage draws over the 3D (DESIGN.md 8), in one layer the size of the canvas: the veils over parts
 * a step does not use, the notes and their leaders, the part labels (or, crowded, the numbered balloons and the
 * part list), the token of the message in flight, its narration card with its leader, and the folded balloon. The
 * projector moves them; this draws them.
 */
function StageMarks({
  nodes,
  refs,
  walk,
  plan,
  phone,
  quiet,
  down,
  dim,
  later,
  badges,
  callouts,
  walking,
  onPick,
}: {
  nodes: SceneNode[]
  refs: MarkRefs
  walk: WalkRefs
  plan: StagePlan
  phone: boolean
  quiet: boolean
  down?: ReadonlySet<string>
  dim?: ReadonlySet<string>
  later?: ReadonlySet<string>
  badges?: Record<string, string>
  callouts?: Record<string, string>
  walking: boolean
  onPick?: (id: string) => void
}) {
  const selectedId = useStage((s) => s.selectedNodeId)
  const failed = useStage((s) => s.failedNodes)
  const select = useStage((s) => s.selectNode)
  const lessonId = useStage((s) => s.lessonId)
  const showDive = useStage((_, q) => q.showDive())
  const dive = useMemo(() => new Set(showDive ? (stageHost().lesson(lessonId)?.inside ?? []).map((v) => v.part) : []), [showDive, lessonId])
  const listed = useStageParts((s) => s.parts)
  const kind = useCardMessage((s) => s.message?.kind)
  const n = useCardMessage((s) => s.message?.n ?? null)
  const isDown = (id: string) => (down ? down.has(id) : failed.includes(id))
  const balloons = phone || plan.mode === 'balloons'
  const labelled = nodes.filter((nd) => nd.label)
  const pick = useCallback((id: string) => (onPick ? onPick(id) : select(id)), [onPick, select])

  // A part that leaves the stage takes its marks with it.
  useEffect(() => {
    const ids = new Set(nodes.map((nd) => nd.id))
    for (const map of [refs.labels, refs.notes, refs.veils, refs.balloons, refs.leaders]) for (const id of [...map.keys()]) if (!ids.has(id)) map.delete(id)
  }, [nodes, refs])

  const keep = <T extends Element>(map: Map<string, T>, id: string) => (el: T | null) => {
    if (el) map.set(id, el)
    else map.delete(id)
  }

  return (
    <div className={cls('stage-marks', balloons && 'is-balloons', walking && 'is-walk')} aria-label="Parts of the system">
      {dim && [...dim].map((id) => <i key={id} className="dimveil" ref={keep(refs.veils, id)} aria-hidden />)}
      <svg className="leader" aria-hidden>
        {callouts &&
          Object.keys(callouts).map((id) => (
            <g key={id} ref={keep(refs.leaders, id)} style={{ visibility: 'hidden' }}>
              <line />
              <path className="head" />
            </g>
          ))}
        <line ref={walk.leader} className="card-leader" style={{ visibility: 'hidden' }} />
      </svg>
      {callouts && !phone && Object.entries(callouts).map(([id, text]) => nodes.some((nd) => nd.id === id) && <Note key={id} part={id} text={text} setRef={keep(refs.notes, id)} />)}
      {!phone &&
        labelled.map((nd) => {
          const state: LabelState = {
            quiet,
            dim: dim?.has(nd.id) ? (later?.has(nd.id) ? 'later' : 'idle') : undefined,
            failed: isDown(nd.id),
            selected: selectedId === nd.id,
            badge: badges?.[nd.id],
            rows: ROWS_AT_FIT[plan.fit],
            dive: dive.has(nd.id),
            side: plan.labels[nd.id]?.side,
            lead: plan.labels[nd.id]?.lead,
            off: balloons,
          }
          return <PartLabel key={nd.id} node={nd} state={state} setRef={keep(refs.labels, nd.id)} onPick={pick} onDive={stageHost().diveInside} />
        })}
      {balloons && <PartBalloons parts={listed} setRef={(id, el) => keep(refs.balloons, id)(el)} />}
      {phone && <PhoneParts nodes={nodes} callouts={callouts} />}
      {balloons && !phone && (
        <div className="stage-list" ref={(el) => void (refs.list.current = el)} style={plan.list ? { transform: `translate(${plan.list.x}px, ${plan.list.y}px)` } : { visibility: 'hidden' }}>
          <PartList onStage />
        </div>
      )}
      {walking && (
        <>
          <span ref={walk.token} className="walk-token" data-kind={kind} aria-hidden>
            {kind && <MessageShape kind={kind} />}
          </span>
          <NarrationCard setRef={(el) => void (walk.card.current = el)} />
          <MessageBalloon n={n} setRef={(el) => void (walk.balloon.current = el)} />
        </>
      )}
    </div>
  )
}

/**
 * On a phone the parts behind the balloons are listed under the drawing, in the frame's Parts row. A screen puts
 * <PartList /> in its `phone.Parts` slot; until it does, the stage lends the row its own list (the row is left
 * alone when the screen fills it).
 */
function PhoneParts({ nodes, callouts }: { nodes: SceneNode[]; callouts?: Record<string, string> }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const row = document.querySelector('.ph-parts')
    if (!row || row.childElementCount > 0) return
    const own = document.createElement('div')
    own.dataset.stageParts = ''
    row.appendChild(own)
    setHost(own)
    return () => {
      own.remove()
      setHost(null)
    }
  }, [])
  if (!host) return null
  const annotated = nodes.filter(node => callouts?.[node.id])
  return createPortal(<>
    <PartList />
    {annotated.length > 0 && <dl className="phone-callouts">
      {annotated.map(node => <div key={node.id}><dt>{plain(node.label ?? node.id)}</dt><dd>{callouts?.[node.id]}</dd></div>)}
    </dl>}
  </>, host)
}
