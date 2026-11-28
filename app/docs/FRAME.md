# The frame: the contract every package builds against

The foundation of the redesign (design/final/DESIGN.md) is in place: the app runs in the new frame, in the new tokens,
fonts and type, on the paper sheet by default, with today's panels placed inside the regions. Every later package only
fills its own screen modules. Everything below is frozen. A package that finds it wrong writes
"Needs from integrator: ..." in its commit message and works around it inside its own files.

## 1. Screen modules

`src/ui/screens/types.ts`:

```ts
export type ScreenKind = 'live' | 'narrated' | 'plain'
export interface NextSpec {
  position: string[]                 // 'Caching','Try it','Experiment 2 of 5','Watch' (last one bold)
  back?: { label: string; icon?: 'back'|'review'|'topics'; onClick: () => void }
  next: { small: string; large: string; onClick?: () => void; waiting?: boolean }
  then?: { lead: string; rest?: string } // Then **lead** rest
}
export interface Screen {
  kind: ScreenKind                   // live: flag line, camera 136..; narrated: caption band, camera 196..
  Caption?: FC; Flag?: FC            // inside the stage bands
  Stage?: FC                         // replaces the default <Scene> (Inside boards, the canvas)
  Key?: FC; sequence?: boolean       // key line left part; show 3D / Sequence
  Margin: FC; Strip: FC
  useNext: () => NextSpec            // drives TitleBlock and the phone BottomGo
  Lane?: FC; Contents?: FC           // HomeFrame / CanvasFrame only
  phone?: { Top?: FC; Lane?: FC; Words?: FC; Run?: FC; Parts?: FC; Controls?: FC }
  // Added by the foundation, optional:
  regions?: { stage?: string; margin?: string; strip?: string; contents?: string } // modifier classes
  labels?: { stage?: string; margin?: string; strip?: string }                    // aria-labels
}
```

Each screen file default-exports its Screen. `src/ui/screens/index.ts` (frozen) maps the names of `screenNow` to the
files:

| screenNow | File | Kind (stub) | Mock-up |
|---|---|---|---|
| `idea` | IdeaScreen.tsx | narrated | 02 |
| `examples` | ExamplesScreen.tsx | narrated | 10 |
| `try` | TryScreen.tsx | live | 03, 12, 14 |
| `outline` | OutlineScreen.tsx | live | 13 |
| `quiz` | QuizScreen.tsx | live | 05 |
| `real` | RealScreen.tsx | narrated | 15 |
| `inside` | InsideScreen.tsx | narrated | 04 |
| `home` | HomeScreen.tsx | plain (HomeFrame) | 01, 11, 16 |
| `canvas` | CanvasScreen.tsx | live (CanvasFrame) | 17 |

The landing page (`#/welcome`) is outside the frame, as before (`App.tsx`).

**How the frame uses a screen.** `App.tsx` picks the frame: `PhoneFrame` below 600 px, else `HomeFrame` for home,
`CanvasFrame` for the canvas and `AppFrame` for every topic step. The frame draws:

- `AppFrame` (`div.frame[data-kind][data-screen]`): `header.bar` (Bar), `nav.lane` (Lane), `main.stage` (StagePane),
  `aside.margin` with `<Margin/>`, `section.strip` with `<Strip/>`, `footer.tblock` (TitleBlock).
- `StagePane` (`main.stage`): `div.stage-canvas` fills the whole stage and holds `<Stage/>` (default: `TopicScene`, the
  topic's `<Scene>` keyed as the app always keyed it, with the sequence view when asked for). On a narrated screen
  `div.cap` holds `<Caption/>`; on a live one `div.stage-flag` holds `<Flag/>`. `div.stage-cam` is the camera
  rectangle, registered with `useStageRegion`, so the 3D is framed inside it. `div.keyline` holds `<Key/>` (default:
  the topic's legend as KeyItems), `SceneModeSeg` when `sequence`, and `ViewControls`.
- `TitleBlock` calls `useNext()` once per render (it is remounted per screen, so each screen's hook is its own).
- `HomeFrame` (`div.home`): bar, `nav.lane.is-cat` with `<Lane/>`, `main.contents` with `<Contents/>`, `aside.you`
  with `<Margin/>`, title block. `CanvasFrame` is AppFrame with `nav.lane.is-cat` holding `<Lane/>`.
- `PhoneFrame` (`div.ph.is-frame`): `header.ph-top`, `nav.ph-lane`, `section.ph-words` (`phone.Words` or `<Margin/>`),
  `div.ph-run` (`phone.Run`), `main.stage` (the camera, 168 px), `div.ph-parts` (`phone.Parts`), `section.ph-ctl`
  (`phone.Controls` or `<Strip/>`), `footer.ph-next` (BottomGo, from the same useNext). Home on a phone: top bar, one
  scrolling column (Margin then Contents), BottomGo.

**Your slot components render content only**: the frame draws the region element and its classes. Caption and Flag
render what goes inside `div.cap` and `div.stage-flag` (use `Caption` and `FlagLine` from `src/ui/frame/`). For the
mock-ups' modifier classes (`strip is-play`, `margin margin-pro`, `stage is-canvas`) set `regions`.

**Rectangles** (measured with `shot.mjs --dump`, all exact):

| | 1440 x 900 | 1280 x 720 |
|---|---|---|
| bar | 0,0,1440,48 | 0,0,1280,44 |
| lane | 0,48,1440,52 | 0,44,1280,48 |
| stage | 0,100,960,648 | 0,92,860,492 |
| margin | 960,100,480,648 | 860,92,420,492 |
| strip | 0,748,960,152 | 0,584,860,136 |
| title block | 960,748,480,152 | 860,584,420,136 |
| camera, live | 0,136,960,580 | 0,124,860,428 |
| camera, narrated | 0,196,960,520 | 0,168,860,384 |
| phone camera | 0,353,390,168 | |

`?regions=1` outlines the camera rectangle in red.

## 2. CSS

Class names are the mock-ups' (read the screen's `design/final/NN-*.html`). All their rules are already in
`src/styles/*.css`: `tokens.css` and the thirteen region files, copied unchanged from `design/final/` and loaded by
`src/styles/index.css` in the order of `system.css` (frozen). Use tokens only: colours `--paper-sunk/0/1/2`, `--ink`,
`--ink-2`, `--ink-3`, `--ink-off`, `--line`, `--line-2`, `--hair`, `--grid`, `--signal`, `--signal-2`, `--signal-wash`,
`--signal-shadow`, `--on-signal`, `--ask`, `--ok/-ink/-soft`, `--slow/-ink/-soft`, `--bad/-ink/-soft`,
`--bg-work/-ink/-soft`, `--tile`, `--stage-*`; type `--f-sans/--f-cond/--f-mono/--f-serif`, `--t-12/13/14/16/20/26/36/56`,
`--t-claim`, `--t-title`, `--t-board`; weights `--w-read/ctl/title`; line heights `--lh-1/tight/snug/text/read/code/row/row-s`;
space `--s-h/1/1h/2/2h/3/4/5/6/8/12/16`; radii `--r-0/1/full`; frame `--bar-h`, `--lane-h`, `--margin-w`, `--band-h`,
`--key-h`, `--cap-h`, `--tgt`, `--tgt-touch`; layers `--z-stage-floor/label/card`, `--z-region`, `--z-menu`, `--z-sheet`.

Every rule lives in its region's file (`src/styles/<region>.css`), under the literal ban (`tests/css-literals.test.ts`:
no colour, font size, weight, line height, z-index or space literal; px for geometry is fine); laptop rules in the one
`@media (max-height: 800px), (max-width: 1360px)` block at the end of the file, phone rules in `phone.css` or in
`@media (max-width: 600px)`. The packages' own sheets (`src/styles/pkg/`) and the old sheets (`src/styles/legacy/`)
were folded in or retired by the integration; nothing renders inside a `.legacy` wrapper any more.

## 3. Shared components (import; do not copy or change)

- `src/ui/parts/` (also from `src/ui/parts/index.ts`): `Button` (s 32, m 36, l 48; default, ghost, quiet, danger),
  `IconButton`, `Seg` (on = ink fill), `Chip` (plain, answer, slow, failed, background, task), `KeyCap`,
  `MarginHead` + `Pips` (done, here, todo, right, wrong, and the wide Sandbox pip), `LoopStop` (See Predict Do Watch Why),
  `Balloon` (plain, on, done, todo), `LogoTile` (brand logo on a paper tile, or the initial), `Kicker`, `Slip`, `Card`,
  `Transport` (position, to the start, Play/Pause, the named next, Slow/1x/2x, replay, hints; props only).
- `src/ui/frame/`: `Caption` (kicker, claim, evidence), `FlagLine` (phrases, failure), `KeyItem` and `MessageShape`
  (the five message shapes), `useFrameRects()` (the stage, camera and key-line boxes), `useIsPhone()`.
- `src/ui/TechIcon`, `src/ui/Fold`, `src/ui/ErrorBoundary`.
- The frame draws the Bar, the Lane, the StagePane, the KeyLine (zoom, Fit, full screen, 3D/Sequence) and the
  TitleBlock. Packages never render their own Next, Back, position line, step tabs or zoom buttons.

## 4. State

Read the store only through selectors: `pathNow`, `walkNow`, `walkthroughNow`, `insideNow`, `experimentNow`,
`screenNow`, `defaultsNow`, `sandboxNow`, `lastMoveNow`, `watchKeysNow` (lib/watch.ts), `lessonStatus(...)`. Never
`s.walks` or `s.inside` (tests/screens.test.ts globs every file under src/ui and packages/learn-engine/src, and also rejects a
variable or field named `inside` read off an object: name yours `view`). A click is one store write and one history
entry (`navigate`, `goPath`, `goOn`, `goTopic`, `openTopic`, `openSandbox`, the existing actions). Only the foundation
edits `src/store/useAppStore.ts`; view-only state of your own goes in React state or a zustand store in a file you own.

What the foundation added:

| Need | Where |
|---|---|
| Topic order, numbers, the ten parts | `lib/course.ts`: `COURSE` (contents order), `topicNumber`, `courseTopic`, `nextTopic`, `previousTopic`, `DISTRICTS`, `PARTS` |
| Step names, groups, order | `lib/path.ts`: `PATH` labels (Idea, Examples, Try it, Quiz, Real system, Inside), `LANE`, `CORE_STEPS`, `stepOrder(lesson, defaults)` |
| Next and the topic arrows | `lib/next.ts`: `goOn(lesson, from)`, `goTopic(id, by)`, `openTopic(id)`, `nextOf` |
| Guided or Workbench | `DEFAULTS` (lib/levels.ts), `defaultsNow(s)`, `setWorkbench(on or null)`, prefs `workbench` |
| The outline | `#/<topic>`: outline under Workbench, idea 1 under Guided; `s.outline`; `navigate(route, { outline: true })`; `screenNow` = `outline` |
| The Sandbox | `openSandbox()`, `sandboxNow(s)`; cleared by `pickExperiment`; address stays `#/<topic>/try` |
| State address | `?key=value` before the hash, read once at load (`paramsFromQuery`); `stateQuery(params, scene.sim)` for the address line (lib/address.ts) |
| Metric history | `s.history[statKey]`: 120 samples at 2 Hz (the last minute), `s.historyAt` |
| Run log | `s.events: RunEvent[]` (60): `set`, `preset`, `fail`, `restore`, `reset`, `cross`; `lastMoveNow(s, key?)`; actions `setPreset(key, value, name)`, `restoreAll()` |
| Watch A and B | `watchKeysNow(s)` (stable object; safe as a selector), `quizWatch(q)`, `s.watchPick`, `setWatchPick(keys)` |
| The quiz is live | `READING_STEPS` = learn, inside, real: the sim, numbers and flag line run on the quiz |
| Counts and minutes | `lib/outline.ts`: `outline(lesson, progress)` (ideas, examples, experiments, quiz, views, real, core, depth), `examplesInOrder(lesson, defaults)`, `MINUTES` |
| Narration (stage to strip) | `lib/narration.ts`: `setNarration`, `subscribeNarration`, `narrationNow` |
| Companies | `lib/realWorld.ts`: `companyKey`, `companies()` (24, most systems first), `sameCompany` |
| Message colours | `MESSAGE[theme][kind]` and `type MessageKind` (lib/theme.ts, engine/types.ts); `kindOf(packet)`, `KIND_OF` (lib/walkthrough.ts) |
| Stage palette | `STAGE[theme]` (lib/theme.ts), the DESIGN 5 values |
| New data fields (no data yet) | `QuizQuestion.replay`, `InsideStep.flow`, `WalkPacket.as` |

## 5. Naming

Components one per file, PascalCase, named as DESIGN 12.1; package folders `src/ui/<package-folder>/`; pure logic in
`src/lib/<name>.ts` with a test `tests/<package>-<name>.test.ts`. Words on screen: DESIGN 3 vocabulary, British
spelling, no em dashes, no emojis, plain sentences; numbers in mono.

## 6. Accessibility

Targets 32 x 32 on a desktop, 44 x 44 on a phone (count `::before` hit areas); focus visible (base.css ring); every
control reachable by keyboard; aria-labels on icon-only buttons; `prefers-reduced-motion` stops autoplay and
transitions (FitCamera never glides then). Keys the frame already answers: N Next, B Back, ? the keys sheet,
Cmd K / Ctrl K and / search, + - 0 F Esc on the stage. Add yours to `KEYS` in your own words in a commit note;
`src/ui/bar/KeysSheet.tsx` is the foundation's.

## 7. Verify

```
NODE_ENV=development pnpm exec vite build --mode development --base=/<package>/ --outDir <ROOT>/builds/<package> --emptyOutDir
node <ROOT>/tools/shot.mjs --base http://localhost:5196/<package> --route '<hash>' --out <png> --w W --h H \
     [--theme dark] [--storage '{"layout":"{\"level\":\"professional\",\"entered\":true}"}'] [--js ...] [--dump SELECTOR]
```

Read every PNG and compare it with the named mock-up PNG; `--dump` the regions and the elements of DESIGN 10's six rules.
Never start a dev server, never pnpm install, never launch Chrome. `pnpm exec tsc --noEmit` clean and
`pnpm exec vitest run --maxWorkers=3` green before every commit.

## After the integration

- Every screen draws the redesign's own components; the old panels (LearnPanel, WalkPanel, LessonPanel, RealPanel,
  InsidePanel, the Dock and its parts, StageOverlay, StageLog, StageMessage, WalkControls, Header, TopicBar,
  TopicList, PathTabs, SearchPalette and the rest) are deleted, with the store fields and prefs of the old layout.
- `tests/screen-check.test.ts` holds check.py's drawing rules (DESIGN.md 10) and, given a built development app
  (`SCREEN_CHECK_BASE`) and the shot tool (`SHOT_TOOL`), measures the 18 screens of the design with them.
