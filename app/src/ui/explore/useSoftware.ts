import { useEffect, useState } from 'react'
import { loadSoftware, softwareNow, type SoftwareModule } from '../../lib/softwareLoad'

/** The software pages' data when `wanted`: undefined until it has loaded (lib/softwareLoad.ts). */
export function useSoftware(wanted: boolean): SoftwareModule | undefined {
  const [mod, setMod] = useState(softwareNow)
  useEffect(() => {
    if (!wanted || mod) return
    let live = true
    loadSoftware().then((m) => live && setMod(() => m))
    return () => {
      live = false
    }
  }, [wanted, mod])
  return mod
}
