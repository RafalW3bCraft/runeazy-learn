import { Moon, Sun } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'

/** The sheet switch: paper (light) or blueprint (dark). The choice is remembered. */
export function SheetSwitch({ compact }: { compact?: boolean }) {
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  const label = dark ? 'Switch to the paper (light) sheet' : 'Switch to the blueprint (dark) sheet'
  return (
    <button type="button" className={compact ? 'ibtn t44' : 'ibtn is-boxed'} aria-label={label} title={label} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? <Sun className="ic" aria-hidden /> : <Moon className="ic" aria-hidden />}
    </button>
  )
}
