// The theme before the first paint: the visitor's saved choice, else dark (the default).
// 'light' is the whiteboard, 'dark' the server room (tokens.css keys on data-theme).
try {
  var t = localStorage.getItem('theme')
  if (t !== 'light' && t !== 'dark') t = 'dark'
  document.documentElement.dataset.theme = t
  document.documentElement.classList.toggle('dark', t === 'dark') // shadcn's dark mode
  var m = document.querySelector('meta[name="theme-color"]')
  if (m && t === 'light') m.setAttribute('content', '#fafafa')
} catch (e) {}
