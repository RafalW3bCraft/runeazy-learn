// The addresses of the courses teachers make, apart from lib/courses.ts so that main.tsx can choose its entry without
// loading the catalogue: the player at /courses/ and the studio at /studio/.
export const COURSES_PATH = '/courses/'
export const STUDIO_PATH = '/studio/'
export const isCoursesPath = (pathname: string) => /^\/courses\/?$/.test(pathname)
export const isStudioPath = (pathname: string) => /^\/studio\/?$/.test(pathname)
