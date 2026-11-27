import { loadAllLessons } from '@runeazy/learn-content/lessons'
// The engine's host: the playground's, the one this repository draws with.
import '../../playground/src/host'

// Content checks inspect complete lessons, not catalogue previews.
await loadAllLessons()
