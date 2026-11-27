/** Render any value the way a console would, safely and briefly. */
export function format(value: unknown, depth = 0): string {
  if (typeof value === 'string') return depth === 0 ? value : JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value)
  if (typeof value === 'bigint') return `${value}n`
  if (typeof value === 'symbol') return value.toString()
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`
  if (value instanceof Error) return `${value.name}: ${value.message}`
  if (depth > 3) return Array.isArray(value) ? '[…]' : '{…}'
  if (Array.isArray(value)) return `[${clip(value.map((v) => format(v, depth + 1)))}]`
  if (value instanceof Map)
    return `Map(${value.size}) {${clip([...value].map(([k, v]) => `${format(k, depth + 1)} => ${format(v, depth + 1)}`))}}`
  if (value instanceof Set) return `Set(${value.size}) {${clip([...value].map((v) => format(v, depth + 1)))}}`
  const name = (value as object).constructor?.name
  const body = clip(Object.entries(value as object).map(([k, v]) => `${k}: ${format(v, depth + 1)}`))
  return `${name && name !== 'Object' ? `${name} ` : ''}{${body ? ` ${body} ` : ''}}`
}

function clip(parts: string[], max = 12) {
  return parts.length > max ? `${parts.slice(0, max).join(', ')}, … ${parts.length - max} more` : parts.join(', ')
}

/** Like format(), but strings are quoted: for "expected X, got Y" messages. */
export const show = (value: unknown) => format(value, 1)
