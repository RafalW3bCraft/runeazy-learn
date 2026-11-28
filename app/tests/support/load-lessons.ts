import { loadAllLessons } from '@runeazy/learn-content/lessons'
// The engine's host, as the app provides it at start.
import '../../src/lib/stageHost'

// Existing content checks deliberately inspect complete lessons, rather than catalogue previews.
await loadAllLessons()
