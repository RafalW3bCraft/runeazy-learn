const key = (lessonId: string) => `learn-runeazy:code:${lessonId}`

/** The learner's saved lab code for a lesson, if any. */
export function loadCode(lessonId: string): string | null {
  try {
    return localStorage.getItem(key(lessonId))
  } catch {
    return null
  }
}

export function saveCode(lessonId: string, code: string): void {
  try {
    localStorage.setItem(key(lessonId), code)
  } catch {
    /* storage blocked: the code lives only in this tab */
  }
}

export function clearCode(lessonId: string): void {
  try {
    localStorage.removeItem(key(lessonId))
  } catch {
    /* nothing to clear */
  }
}
