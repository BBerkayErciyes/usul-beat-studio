import { useEffect, useRef } from 'react'
import type { LoopPlayer } from '../../audio/loopPlayer.ts'
import { useTexts } from '../../i18n/language.ts'
import styles from './Editor.module.css'

type Props = { player: LoopPlayer; secondsPerBeat: number; beatsPerBar: number }

/** Counts the bar before a recording, then says that it records. */
export function RecordStatus({ player, secondsPerBeat, beatsPerBar }: Props) {
  const t = useTexts()
  const count = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = requestAnimationFrame(function show() {
      const elapsed = player.placeAt(performance.now(), 0)?.elapsed
      if (count.current) {
        const beat = elapsed === undefined ? 0 : Math.floor(elapsed / secondsPerBeat) + beatsPerBar + 1
        count.current.textContent = beat >= 1 && beat <= beatsPerBar ? String(beat) : ''
      }
      if (elapsed === undefined || elapsed < 0) frame = requestAnimationFrame(show)
    })
    return () => cancelAnimationFrame(frame)
  }, [player, secondsPerBeat, beatsPerBar])
  return (
    <p className={styles.recording}>
      <span role="status">{t.playing.recording}</span>
      <span ref={count} className={styles.count} data-count aria-hidden="true" />
    </p>
  )
}
