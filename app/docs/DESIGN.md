# Learn System Design — v2 design

**From "watch a diagram" to "learn it, operate it, build it".**

v1 gives each of the 10 lessons a 3D diagram, a few sliders and live numbers. Feedback on v1:

1. These are *software* components. They should look and feel like the real thing to someone who will use them.
2. More interaction: adjust and control things while learning.
3. Use real application icons (or better).
4. Not just visualization: learners must **learn and implement**.

Constraints that stay: static site (Vite + React + Three.js), no backend, no accounts, works on a phone,
adding a lesson is mostly data, one consistent visual language.

---

## 1. Product design

### 1.1 One story across the course

Every lesson is the same growing online shop, `shop.example.com`. Each lesson is the next problem
that shop hits (customers can't find it → one server melts → product pages are slow → …).
Parts are **real products** with real names, logos, log formats, config files and commands.

### 1.2 Lesson flow: Learn → Explore → Build → Prove

The right-hand panel becomes a 4-step path. Steps can be opened in any order; each shows a tick when done.

| Step | What the learner does | Counts as done when |
|---|---|---|
| **Learn** | Reads the concept: Overview, How it works, Real world | (no check) |
| **Explore** | Plays 3–4 **missions**: a situation in the live system with a goal ("Black Friday: traffic tripled and one server is returning 503s. Get Errors/s to 0."). They use controls, failures and the terminal to fix it. Checked automatically. | every mission's goal held for a few seconds |
| **Build** | **Code lab**: implements the core algorithm in JavaScript in an in-browser editor (round robin, LRU cache, token bucket, hash ring, …). Runs tests. Then **deploys their code into the live simulation**: the 3D system now runs on *their* function. Buggy code is visibly buggy (all traffic lands on Server A). | all lab tests pass |
| **Prove** | 4-question quiz | all correct |

A lesson is complete when Explore, Build and Prove are all done. Header and sidebar show progress per lesson (three ticks).

### 1.3 Realism layer ("it's Nginx, not a box")

- **Tech identity.** Every part declares the real product it runs (`tech: "nginx"`). Its label shows the product's app icon + role ("Load balancer · NGINX"), and the 3D model carries the logo as a plate. Icons come from the `simple-icons` package (brand glyph + brand colour). They are trademarks of their owners, used here only to name the product.
- **Inspector.** Clicking a part opens it in the dock: what it is, a **live log tail** in that product's real log format (nginx access log, `redis-cli MONITOR`, PostgreSQL log…), and its **live config file** (`/etc/nginx/conf.d/shop.conf`) that rewrites itself as the learner moves controls, so every control maps to a real line of config.
- **Terminal.** A terminal in the dock runs real commands (`curl -i http://shop.example.com/products/42`, `dig shop.example.com`, `redis-cli GET product:42`, `psql -c "SELECT …"`). A command sends **one traced request** through the 3D system (a tag rides on the packet: `GET /products/42` → `MISS` → `200 OK 48 ms`) and prints realistic output (`X-Cache: HIT`, `HTTP/1.1 429 Too Many Requests`, `Retry-After: 1`). Commands are clickable chips; typing them also works.
- **Metrics.** Live numbers get sparkline charts (last ~30 s) like a monitoring dashboard.

### 1.4 Interactivity layer

- Speed control (0.5× / 1× / 2×), Pause, Reset.
- **Spike** button: 3 seconds of 5× traffic.
- **Scale out/in**: sliders that really add and remove machines in the 3D scene (servers, workers, shards).
- Failure injection on any `failable` part (already exists), now with real consequences (health-check delay, 502s, redelivery).
- Terminal commands (send one request and trace it).
- Missions set the stage (`setup`) and check the goal live, with a progress bar.

### 1.5 Layout

```
┌ header: ☰  Learn System Design                         progress ┐
├──────────────────────────────────────────┬──────────────────────┤
│ 3D stage (badges, legend, packet tags)   │ Lesson panel         │
│                                          │ [Learn][Explore]     │
│                                          │ [Build][Quiz]        │
├──────────────────────────────────────────┤                      │
│ dock: ▶ ⟲  0.5× 1× 2×  ⚡Spike            │                      │
│ [Controls+Metrics] [Terminal] [Inspect]  │                      │
└──────────────────────────────────────────┴──────────────────────┘
```

- Lesson list is a slide-out drawer below 1600 px wide (always visible above).
- In **Build**, the lesson panel widens (`clamp(480px, 44vw, 720px)`) for the editor; the 3D stage stays visible so learners watch their code run.
- Phone: stage, dock, lesson panel stacked.
- Selecting a part switches the dock to **Inspect** (replaces the floating part card).

---

## 2. Technical design

### 2.1 Simulation runs in a Web Worker

Why: learner code must be able to drive the simulation, and learner code has infinite loops. The UI thread must never freeze.

```
main thread                                   sim worker
───────────                                   ──────────
<Simulation> (R3F)  ── step{dt, params, failed, speed, mission} ──▶  SimEngine.step()
  draws instanced packets  ◀── frame{positions, colours, tags} ────  (scenario + packets + learner policy)
  writes store             ◀── ui{stats, logs, terminal, mission, config, policyError}
watchdog: no reply for 2.5 s → terminate worker, restart with built-in behaviour, tell the learner.
```

- **`SimEngine`** (`packages/learn-engine/src/sim/engine.ts`) is a plain class with no DOM/Three imports. It owns: scenario state, packets, per-part log buffers, terminal buffer, mission evaluation, a seeded RNG. It is used by the worker *and directly by unit tests* (deterministic).
- The main thread drives time: one `step` message per animation frame, at most one in flight. A hidden tab therefore pauses the simulation.
- Scenario code stays synchronous and simple; the learner's code runs inside the worker next to it.

### 2.2 Scenario contract (`packages/learn-engine/src/sim/types.ts`)

```ts
interface SimContext<P = unknown> {
  scene: SceneConfig; params: Params; failed: ReadonlySet<string>
  time: number            // sim seconds
  traffic: number         // 1 normally, 5 during a Spike: multiply your request rate by it
  policy?: P              // learner's code (via lab.toPolicy). undefined → built-in behaviour
  rand(): number          // seeded; never Math.random()
  emit(trip: Trip): void
  log(nodeId: string, text: string, tone?: Tone): void   // part's log, real log format
  print(text: string, tone?: Tone): void                 // learner's terminal
}

interface Trip {
  hops: string[]; color: string
  back?: boolean; backColor?: string; dropAt?: number; delay?: number; speed?: number
  tag?: string; backTag?: string; dropTag?: string       // text riding on a traced packet
  meta?: Record<string, unknown>
}

interface Scenario<S = any, P = any> {
  init(scene: SceneConfig, params: Params): S
  tick(state: S, ctx: SimContext<P>, dt: number): void
  onArrive?(state: S, trip: Trip, ctx: SimContext<P>, dropped: boolean): void
  onReturn?(state: S, trip: Trip, ctx: SimContext<P>): void       // response got back to hop 0
  stats?(state: S, ctx: SimContext<P>): Stat[]                    // Stat has optional `num` for the sparkline
  loads?(state: S): Record<string, number>
  cutEdges?(params: Params): [string, string][]
  config?(state: S, ctx: SimContext<P>): ConfigFile[]             // {node, path, lang, text}
  commands?: CommandSpec[]                                        // {id, cmd, about}
  onCommand?(state: S, id: string, ctx: SimContext<P>): void
  checks?: Record<string, (state: S, ctx: SimContext<P>) => boolean | number>   // keyed by mission id
}
```

### 2.3 Scene data (`scene.json`)

Nodes gain `tech` (key into `packages/learn-engine/src/tech.ts`), keep `label` as the *role*, and may have
`when: {param, gte | eq}` so a control can add/remove them. Hidden nodes and their cables are not drawn;
the camera always fits the full set so the view doesn't jump.

### 2.4 Missions

`missions.json` holds the words and the recipe; the scenario holds the logic.

```jsonc
{
  "id": "black-friday",
  "title": "Black Friday",
  "story": "Traffic just tripled and your single server is returning 503s.",
  "goal": "Get **Errors / s** to 0.",
  "hint": "One server handles about 5 req/s. Raise **Servers** until capacity beats traffic.",
  "setup": { "params": { "rps": 12, "servers": 1 } },
  "hold": 4,
  "solve": [{ "set": { "servers": 3 } }]      // used only by automated tests
}
```

- **Start** applies `setup` (reset + control values + failed parts) and makes the mission active.
- The engine evaluates only the active mission's `checks[id]` each tick. `true`/`1` must hold for `hold` sim-seconds (default 3).
- Automated tests prove every mission is **not already solved** after `setup` and **is solved** after applying `solve`.

### 2.5 Code labs

`packages/learn-content/src/lessons/NN-slug/lab.ts` default-exports a `Lab`:

```ts
interface Lab<API = any, P = any> {
  title: string
  brief: string            // markdown: the task and exact signatures
  exports: string[]        // top-level names the learner's code must define
  starter: string; solution: string; hints: string[]
  tests: { group?: string; name: string; run(api: API, t: Assert): void }[]
  toPolicy(api: API): P    // adapt learner code to what the scenario reads from ctx.policy
}
```

- **Run tests**: a short-lived *lab worker* evaluates the code with `new Function`, runs each test in try/catch, returns results. Main thread kills it after 3 s ("timed out — infinite loop?").
- **Deploy**: code is sent to the *sim worker*, evaluated there, adapted with `toPolicy`, and installed as `ctx.policy`. A thrown error or a stuck worker removes the policy, resets the scenario, and reports the error in the lab panel. Deploying is allowed even when tests fail: watching wrong code misbehave is the lesson.
- Language is JavaScript only (runs natively, no download). Code is saved in `localStorage` per lesson.
- Editor: CodeMirror 6, lazy-loaded.

### 2.6 Progress

`localStorage`: `{ [lessonId]: { missions: string[]; lab: boolean; quiz: boolean } }`, migrated from v1's
`string[]` of completed lessons (those become `quiz: true`).

### 2.7 Tests (Vitest)

- `tests/engine.test.ts`: packets arrive, drop, return; determinism with a seed; mission hold logic; policy error handling.
- `tests/lessons.test.ts`, for every lesson: scenario runs 60 sim-seconds clean; every mission has a check and vice versa; each mission unsolved after `setup`, solved after `solve`; lab solution passes all tests; starter fails at least one; solution policy runs in the engine without errors; every command prints something; `config()` returns text.

### 2.8 File ownership (who may edit what)

| Area | Files |
|---|---|
| Engine core | `packages/learn-engine/src/sim/{engine,worker,client,types}.ts`, `Simulation.tsx`, `tests/engine.test.ts` |
| Lab runtime | `packages/learn-engine/src/lab/*`, `tests/lab-runtime.test.ts` |
| Tech + 3D | `packages/learn-engine/src/tech.ts`, `packages/learn-engine/src/models/*`, `Labels.tsx`, `Node.tsx`, `Edge.tsx`, `Scene.tsx` |
| Shell UI | `src/ui/*`, `src/store/*`, `src/lib/*`, `src/styles/*`, `src/App.tsx` |
| A lesson | `packages/learn-content/src/lessons/NN-slug/*` and its one `packages/learn-engine/src/sim/scenarios/<name>.ts` |

---

## 3. Per-lesson plan (first draft — each lesson's author refines it)

| # | Lesson | Stack | Missions (Explore) | Lab (Build) |
|---|---|---|---|---|
| 1 | Client–Server & DNS | Chrome → Cloudflare DNS (resolver) → Nginx | Cut DNS lookups with caching · Survive a DNS outage with TTL · Move the site to a new IP fast (low TTL trade-off) | `class DnsCache { resolve(name, now, lookup) }` honouring TTL |
| 2 | Load Balancer | Chrome → Nginx → 1–5 Node.js servers | Black Friday (scale out) · Server crash (health checks) · Slow requests pile up (least connections) | `roundRobin(servers)`, `leastConnections(servers)` |
| 3 | Caching | Node.js → Redis + PostgreSQL | Database is melting (turn cache on) · Right-size the cache (≥ 80% hits, least memory) · Redis restarts cold (stampede) | `class LRUCache { get, set }` |
| 4 | CDN | Chrome ×3 regions → Cloudflare edges → Nginx origin | Far users are slow (CDN on) · Origin is overloaded (TTL) · Origin outage (edges keep serving) | `handleRequest(req, cache, now, fetchOrigin)` with TTL |
| 5 | Replication | Node.js → PostgreSQL primary + 2 replicas | Primary overloaded (read replicas) · Users don't see their own write (lag, read-your-writes) · Primary dies (promote a replica) | `routeQuery(query, cluster)` with read-your-writes |
| 6 | Sharding | Node.js router → Cassandra nodes | One DB is full (shard) · Add a node with `hash % N` (75% move) vs ring (25%) · A node dies | `class HashRing { addNode, removeNode, getNode }` with virtual nodes |
| 7 | CAP | 2 regions; CP like etcd, AP like Cassandra | Bank balance: never diverge (CP) · Shopping cart: never refuse (AP) · Heal and reconcile (last-write-wins loses data) | `handleWrite(mode, canReachPeer)` + `merge(a, b)` |
| 8 | Message Queues | Node.js → RabbitMQ → workers | Flash sale without losing orders (queue on) · Drain the backlog (add workers) · Worker crash loses nothing (acks) | `class JobQueue { enqueue, dequeue(now), ack }` with redelivery |
| 9 | Rate Limiting | Nginx `limit_req` → Node.js API | Bot takes the API down (limiter on) · Tune limit so the user is at 100% · Allow honest bursts | `class TokenBucket { allow(now) }` |
| 10 | API Gateway | Kong → Go / Node.js / Python services | Unauthenticated calls leak (auth at the edge) · Payments is down, the rest stays up · A bad route (404 vs 502) | `handle(request, routes, verifyToken)` |

## 4. Not in v2 (later)

- Free-form sandbox (drag any parts, connect them, run traffic).
- Editing config files by hand (v2 shows them live but they follow the controls).
- Accounts, sync, AI tutor, Python labs.
