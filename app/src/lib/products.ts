import { TOOL_SUBJECTS } from './tools'

/** Products live in Tools, Internals and Build a cloud, not Learn: the tools, and the three clouds. */
export const PRODUCT_IDS = new Set([...TOOL_SUBJECTS.map((t) => t.id), 'aws', 'gcp', 'azure'])
