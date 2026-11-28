/**
 * The full picture: one map of a complete web system, shown in every topic's Real world step with that
 * topic's own parts highlighted. It is the same map each time, so the learner sees how the topics fit together.
 * Coordinates are in the map's own units (see MAP); each node names the topic that teaches it.
 */
export interface MapNode {
  id: string
  label: string
  x: number
  y: number
  w: number
  /** Lesson id of the topic that explains this part. Clicking the part opens it. */
  topic: string
}

export const MAP = { width: 360, height: 362, nodeHeight: 30 }

export const MAP_NODES: MapNode[] = [
  { id: 'client', label: 'Browser or app', x: 115, y: 6, w: 130, topic: 'client-server' },
  { id: 'dns', label: 'DNS', x: 14, y: 58, w: 86, topic: 'dns' },
  { id: 'cdn', label: 'CDN', x: 260, y: 58, w: 86, topic: 'cdn' },
  { id: 'limiter', label: 'Rate limiter', x: 48, y: 110, w: 122, topic: 'rate-limiting' },
  { id: 'gateway', label: 'API gateway', x: 190, y: 110, w: 122, topic: 'api-gateway' },
  { id: 'lb', label: 'Load balancer', x: 115, y: 162, w: 130, topic: 'load-balancer' },
  { id: 'server1', label: 'Server', x: 30, y: 214, w: 86, topic: 'client-server' },
  { id: 'server2', label: 'Server', x: 137, y: 214, w: 86, topic: 'client-server' },
  { id: 'server3', label: 'Server', x: 244, y: 214, w: 86, topic: 'client-server' },
  { id: 'cache', label: 'Cache', x: 14, y: 270, w: 86, topic: 'caching' },
  { id: 'db', label: 'Database', x: 137, y: 270, w: 86, topic: 'replication' },
  { id: 'queue', label: 'Queue', x: 260, y: 270, w: 86, topic: 'message-queues' },
  { id: 'replicas', label: 'Replicas', x: 60, y: 326, w: 86, topic: 'replication' },
  { id: 'shards', label: 'Shards', x: 166, y: 326, w: 86, topic: 'sharding' },
  { id: 'workers', label: 'Workers', x: 264, y: 326, w: 82, topic: 'message-queues' },
]

/** Who talks to whom. `side: true` marks a side trip (a lookup, static files) rather than the main path of a request. */
export const MAP_EDGES: { from: string; to: string; side?: boolean }[] = [
  { from: 'client', to: 'dns', side: true },
  { from: 'client', to: 'cdn', side: true },
  { from: 'client', to: 'limiter' },
  { from: 'limiter', to: 'gateway' },
  { from: 'gateway', to: 'lb' },
  { from: 'lb', to: 'server1' },
  { from: 'lb', to: 'server2' },
  { from: 'lb', to: 'server3' },
  { from: 'server1', to: 'cache' },
  { from: 'server2', to: 'db' },
  { from: 'server3', to: 'queue' },
  { from: 'db', to: 'replicas' },
  { from: 'db', to: 'shards' },
  { from: 'queue', to: 'workers' },
]
