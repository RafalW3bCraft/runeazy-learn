import type { ButtonHTMLAttributes } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 32 (s, the smallest target), 36 (the default) or 48 (l). */
  size?: 's' | 'm' | 'l'
  variant?: 'default' | 'ghost' | 'quiet' | 'danger'
  /** Drawn pressed (a toggle that is on). */
  pressed?: boolean
}

/** The button of the design (parts.css .btn): ink outline on a paper slip, a key shadow, pressed by 2 px. */
export function Button({ size = 'm', variant = 'default', pressed, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cls('btn', size === 's' && 'is-s', size === 'l' && 'is-l', variant !== 'default' && `is-${variant}`, pressed && 'is-pressed', className)}
      aria-pressed={pressed}
      {...rest}
    />
  )
}
