import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fileName, fileUrl, type FileType, type Job } from '../api/beatApi.ts'
import { useRetry, useSongInfo, useSound } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { clockTime, sectionKind, type SongInfo } from '../song/songFile.ts'
import { Notice } from './Notice.tsx'
import { PlayButton } from './PlayButton.tsx'
import styles from './SongPlayer.module.css'
import { useSpaceKey } from './useSpaceKey.ts'

type Props = { job: Job; player: Player; volume: number; onVolume: (volume: number) => void }
type Version = 'song' | 'loop'

const DOWNLOADS: readonly FileType[] = ['wav', 'loop', 'midi', 'stems']

/** Plays a completed song or its loop, and offers its files. */
export function SongPlayer({ job, player, volume, onVolume }: Props) {
  const t = useTexts()
  const retry = useRetry()
  // A song job has both. A loop job, and a beat of the earlier studio, have one file, which is a loop.
  const hasBoth = job.artifacts.some((artifact) => artifact.type === 'loop')
  const [chosen, setChosen] = useState<Version>('song')
  const version: Version = hasBoth ? chosen : 'loop'
  const type = hasBoth && version === 'loop' ? 'loop' : 'wav'
  const sound = useSound(job, type)
  const info = useSongInfo(job).data
  const state = useSyncExternalStore(player.subscribe, () => player.state)
  const [failure, setFailure] = useState<unknown>(null)
  /** Where the next play starts, as a fraction. */
  const from = useRef(0)

  useEffect(() => () => player.stop(), [player, job.id])

  function play(fraction: number, data = sound.data) {
    if (!data) return
    setFailure(null)
    player.play(`${job.id}:${type}`, data, fraction, version === 'loop').catch(setFailure)
  }

  function toggle() {
    if (state === 'stopped') play(from.current)
    else player.stop()
    from.current = 0
  }
  useSpaceKey(toggle)

  function choose(next: Version) {
    player.stop()
    from.current = 0
    setChosen(next)
  }

  function jump(fraction: number) {
    if (state === 'playing') player.seek(fraction)
    else play(fraction)
  }

  const sections = version === 'song' || !hasBoth ? info?.sections : undefined
  const downloads = DOWNLOADS.flatMap((each) => {
    const url = fileUrl(job, each)
    if (!url) return []
    const label = each === 'wav' && !hasBoth ? (job.length === 'loop' ? t.loopWav : t.beatWav) : t.files[each as 'wav']
    return [{ type: each, url, label }]
  })

  return (
    <div className={styles.player}>
      {hasBoth && (
        <fieldset className={styles.versions}>
          <legend className="visually-hidden">{t.version}</legend>
          {(['song', 'loop'] as const).map((each) => (
            <label key={each}>
              <input
                type="radio"
                name="version"
                className="visually-hidden"
                checked={version === each}
                onChange={() => choose(each)}
              />
              <span>{each === 'song' ? t.song : t.loopOnly}</span>
            </label>
          ))}
        </fieldset>
      )}

      {info && sections && sections.length > 1 && (
        <Sections info={info} player={player} ready={sound.data !== undefined} onJump={jump} />
      )}

      <div className={styles.controls}>
        <PlayButton state={state} ready={sound.data !== undefined} onClick={toggle} />
        <Time player={player} seconds={info && (version === 'song' || !hasBoth) ? info.seconds : null} />
        <label className={styles.volume}>
          {t.volume}
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => onVolume(Number(event.target.value))}
          />
        </label>
      </div>

      {(failure ?? sound.error) ? (
        <Notice message={messageOf(failure ?? sound.error, t)}>
          {sound.error && (
            <button type="button" className="button" onClick={() => retry(['sound', job.id, type])}>
              {t.tryAgain}
            </button>
          )}
        </Notice>
      ) : null}

      <div>
        <h2 className={styles.heading}>{t.download}</h2>
        <ul className={styles.downloads}>
          {downloads.map((file) => (
            <li key={file.type}>
              <a className="button" href={file.url} download={fileName(job, file.type)}>
                {file.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** The position of the player, asked again for every frame. */
function useFrame(player: Player, show: (position: number) => void) {
  useEffect(() => {
    let frame = 0
    const draw = () => {
      show(player.position() ?? 0)
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  })
}

function Time({ player, seconds }: { player: Player; seconds: number | null }) {
  const text = useRef<HTMLSpanElement>(null)
  useFrame(player, (position) => {
    if (text.current && seconds !== null) {
      text.current.textContent = `${clockTime(position * seconds)} / ${clockTime(seconds)}`
    }
  })
  return <span ref={text} className={styles.time} />
}

type SectionsProps = {
  info: SongInfo
  player: Player
  /** Whether the file has arrived, so that there is something to jump in. */
  ready: boolean
  onJump: (fraction: number) => void
}

/** The parts of the song, each as wide as it is long. A click continues there. */
function Sections({ info, player, ready, onJump }: SectionsProps) {
  const t = useTexts()
  const playhead = useRef<HTMLDivElement>(null)
  useFrame(player, (position) => {
    if (playhead.current) playhead.current.style.left = `${position * 100}%`
  })

  return (
    <div className={styles.sections} role="group" aria-label={t.sections}>
      {info.sections.map((section) => {
        const kind = sectionKind(section.name)
        const name = t.sectionNames[kind] ?? kind
        return (
          <button
            key={section.start}
            type="button"
            data-kind={kind}
            disabled={!ready}
            style={{ flexGrow: section.bars }}
            aria-label={t.jumpTo(name, clockTime(section.start))}
            title={`${name} ${clockTime(section.start)}`}
            onClick={() => onJump(section.start / info.seconds)}
          >
            <span>{name}</span>
          </button>
        )
      })}
      <div ref={playhead} className={styles.playhead} aria-hidden="true" />
    </div>
  )
}
