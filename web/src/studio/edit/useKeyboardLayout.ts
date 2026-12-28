import { useEffect, useState } from 'react'

type LayoutMap = ReadonlyMap<string, string>
type KeyboardApi = { getLayoutMap?: () => Promise<LayoutMap> }

/** The letters of the real keyboard. Undefined where the browser does not tell them. */
export function useKeyboardLayout(): LayoutMap | undefined {
  const [layout, setLayout] = useState<LayoutMap>()
  useEffect(() => {
    let wanted = true
    const { keyboard } = navigator as Navigator & { keyboard?: KeyboardApi }
    keyboard
      ?.getLayoutMap?.()
      .then((map) => {
        if (wanted) setLayout(map)
      })
      .catch(() => {})
    return () => {
      wanted = false
    }
  }, [])
  return layout
}
