import type { Screen as ScreenName } from '../../store/useAppStore'
import CanvasScreen from './CanvasScreen'
import ExamplesScreen from './ExamplesScreen'
import HomeScreen from './HomeScreen'
import IdeaScreen from './IdeaScreen'
import InsideScreen from './InsideScreen'
import QuizScreen from './QuizScreen'
import RealScreen from './RealScreen'
import TryScreen from './TryScreen'
import type { Screen } from './types'

/**
 * THE SCREEN REGISTRY (frozen): which module draws each screen that screenNow names. The landing page is not
 * here: it stays outside the frame. A package changes only the screen files it owns, never this one.
 */
export const SCREENS: Record<Exclude<ScreenName, 'landing' | 'outline'>, Screen> = {
  idea: IdeaScreen,
  examples: ExamplesScreen,
  try: TryScreen,
  quiz: QuizScreen,
  real: RealScreen,
  inside: InsideScreen,
  home: HomeScreen,
  canvas: CanvasScreen,
}

export type { Screen, ScreenKind, NextSpec } from './types'
