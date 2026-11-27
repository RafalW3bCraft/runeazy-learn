/** The workers that run the engine with these lessons' labs in it: the live system, and one lab run. */
export const createSimWorker = () => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
export const createLabWorker = () => new Worker(new URL('./lab.worker.ts', import.meta.url), { type: 'module' })
