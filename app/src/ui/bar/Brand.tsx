import { useAppStore } from '../../store/useAppStore'

/** The mark: two white chevrons on the tile (the theme's --accent-mark), the same in both themes. */
export function BrandMark({ className = 'mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="16" fill="var(--accent-mark)" />
      <path d="M19.2 20.8 30.4 32 19.2 43.2" fill="none" stroke="#fff" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M33.6 20.8 44.8 32 33.6 43.2" fill="none" stroke="#fff" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.6" />
    </svg>
  )
}

/** The brand: the logo tile and the app's name. It goes home (the contents page): one move. */
export function Brand() {
  return (
    <a
      className="brand"
      href="/learn"
      onClick={(e) => {
        e.preventDefault()
        useAppStore.getState().navigate({})
      }}
    >
      <BrandMark />
      <b>RunEazy</b>
    </a>
  )
}
