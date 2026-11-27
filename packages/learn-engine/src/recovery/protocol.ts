export const verificationSql = 'SELECT id, status, total_cents FROM orders WHERE id = $1'
export type Order = { id: number; status: string; total_cents: number }
export type LabAction = { type: 'start' } | { type: 'restore'; archive: number; target: number } | { type: 'query'; id: number }
export interface LabResult { message: string; rows?: Order[]; verified?: boolean; canQuery: boolean }
