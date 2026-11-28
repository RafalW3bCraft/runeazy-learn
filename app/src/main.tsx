import { isCheckoutPath } from './lib/checkoutPath'

// This boundary also catches a failed catalogue/module download before React can mount its error guard.
const entry = isCheckoutPath(location.pathname) ? import('./ui/checkout/entry') : import('./bootstrap')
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
