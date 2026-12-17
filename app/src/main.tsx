import { isCheckoutPath } from './lib/checkoutPath'
import { isCoursesPath, isStudioPath, STUDIO_OPEN } from './lib/coursesPath'

// This boundary also catches a failed catalogue/module download before React can mount its error guard.
// Courses teachers make (/courses/) and the studio they make them in (/studio/) are pages of their own, as the checkout case is: neither loads the stage.
const entry = isCheckoutPath(location.pathname)
  ? import('./ui/checkout/entry')
  : isCoursesPath(location.pathname) || (STUDIO_OPEN && isStudioPath(location.pathname))
    ? import('./ui/course/entry')
    : import('./bootstrap')
void entry.catch(() => {
  const root = document.getElementById('root')!
  const message = document.createElement('p')
  message.textContent = 'RunEazy could not load. Check your connection and try again.'
  const retry = document.createElement('button')
  retry.textContent = 'Try again'
  retry.addEventListener('click', () => location.reload())
  root.className = 'lesson-loading'
  root.replaceChildren(message, retry)
})
