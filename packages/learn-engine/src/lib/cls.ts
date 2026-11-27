/** Join truthy class names. */
export const cls = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')
