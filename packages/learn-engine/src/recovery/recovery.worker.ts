import { RecoveryExercise } from './exercise'
import type { LabAction } from './protocol'

const exercise = new RecoveryExercise()
self.onmessage = async (event: MessageEvent<LabAction>) => {
  try {
    self.postMessage(await exercise.run(event.data))
  } catch (error) {
    self.postMessage({ message: error instanceof Error ? error.message : String(error), canQuery: false, fatal: true })
  }
}
