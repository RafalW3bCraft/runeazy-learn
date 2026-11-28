import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Play } from 'lucide-react'
import type { CommandSpec } from '@runeazy/learn-engine/types'
import { simBridge } from '@runeazy/learn-engine/sim/bridge'
import { useAppStore } from '../store/useAppStore'

const normalize = (text: string) => text.trim().replace(/\s+/g, ' ')

/**
 * A terminal for the lesson's real commands (curl, dig, redis-cli), in the strip (DESIGN.md 4). Running one sends a
 * single traced request through the live system and prints what the real tool would print. Commands can be pressed
 * or typed.
 */
export function Terminal({ commands }: { commands: CommandSpec[] }) {
  const lines = useAppStore((s) => s.terminal)
  const print = useAppStore((s) => s.printTerminal)
  const clear = useAppStore((s) => s.clearTerminal)
  const setPlaying = useAppStore((s) => s.setPlaying)
  const [typed, setTyped] = useState('')
  const [pick, setPick] = useState(commands[0]?.id ?? '')
  const screen = useRef<HTMLDivElement>(null)

  useEffect(() => {
    screen.current?.scrollTo({ top: screen.current.scrollHeight })
  }, [lines.length])

  const run = (id: string) => {
    setPlaying(true) // a paused system would never answer
    simBridge.current?.command(id)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = normalize(typed)
    setTyped('')
    if (!text) return
    if (text === 'clear') return clear()
    if (text === 'help') {
      return print([
        { text: '$ help', tone: 'cmd' },
        ...commands.map((c) => ({ text: `  ${c.cmd}\n      ${c.about}`, tone: 'info' as const })),
      ])
    }
    const match = commands.find((c) => normalize(c.cmd) === text)
    if (match) return run(match.id)
    print([
      { text: `$ ${text}`, tone: 'cmd' },
      { text: `command not available here: ${text.split(' ')[0]}. Type "help" to see what you can run.`, tone: 'err' },
    ])
  }

  return (
    <div className="term">
      <div className="term-out" ref={screen} role="log" aria-label="Terminal output">
        {lines.length === 0 && (
          <p className="term-note">
            Run a real command. It sends one request through the system so you can follow it, and prints what the real
            tool would print.
          </p>
        )}
        {lines.map((l, i) => (
          <pre key={i} data-tone={l.tone}>
            {l.text}
          </pre>
        ))}
      </div>
      <div className="term-cmds" aria-label="Commands you can run">
        <select className="sel" aria-label="A command to run" value={pick} onChange={(e) => setPick(e.target.value)} title={commands.find((c) => c.id === pick)?.about}>
          {commands.map((c) => (
            <option key={c.id} value={c.id}>
              {c.cmd}
            </option>
          ))}
        </select>
        <button type="button" className="btn is-s" title={commands.find((c) => c.id === pick)?.about} onClick={() => run(pick)}>
          <Play className="ic is-s" aria-hidden />
          Run
        </button>
      </div>
      <form className="term-in" onSubmit={submit}>
        <span aria-hidden>$</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder='type a command, or "help"'
          aria-label="Type a command"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </form>
    </div>
  )
}
