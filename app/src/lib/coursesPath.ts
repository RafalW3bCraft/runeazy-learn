// The addresses of the courses teachers make, apart from lib/courses.ts so that main.tsx can choose its entry without
// loading the catalogue.
export const COURSES_PATH = '/courses/'
export const isCoursesPath = (pathname: string) => /^\/courses\/?$/.test(pathname)
