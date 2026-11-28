import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

/** A square button with an icon only (bar.css .ibtn, 32 x 32): its name is its aria-label, and its title. */
export function IconButton({
  label,
  boxed,
  children,
  className,
  title,
  ...rest
}: { label: string; boxed?: boolean; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'>) {
  return (
    <button type="button" className={cls('ibtn', boxed && 'is-boxed', className)} aria-label={label} title={title ?? label} {...rest}>
      {children}
    </button>
  )
}
