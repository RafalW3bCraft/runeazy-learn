import { expect, it } from 'vitest'
import { RecoveryExercise } from '@runeazy/learn-engine/recovery/exercise'

it('requires a complete archive, the pre-delete target and verification of the paid order', async () => {
  const lab = new RecoveryExercise()
  const verify = (id = 42) => lab.run({ type: 'query', id })
  const restore = (archive: number, target: number) => lab.run({ type: 'restore', archive, target })
  expect((await lab.run({ type: 'start' })).rows).toEqual([])
  expect((await restore(8, 10)).canQuery).toBe(false)
  expect((await verify()).canQuery).toBe(false)
  await restore(11, 11)
  expect((await verify()).rows).toEqual([])
  await restore(8, 8)
  expect(await verify()).toMatchObject({ rows: [{ status: 'pending' }], verified: false })
  await restore(11, 10)
  expect((await verify(41)).verified).toBe(false)
  expect(await verify()).toMatchObject({ rows: [{ id: 42, status: 'paid', total_cents: 2950 }], verified: true })
}, 30000)
