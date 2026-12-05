import { describe, expect, it } from 'vitest'
import { plain } from '@runeazy/learn-engine/lib/text'
import { lessons } from '@runeazy/learn-content/lessons'

/** Scene files keep labels in capitals; the screen shows them in ordinary case, with names written as their owners write them. */
describe('part labels in ordinary case', () => {
  it('keeps abbreviations, product names and host names right', () => {
    expect(plain('LOAD BALANCER')).toBe('Load Balancer')
    expect(plain('DNS RESOLVER')).toBe('DNS Resolver')
    expect(plain('POSTGRESQL')).toBe('PostgreSQL')
    expect(plain('MONGODB')).toBe('MongoDB')
    expect(plain('CAFE WI-FI ROUTER')).toBe('Cafe Wi-Fi Router')
    expect(plain('SQL SERVER (MASTER)')).toBe('SQL Server (Master)')
    expect(plain('API.STRIPE.COM')).toBe('api.stripe.com')
    expect(plain('EXAMPLE.COM WEB SERVER')).toBe('example.com Web Server')
    expect(plain('CLOUDFLARE 1.1.1.1')).toBe('Cloudflare 1.1.1.1')
    expect(plain('.ORG SERVERS')).toBe('.org Servers')
    expect(plain('DEAD-LETTER QUEUE')).toBe('Dead-letter Queue')
    expect(plain('ORCHESTRATOR')).toBe('orchestrator')
    expect(plain('SAGA ORCHESTRATOR')).toBe('Saga Orchestrator')
    expect(plain('ETCD CLUSTER')).toBe('etcd Cluster')
    expect(plain('SOUNDCLOUD STREAM')).toBe('SoundCloud Stream')
    expect(plain('ECS SCHEDULER')).toBe('ECS Scheduler')
    expect(plain('VPC CNI')).toBe('VPC CNI')
    expect(plain('EKS CONTROL PLANE')).toBe('EKS Control Plane')
  })

  it('never leaves a known product name in the wrong case on any stage', () => {
    const wrong = /\b(Postgresql|Mongodb|Mysql|Haproxy|Github|Wi-fi|Sql|Api|Dns|Cdn|Http|Ecs|Eks|Vpc|Cni)\b/
    for (const lesson of lessons) {
      for (const node of [...lesson.scene.nodes, ...(lesson.real?.scene?.nodes ?? [])]) {
        expect(plain(node.label ?? ''), `${lesson.meta.id}: ${node.label}`).not.toMatch(wrong)
      }
    }
  })
})
