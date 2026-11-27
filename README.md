# RunEazy Learn: engine and content

Computer science you can see. This repository holds the two open parts of
[RunEazy Learn](https://learn.runeazy.com):

| Package                  | What it is                                                                                                                                                                               | Licence                                        |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `@runeazy/learn-engine`  | The 3D stage, the live-system simulations, the code and recovery labs, and the contract a host provides to run them (`host.ts`)                                                          | [MPL-2.0](./LICENSE)                           |
| `@runeazy/learn-content` | The lessons as data (scenes, walkthroughs, ideas, quizzes, real-world systems, the insides of parts), their loader and labs, and the Vite plugin that turns them into assets | code MPL-2.0, lessons [CC BY-SA 4.0](./LICENSE-CONTENT) |

There's also a **playground**: a small viewer for the two on their own.

## Getting started

You need Node 24 and pnpm (the version in `package.json`'s `packageManager`; `corepack enable` sets it up).

```sh
pnpm install
pnpm run playground   # http://localhost:5181
pnpm test
pnpm run build        # type-check and build the playground
```

## The playground

`pnpm run playground` opens a viewer for the engine and the content at <http://localhost:5181>. Pick a lesson, step
through its examples on the stage, or run its live system, change its controls and take parts down, in light or dark.
It has its own host for the engine (`playground/src/host.ts`) and wears the engine's neutral tokens, so it shows
exactly what a change to a lesson or to the engine draws. `?lesson=<id>` opens a lesson directly.

It's a development tool, not a second Learn: there's no catalogue, no progress and no landing pages.

## Using the packages

Both packages are published to npm as TypeScript source and are meant for a Vite app:

```sh
pnpm add @runeazy/learn-engine @runeazy/learn-content
```

- The engine's peer dependencies are React 19, three, `@react-three/fiber`, `@react-three/drei`, zustand and
  lucide-react.
- Before drawing a scene, an app calls `provideStageHost` (`@runeazy/learn-engine/host`) with its own state and
  answers. `playground/src/host.ts` is a complete, small example.
- The content's `lessonDataPlugin` (`@runeazy/learn-content/build/lesson-data`) goes in the app's Vite config. It turns
  the lessons into the assets `loadLesson` fetches.
- Import the engine's style sheets (`@runeazy/learn-engine/styles/*.css`), starting with `tokens.css`. To give the
  stage your own look, set the same CSS variables after them.
- Modules are imported by path, without the extension, e.g. `@runeazy/learn-engine/Scene`. Each package's `exports`
  lists them all; `node scripts/sync-exports.mjs` updates the lists after adding or moving a module.

## Project structure

```text
packages/learn-engine/src/   the engine; it imports only itself
  host.ts                    what the engine needs from the app that runs it: its state, its questions, its workers
  types.ts                   SceneConfig, controls, Lesson (the data contract)
  Scene.tsx                  the isometric stage: lighting, grid, shadows, controls
  models/, parts/, stage/    the hardware, the parts and the overlays drawn on the stage
  sim/                       the simulation: scenarios (one per lesson), the registry, the worker client
  lab/, recovery/            the code labs and the recovery exercises
  styles/                    the engine's style sheets and its neutral design tokens
packages/learn-content/
  src/lessons/               the curriculum (roadmap.ts), the loader (index.ts), the workers, and one folder per topic
  src/content/               the products' tables of contents, operating decisions and application checks
  build/lesson-data.ts       the Vite plugin that turns the lessons into assets
playground/                  the viewer
tests/                       the repository's checks: the boundary between the packages, their exports
```

The engine never imports the content, and neither imports the playground: `tests/engine-boundary.test.ts` keeps
it that way.

## Adding a lesson

1. Add an entry to `packages/learn-content/src/lessons/roadmap.ts`.
2. Create `packages/learn-content/src/lessons/NN-slug/` with `meta.json`, `scene.json`, `content.md` and `quiz.json`
   (copy an existing one).
3. Write the behaviour in `packages/learn-engine/src/sim/scenarios/<name>.ts` (implement `Scenario`: `init`, `tick`,
   optional `onArrive`, `stats`) and register it in `registry.ts` under the `sim.kind` you used in `scene.json`.
4. See it on the stage: `pnpm run playground`, then pick the lesson (or open `?lesson=<id>`).

Parts marked `"failable": true` can be taken down; the scenario reads `ctx.failed`.

## Releases

Each package has its own version and changelog, managed by release-please from
[Conventional Commits](https://www.conventionalcommits.org/). Merging a release pull request publishes that package
to npm.

## Licence

The code is [MPL-2.0](./LICENSE); the lessons are [CC BY-SA 4.0](./LICENSE-CONTENT).
[LICENSING.md](./LICENSING.md) says which files are which. The RunEazy name and logo are trademarks
([TRADEMARK.md](./TRADEMARK.md)). To contribute, see [CONTRIBUTING.md](./CONTRIBUTING.md); to report a security
problem, [SECURITY.md](./SECURITY.md).
