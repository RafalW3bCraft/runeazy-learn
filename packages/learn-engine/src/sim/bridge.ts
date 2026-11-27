import type { SimClient } from './client'

/**
 * The running simulation, for UI outside the 3D canvas (terminal, spike
 * button). Set by <Simulation> while it is mounted.
 */
export const simBridge: { current: SimClient | null } = { current: null }
