// The engine's look: its tokens (scales and neutral colours), then its sheets. Then the playground's own layout.
import '@runeazy/learn-engine/styles/tokens.css'
import '@runeazy/learn-engine/styles/base.css'
import '@runeazy/learn-engine/styles/stage.css'
import '@runeazy/learn-engine/styles/margin.css'
import '@runeazy/learn-engine/styles/parts.css'
import '@runeazy/learn-engine/styles/phone.css'
import './playground.css'
// The engine's host, before anything draws the stage.
import './host'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Playground } from './Playground'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
)
