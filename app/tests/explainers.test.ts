import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { EXPLAINERS } from '../src/ui/explain/registry'
import { KEYS, moved } from '../src/ui/explain/visuals/HashMod'
import { hitsAt } from '../src/ui/explain/visuals/HitRate'
import { lruAt } from '../src/ui/explain/visuals/Lru'
import { raftFrame } from '../src/ui/explain/visuals/RaftElection'
import { logFrame } from '../src/ui/explain/visuals/RaftLog'
import { RING_KEYS, owner } from '../src/ui/explain/visuals/Ring'
import { bucketAt } from '../src/ui/explain/visuals/TokenBucket'

describe('the explainers', () => {
  it('each belongs to a real idea of its topic, and has steps to show', () => {
    for (const [topic, byIdea] of Object.entries(EXPLAINERS)) {
      const lesson = getLesson(topic)
      expect(lesson, topic).toBeDefined()
      const ids = ideasOf(lesson!).map((i) => i.id)
      for (const [idea, x] of Object.entries(byIdea)) {
        expect(ids, `${topic} ${idea}`).toContain(idea)
        expect(x.steps.length, idea).toBeGreaterThan(3)
      }
    }
  })

  it('LRU: the captions say what the cache does', () => {
    expect(lruAt(4).order).toEqual(['D', 'C', 'B', 'A'])
    expect(lruAt(5)).toMatchObject({ hit: true, order: ['A', 'D', 'C', 'B'] })
    expect(lruAt(6)).toMatchObject({ hit: false, evicted: 'B' })
    expect(lruAt(7)).toMatchObject({ hit: true, ask: 'C' })
    expect(lruAt(8)).toMatchObject({ evicted: 'D' })
  })

  it('hit rate: 0%, 33%, then 67% with 4 database reads', () => {
    expect(hitsAt(3).rate).toBe(0)
    expect(Math.round(hitsAt(6).rate * 100)).toBe(33)
    expect(Math.round(hitsAt(12).rate * 100)).toBe(67)
    expect(hitsAt(12).misses).toBe(4)
  })

  it('hash % N: 3 to 4 shards moves 9 of 12 keys; the ring moves only the keys D takes', () => {
    expect(moved().length).toBe(9)
    expect(KEYS.length).toBe(12)
    const three = [{ id: 'A', at: 40 }, { id: 'B', at: 160 }, { id: 'C', at: 280 }]
    const four = [...three, { id: 'D', at: 220 }]
    const shifted = RING_KEYS.filter((k) => owner(k.at, three) !== owner(k.at, four))
    expect(shifted.length).toBe(3)
    expect(shifted.every((k) => owner(k.at, four) === 'D' && owner(k.at, three) === 'C')).toBe(true)
  })

  it('token bucket: 5 served and 1 refused in the burst, then all served', () => {
    const s = bucketAt(5)
    expect(s[0]).toMatchObject({ ok: 5, refused: 1, tokens: 0 })
    expect(s[3].tokens).toBe(2)
    expect(s[4]).toMatchObject({ ok: 3, refused: 0, tokens: 0 })
  })

  it('Raft: a leader needs 3 of 5 votes, and a write is committed on a majority', () => {
    expect(raftFrame(3).votes).toEqual(['S3'])
    expect(raftFrame(5).votes.length).toBe(3)
    expect(raftFrame(6).role.S3).toBe('leader')
    expect(logFrame(2).commit).toBe(3)
    const f = logFrame(3)
    expect(Object.values(f.logs).filter((l) => l.length === 4).length).toBe(3)
    expect(f.commit).toBe(4)
  })
})
