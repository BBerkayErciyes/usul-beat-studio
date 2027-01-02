import { useEffect } from 'react'

/** Calls `show` for every frame. */
export function useFrame(show: () => void) {
  useEffect(() => {
    let frame = 0
    const draw = () => {
      show()
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  })
}
