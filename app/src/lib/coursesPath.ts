// The addresses of the courses teachers make, apart from lib/courses.ts so that main.tsx can choose its entry without
// loading the catalogue: the player at /courses/ and the studio at /studio/.
export const COURSES_PATH = '/courses/'
export const STUDIO_PATH = '/studio/'
// The studio is hidden for now: its drafts live in one browser only. While this is false, /studio/ opens the app as any
// unknown address does, and nothing links to it. Course links made before keep opening at /courses/.
export const STUDIO_OPEN = false
export const isCoursesPath = (pathname: string) => /^\/courses\/?$/.test(pathname)
export const isStudioPath = (pathname: string) => /^\/studio\/?$/.test(pathname)
