import { useRef, type ReactNode } from 'react'
import type { PlayerState } from '../audio/player.ts'
import { useTexts } from '../i18n/language.ts'
import styles from './PlayerBar.module.css'
import { useFrame } from './useFrame.ts'
import { useSpaceKey } from './useSpaceKey.ts'

/** A part of the song, as wide as it is long. */
export type BarPart = { name: string; label: string; kind: string; bars: number }

type Props = {
  title: string
  /** Beside the title: the time, or what the sound waits for. */
  children: ReactNode
  state: PlayerState
  ready: boolean
  onToggle: () => void
  parts?: readonly BarPart[]
  chosen: number | null
  /** While something is recorded, a jump would tear it from its place. */
  locked?: boolean
  onPart: (index: number) => void
  /** Where the sound is, as a fraction of all parts. */
  position: () => number | null
  /** On the pages that show one part: whether they go along with the music. */
  follow?: Follow
  volume: number
  onVolume: (volume: number) => void
}
/** `canMove` is false where the sound has only one part. */
export type Follow = { isOn: boolean; canMove: boolean; onChange: (isOn: boolean) => void }

/** Stays at the bottom of every page. What is chosen here is what the other pages work on. */
export function PlayerBar({ title, children, state, ready, onToggle, parts, chosen, locked, onPart, position, follow, ...sound }: Props) {
  const t = useTexts()
  const isPlaying = state !== 'stopped'
  const name = isPlaying ? t.stop : ready ? t.play : t.loadingSound
  useSpaceKey(onToggle)

  return (
    <section className={styles.bar} aria-label={t.player}>
      <button
        type="button"
        className={styles.play}
        aria-label={name}
        title={name}
        aria-keyshortcuts="Space"
        disabled={!ready && !isPlaying}
        onClick={onToggle}
      >
        <svg viewBox="-12 -12 24 24" aria-hidden="true">
          <path d={isPlaying ? 'M-7-7H7V7H-7Z' : 'M-5-9L10 0L-5 9Z'} />
        </svg>
      </button>
      <div className={styles.head}>
        <strong>{title}</strong>
        {children}
        {follow && (
          <label className={styles.follow}>
            <input
              type="checkbox"
              checked={follow.isOn}
              disabled={!follow.canMove}
              onChange={(event) => follow.onChange(event.target.checked)}
            />
            {t.follow}
          </label>
        )}
      </div>
      {parts && parts.length > 1 && (
        <div className={styles.parts} role="group" aria-label={t.sections}>
          {parts.map((part, index) => (
            <button
              key={index}
              type="button"
              data-kind={part.kind}
              aria-pressed={index === chosen}
              aria-label={part.label}
              title={part.label}
              disabled={locked}
              style={{ flexGrow: part.bars }}
              onClick={() => onPart(index)}
            >
              {part.name}
            </button>
          ))}
          <Playhead position={position} />
        </div>
      )}
      <label className={styles.volume}>
        {t.volume}
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={sound.volume}
          onChange={(event) => sound.onVolume(Number(event.target.value))}
        />
      </label>
    </section>
  )
}

function Playhead({ position }: { position: () => number | null }) {
  const line = useRef<HTMLDivElement>(null)
  useFrame(() => {
    const at = position()
    if (!line.current) return
    line.current.hidden = at === null
    line.current.style.left = `${(at ?? 0) * 100}%`
  })
  return <div ref={line} className={styles.playhead} aria-hidden="true" />
}
