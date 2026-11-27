import type { Story } from '../systemDesignStories'

// A LiveKit stand-up of x people, y of them with cameras on. Alice gets a JWT from the app server, joins over the
// WebSocket on 7880 and uploads her tracks once (camera as simulcast layers). The SFU forwards every published track to
// the x - 1 others, picking a layer per viewer, and they answer with RTCP. The office laptop's UDP is dropped by its
// firewall, so its copies go through the embedded TURN relay over TLS on 443. Tracks forwarded = (x + min(x, y)) * (x - 1).
// Same numbers as tools/rollout/realtime-media.py.
const SHOWN = 6
const PEOPLE = ['bob', 'carol', 'dan', 'erin', 'femi', 'gita', 'hugo', 'ines', 'jon', 'kai']
const cams = (r: { x: number; y: number }) => Math.min(r.x, r.y)

const story: Story = {
  flows: [
    {
      hops: ['alice', 'app'],
      color: 'request',
      times: () => 1,
      tag: 'token',
      back: true,
      backColor: 'hit',
      backTag: 'JWT',
      log: { node: 'app', line: () => `POST /api/token identity=alice room=standup grants=roomJoin,canPublish 200` },
    },
    {
      hops: ['alice', 'sfu'],
      color: 'request',
      times: () => 1,
      tag: 'WS /rtc',
      back: true,
      backColor: 'hit',
      backTag: 'joined',
      log: { node: 'sfu', line: (r) => `INFO livekit participant joined {"room": "standup", "participant": "alice", "others": ${r.x - 1}}` },
    },
    {
      // Alice's whole upload: her mic, and her camera as simulcast layers when cameras are on.
      hops: ['alice', 'sfu'],
      color: 'sync',
      times: () => 1,
      tag: (r) => (cams(r) > 0 ? 'cam 3 layers' : 'mic opus'),
      log: { node: 'sfu', line: (r) => `track published {"participant": "alice", "tracks": ${cams(r) > 0 ? '"mic, camera (simulcast q,h,f)"' : '"mic"'}}` },
    },
    {
      // Copies to the participants on open networks: one large tile gets the high layer, thumbnails the low one.
      hops: ['sfu', 'room'],
      color: 'sync',
      times: (r) => Math.min(Math.max(0, r.x - 2), SHOWN),
      tag: (r, i) => (cams(r) === 0 ? 'mic' : i === 0 ? 'high' : 'low'),
      back: true,
      backColor: 'hit',
      backTag: 'RTCP',
      log: { node: 'sfu', line: (r, i) => `forwarding alice to ${PEOPLE[i % PEOPLE.length]} layer=${cams(r) === 0 ? 'AUDIO' : i === 0 ? 'HIGH' : 'LOW'} (${(r.x + cams(r)) * (r.x - 1)} tracks out)` },
    },
    {
      // The office laptop tries UDP first; its firewall drops it.
      hops: ['office', 'turn'],
      color: 'miss',
      times: () => 1,
      tag: 'ICE UDP',
      dropAt: 1,
      dropTag: 'blocked',
      log: { node: 'office', line: () => `ICE candidate pair host udp 10.2.0.14:50112 -> sfu failed (timeout)`, tone: 'warn' },
    },
    {
      hops: ['sfu', 'turn', 'office'],
      color: 'sync',
      times: () => 1,
      tag: 'TLS :443',
      back: true,
      backColor: 'hit',
      backTag: 'RTCP',
      log: { node: 'turn', line: () => `TURN allocation relay tls turn.example.com:443 for office-laptop: ok` },
    },
  ],
  readings: [
    { node: 'alice', label: 'Copies up', value: () => 1 },
    { node: 'app', label: 'Tokens', value: (r) => r.x },
    { node: 'sfu', label: 'Tracks forwarded', value: (r) => r.value },
    { node: 'room', label: 'Published', value: (r) => r.x + cams(r) },
    { node: 'turn', label: 'Relayed', value: () => 1 },
  ],
  config: {
    node: 'sfu',
    path: '/etc/livekit.yaml',
    text: (r) => [
      `port: 7880                 # WebSocket signalling`,
      `rtc:`,
      `  tcp_port: 7881`,
      `  port_range_start: 50000`,
      `  port_range_end: 60000`,
      `turn: { enabled: true, tls_port: 5349 }   # 443 in front`,
      `# room standup: ${r.x} mics + ${cams(r)} cameras = ${r.x + cams(r)} tracks`,
      `# each to ${r.x - 1} others: ${r.value} tracks forwarded`,
    ].join('\n'),
  },
}

export default story
