/** The recovery lab's database, in a worker of its own. */
export const createRecoveryWorker = () => new Worker(new URL('./recovery.worker.ts', import.meta.url), { type: 'module' })
