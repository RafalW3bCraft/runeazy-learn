import { PGlite } from '@electric-sql/pglite'

import { verificationSql, type LabAction, type LabResult, type Order } from './protocol'

// These numbered teaching transactions are replayed as SQL against a copy of the physical data-directory snapshot.
// The companion native drill uses archived PostgreSQL WAL segments and a named restore point.
const commits = [
  { record: 8, sql: "INSERT INTO orders VALUES (42, 'pending', 2950)" },
  { record: 10, sql: "UPDATE orders SET status = 'paid' WHERE id = 42" },
  { record: 11, sql: 'DELETE FROM orders WHERE id = 42' },
]

export class RecoveryExercise {
  private db?: PGlite
  private base?: Blob
  private state: 'incident' | 'unavailable' | 'restored' = 'incident'

  async run(action: LabAction): Promise<LabResult> {
    if (action.type === 'start') {
      this.db = await PGlite.create()
      await this.db.exec("CREATE TABLE orders (id integer PRIMARY KEY, status text NOT NULL, total_cents integer NOT NULL); INSERT INTO orders VALUES (41, 'paid', 1200)")
      this.base = await this.db.dumpDataDir('none')
      for (const commit of commits) await this.db.exec(commit.sql)
      const { rows } = await this.db.query<Order>(verificationSql, [42])
      return { message: 'Incident database at record 11. Order 42 was deleted.', rows, canQuery: true }
    }
    if (!this.base || !this.db) throw new Error('Start a fresh incident to prepare the backup.')
    if (action.type === 'restore') {
      this.state = 'unavailable'
      if (action.target > action.archive) {
        return { message: `Restore stopped. The archive ends at record ${action.archive}, before target ${action.target}. Select the complete archive or an earlier target and retry.`, canQuery: false }
      }
      await this.db.close()
      this.db = await PGlite.create({ loadDataDir: this.base })
      for (const commit of commits) {
        if (commit.record <= action.target) await this.db.exec(commit.sql)
      }
      this.state = 'restored'
      return { message: `Restored a fresh copy through record ${action.target}. Run the query to inspect order 42.`, canQuery: true }
    }
    if (this.state === 'unavailable') return { message: 'Restore a reachable target before querying the recovery copy.', canQuery: false }
    const { rows } = await this.db.query<Order>(verificationSql, [action.id])
    const order = rows[0]
    const verified = this.state === 'restored' && order?.id === 42 && order.status === 'paid' && order.total_cents === 2950
    const message = verified ? 'Verified. Order 42 is paid and its total is 2950 cents.'
      : !order ? `Order ${action.id} is absent at this point.`
      : `Order ${order.id} is ${order.status} with a total of ${order.total_cents} cents.`
    return { message, rows, verified, canQuery: true }
  }
}
