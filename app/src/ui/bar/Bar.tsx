import type { ReactNode } from 'react'
import { BarNav } from './BarNav'
import { Brand } from './Brand'
import { GitHubLink } from './GitHubLink'
import { SearchField } from './SearchField'
import { SheetSwitch } from './SheetSwitch'

/** The global bar (header.bar), the same on every screen: brand, the sections, search and the sheet. No overall progress or badges: the app runs without accounts, so progress is kept per topic. */
export function Bar({ actions }: { actions?: ReactNode } = {}) {
  return (
    <header className="bar">
      <Brand />
      <BarNav />
      <SearchField />
      <div className="bar-tools">
        {actions}
        <GitHubLink />
        <SheetSwitch />
      </div>
    </header>
  )
}
