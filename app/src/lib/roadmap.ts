import type { Level, NodeType, SceneNode, Vec3 } from '@runeazy/learn-engine/types'
import { levelRoad, type RoadTopic } from '@runeazy/learn-content/lessons/roadmaps'

/**
 * The home page's 3D roadmap: every topic of a level's road is a stop on one road that winds across the
 * stage. A stop is drawn as the part the topic is about (a DNS box, a database, a queue), so the road is also
 * a picture of what the level covers.
 */

/** The part that stands for each topic. Its logo comes from the topic's own scene. */
export const MODEL: Record<string, NodeType> = {
  'client-server': 'client',
  dns: 'dns',
  'load-balancer': 'loadbalancer',
  caching: 'cache',
  cdn: 'cdn',
  replication: 'database',
  sharding: 'database',
  'cap-theorem': 'database',
  'message-queues': 'queue',
  'rate-limiting': 'ratelimiter',
  'api-gateway': 'gateway',
  'http-https': 'server',
  'apis-rest': 'gateway',
  'scaling-up-out': 'server',
  'sql-nosql': 'database',
  'design-url-shortener': 'cloud',
  'indexes-slow-queries': 'database',
  'transactions-locks': 'database',
  'timeouts-retries-backoff': 'service',
  'pub-sub': 'queue',
  'realtime-websockets': 'client',
  'health-checks-failover': 'loadbalancer',
  'idempotency': 'service',
  'design-chat-system': 'cloud',
  'design-news-feed': 'cloud',
}

/** Length of one stretch of road between two stops. */
const STEP = 4
/** A road with more stops than this in a row is drawn smaller, and gets compact labels. */
export const LONG_ROW = 8

export interface RoadStop {
  item: RoadTopic
  node: SceneNode
}

export interface RoadPiece {
  from: Vec3
  to: Vec3
  /** Index of the stop this piece leaves from: the piece is travelled once that topic is complete. */
  after: number
}

export interface Roadmap {
  stops: RoadStop[]
  /** The road itself, piece by piece, including the corners of each turn. */
  road: RoadPiece[]
  /** Each module's name, written on the floor under its first stop. */
  modules: { name: string; pos: Vec3; ids: string[] }[]
}

/**
 * Lay a level's road out on the stage. The stage is seen from a corner, so a road that follows the floor's
 * grid and alternates "towards the viewer's right" with "away to the right" runs straight across the screen
 * as a zig-zag. After a row of stops it turns a corner, comes down, and zig-zags back the other way. Every
 * piece of road lies along a grid line, as on an isometric map.
 *
 * The road always has two rows, out and back, so it uses the width of the screen and stays easy to follow.
 */
export function roadmap(level: Level): Roadmap {
  const { topics, modules: groups } = levelRoad(level)
  const perRow = Math.ceil(topics.length / 2)
  // Each leg of the turn between the two rows. A long road is zoomed out to fit its width, which leaves
  // height to spare: the rows move further apart, so the labels of one never reach the other.
  const TURN = 5.4 + Math.max(0, perRow - LONG_ROW) * 1.3
  const points: [number, number][] = []
  const corners = new Map<number, [number, number]>()
  let x = 0
  let z = 0
  topics.forEach((_, i) => {
    if (i > 0) {
      const row = Math.floor(i / perRow)
      const inRow = i % perRow
      const back = row % 2 === 1
      if (inRow === 0) {
        // The turn: one leg out to the corner, one leg down to the next row. It bulges to the side the row ended on.
        if (back) x += TURN
        else z += TURN
        corners.set(i, [x, z])
        if (back) z += TURN
        else x += TURN
      } else if (inRow % 2 === 1) {
        if (back) z += STEP
        else x += STEP
      } else if (back) {
        x -= STEP
      } else {
        z -= STEP
      }
    }
    points.push([x, z])
  })
  // Centre the whole road on the stage.
  const cx = (Math.min(...points.map((p) => p[0])) + Math.max(...points.map((p) => p[0]))) / 2
  const cz = (Math.min(...points.map((p) => p[1])) + Math.max(...points.map((p) => p[1]))) / 2
  const at = ([px, pz]: [number, number]): Vec3 => [px - cx, 0, pz - cz]

  const stops = topics.map((item, i) => {
    const type = MODEL[item.id] ?? item.model ?? 'cloud'
    const tech = item.lesson?.scene.nodes.find((n) => n.type === type && n.tech)?.tech
    return { item, node: { id: item.id, type, pos: at(points[i]), label: item.title, tech } }
  })
  const road: RoadPiece[] = []
  for (let i = 1; i < points.length; i++) {
    const corner = corners.get(i)
    if (corner) {
      road.push({ from: at(points[i - 1]), to: at(corner), after: i - 1 }, { from: at(corner), to: at(points[i]), after: i - 1 })
    } else {
      road.push({ from: at(points[i - 1]), to: at(points[i]), after: i - 1 })
    }
  }
  const modules = groups.map((group) => {
    const first = stops.find((s) => s.item.id === group.ids[0])!
    return { name: group.name, pos: [first.node.pos[0] + 1.5, 0, first.node.pos[2] + 1.5] as Vec3, ids: group.ids }
  })
  return { stops, road, modules }
}
