import { cls } from '@runeazy/learn-engine/lib/cls'

/**
 * A switch (strip.css .switch): drawn 46 x 24, pressed through a 32 px area (44 on a phone, `touch`). On is filled
 * with ink. Locked before the guess when it is the task's control.
 */
export function Switch({ on, label, onChange, disabled, touch }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean; touch?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={cls('switch', on && 'is-on', touch && 't44s')}
      onClick={() => onChange(!on)}
    />
  )
}
