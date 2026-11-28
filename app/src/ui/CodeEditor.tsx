import CodeMirror from '@uiw/react-codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic } from '@codemirror/lint'
import { Prec } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, keymap } from '@codemirror/view'
import { useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'

/** Underline syntax errors as the learner types, using the parse tree the editor already has. */
const syntaxLinter = linter((view) => {
  const diagnostics: Diagnostic[] = []
  syntaxTree(view.state)
    .cursor()
    .iterate((node) => {
      if (node.type.isError && diagnostics.length < 5) {
        diagnostics.push({
          from: node.from,
          to: Math.max(node.to, Math.min(node.from + 1, view.state.doc.length)),
          severity: 'error',
          message: 'Syntax error: something is missing or unexpected here.',
        })
      }
    })
  return diagnostics
})

const look = EditorView.theme({
  '&': { fontSize: '13px', height: '100%' },
  '.cm-scroller': { fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace", lineHeight: '1.55' },
  '.cm-content': { padding: '10px 0' },
  '.cm-gutters': { border: 'none' },
})

/** On the paper sheet the code sits on the sunk well, in the sheet's ink (DESIGN.md 5, --paper-sunk). */
const paper = EditorView.theme({
  '&': { backgroundColor: 'var(--paper-sunk)', color: 'var(--ink)' },
  '.cm-gutters': { backgroundColor: 'var(--paper-sunk)', color: 'var(--ink-3)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--paper-1)' },
})

/**
 * The code-lab editor (CodeMirror 6). Loaded lazily: it is the heaviest
 * piece of UI and only the Build step needs it.
 */
export default function CodeEditor({
  value,
  onChange,
  onRun,
}: {
  value: string
  onChange: (code: string) => void
  /** Cmd/Ctrl + Enter. */
  onRun: () => void
}) {
  const dark = useAppStore((s) => s.theme === 'dark')
  const extensions = useMemo(
    () => [
      javascript(),
      ...(dark ? [] : [paper]),
      syntaxLinter,
      look,
      EditorView.lineWrapping,
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onRun()
              return true
            },
          },
        ]),
      ),
    ],
    [onRun, dark],
  )

  return (
    <CodeMirror
      className="code-editor"
      value={value}
      onChange={onChange}
      theme={dark ? oneDark : 'light'}
      extensions={extensions}
      height="100%"
      basicSetup={{ foldGutter: false, tabSize: 2, highlightActiveLineGutter: true }}
      aria-label="Code editor. Press Escape then Tab to leave the editor."
    />
  )
}
