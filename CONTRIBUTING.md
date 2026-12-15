# Contributing to RunEazy Learn

Thank you for helping people learn. Fixes to lessons are as welcome as fixes to code.

## What helps most

- **Corrections:** a fact that's wrong, out of date or unclear. Say what's wrong and link a
  source (official docs, a paper, a well-known engineering blog).
- **Lesson improvements:** a clearer explanation, a better example, a quiz question that
  tests understanding rather than memory.
- **Bugs** in the app, the engine, a simulation or the playground.

For a **new topic** or a large change, open an issue first so we can agree on the shape
before you write it.

## How a lesson is built

Each topic is a folder, `packages/learn-content/src/lessons/NN-slug/`: `meta.json`, `scene.json`, `content.md`,
`quiz.json` and the other parts described in the README ("How a topic is taught" and
"Adding a lesson"). Copy an existing topic as your starting point. A simulation's behaviour
lives in `packages/learn-engine/src/sim/scenarios/`. Run `pnpm run playground` to see your change on the stage.

## The bar for content

- **Accurate and sourced.** Numbers, limits and behaviour must match the real systems; say
  which version when it matters.
- **Plain words.** Explain a term the first time it appears; prefer an example to a
  definition.
- **Your own words.** Don't copy text from books, courses or other sites. Short quotes need
  their source.
- **No product promotion.** Name real systems to explain them, not to sell them.

## Pull requests

1. Fork the repository and work on a branch.
2. Run `pnpm test` and `pnpm run build` before you open the pull request.
   If you added, moved or removed a module, run `node scripts/sync-exports.mjs` too.
3. Keep each pull request to one topic or one fix.
4. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/) in lower case
   (`fix(content): correct the raft quorum size`); they make the changelogs.
5. **Sign off every commit** (`git commit -s`). It certifies the
   [Developer Certificate of Origin](https://developercertificate.org/): that you wrote the
   change or have the right to contribute it under this project's licences
   ([LICENSING.md](./LICENSING.md)).

We aim to reply to every pull request within a week.

## Cloud names in code

Lessons teach the clouds and may name them freely. The engine, the playground and the tooling should not: name a
provider's service only in lesson content. CI runs `pnpm run cloud-terms`, which fails when a code file gains a line
naming Google Cloud. `scripts/check-cloud-terms.baseline.json` holds the lines already there and may only shrink.

The check comes from GitHub Packages, which asks for a token even for public packages. To run it on your own machine,
add `//npm.pkg.github.com/:_authToken=<token>` to your own `~/.npmrc` (never the repository's), using a GitHub token
with the `read:packages` scope. Without one, leave the check to CI.

## Code of conduct

Everyone taking part follows our [Code of Conduct](./CODE_OF_CONDUCT.md).
