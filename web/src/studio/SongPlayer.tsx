import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fileName, fileUrl, isFinal, type FileType, type Job } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useMakeStems, useRetry, useSongInfo, useSound } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { Lyrics } from '../lyrics/Lyrics.tsx'
import { clockTime, sectionKind, type SongInfo } from '../song/songFile.ts'
import { Notice } from './Notice.tsx'
import { PlayButton } from './PlayButton.tsx'
import styles from './SongPlayer.module.css'
import { Vocals } from './Vocals.tsx'
import { useSpaceKey } from './useSpaceKey.ts'

/** The player can also play a saved song. */
const isOwn = (player: Player, job: Job) => player.key?.startsWith(`${job.id}:`) ?? false

type Props = { job: Job; player: Player; volume: number; onVolume: (volume: number) => void }
type Version = 'song' | 'loop'

const DOWNLOADS: readonly FileType[] = ['wav', 'loop', 'midi', 'stems']

/** Plays a song or its loop, and offers its files. While a song is rendered there is only the loop. */
export function SongPlayer({ job, player, volume, onVolume }: Props) {
  const t = useTexts()
  const retry = useRetry()
  const { makeStems } = useApi()
  // A song job has both. A loop job, and a beat of the earlier studio, have one file, which is a loop.
  const hasLoop = fileUrl(job, 'loop') !== undefined
  const hasWav = fileUrl(job, 'wav') !== undefined
  const hasBoth = hasLoop && hasWav
  const [chosen, setChosen] = useState<Version | null>(null)
  const version: Version = hasBoth ? (chosen ?? 'song') : 'loop'
  const type = hasLoop && version === 'loop' ? 'loop' : 'wav'
  const sound = useSound(job, type)
  const info = useSongInfo(job).data
  const state = useSyncExternalStore(player.subscribe, () => (isOwn(player, job) ? player.state : 'stopped'))
  const [failure, setFailure] = useState<unknown>(null)
  /** A jump would tear the recording from its place. */
  const [isRecording, setRecording] = useState(false)
  /** Where the next play starts, as a fraction. */
  const from = useRef(0)

  useEffect(
    () => () => {
      if (player.key?.startsWith(`${job.id}:`)) player.stop()
    },
    [player, job.id],
  )

  function play(fraction: number, data = sound.data) {
    if (!data) return
    setFailure(null)
    // Who has started with the loop goes on with it when the song is ready.
    setChosen(version)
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
    setFailure(null)
    setChosen(next)
  }

  function jump(fraction: number) {
    if (state === 'playing') player.seek(fraction)
    else play(fraction)
  }

  const sections = version === 'song' || !hasLoop ? info?.sections : undefined
  const downloads = DOWNLOADS.flatMap((each) => {
    const url = fileUrl(job, each)
    if (!url) return []
    const label = each === 'wav' && !hasLoop ? (job.length === 'loop' ? t.loopWav : t.beatWav) : t.files[each as 'wav']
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
        <Sections info={info} job={job} player={player} ready={sound.data !== undefined && !isRecording} onJump={jump} />
      )}

      <div className={styles.controls}>
        <PlayButton state={state} ready={sound.data !== undefined} onClick={toggle} />
        <Time job={job} player={player} seconds={info && (version === 'song' || !hasLoop) ? info.seconds : null} />
        <Volume volume={volume} onVolume={onVolume} />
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

      {job.styleId && sound.data && (
        <Vocals
          key={`${job.id}:${type}`}
          job={job}
          sound={{ key: `${job.id}:${type}`, data: sound.data, loop: version === 'loop' }}
          sections={sections ?? []}
          player={player}
          onRecording={(started) => {
            setRecording(started)
            // The loop stays when the song is ready meanwhile.
            if (started) setChosen(version)
          }}
        />
      )}

      {job.styleId && info && <Lyrics key={job.id} job={job} info={info} />}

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
          {makeStems && isFinal(job) && job.styleId && !fileUrl(job, 'stems') && (
            <li>
              <MakeStems job={job} makeStems={makeStems} />
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}

export function Volume({ volume, onVolume }: Pick<Props, 'volume' | 'onVolume'>) {
  const t = useTexts()
  return (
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
  )
}

/** Stems take a while and many megabytes, so they are made only for those who want them. */
function MakeStems({ job, makeStems }: { job: Job; makeStems: (id: string) => Promise<Job> }) {
  const t = useTexts()
  const ask = useMakeStems(makeStems)
  const isMaking = job.stems === 'MAKING' || ask.isPending
  return (
    <>
      <button type="button" className="button" disabled={isMaking} onClick={() => ask.mutate(job.id)}>
        {isMaking ? t.makingStems : t.makeStems}
      </button>
      {ask.error ? (
        <Notice message={messageOf(ask.error, t)} />
      ) : (
        job.stems === 'FAILED' && !isMaking && <Notice message={t.stemsFailed} />
      )}
    </>
  )
}

/** The position of the player in this song, asked again for every frame. */
function useFrame(job: Job, player: Player, show: (position: number) => void) {
  useEffect(() => {
    let frame = 0
    const draw = () => {
      show((isOwn(player, job) && player.position()) || 0)
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  })
}

function Time({ job, player, seconds }: { job: Job; player: Player; seconds: number | null }) {
  const text = useRef<HTMLSpanElement>(null)
  useFrame(job, player, (position) => {
    if (text.current && seconds !== null) {
      text.current.textContent = `${clockTime(position * seconds)} / ${clockTime(seconds)}`
    }
  })
  return <span ref={text} className={styles.time} />
}

type SectionsProps = {
  job: Job
  info: SongInfo
  player: Player
  /** Whether the file has arrived, so that there is something to jump in. */
  ready: boolean
  onJump: (fraction: number) => void
}

/** The parts of the song, each as wide as it is long. A click continues there. */
function Sections({ job, info, player, ready, onJump }: SectionsProps) {
  const t = useTexts()
  const playhead = useRef<HTMLDivElement>(null)
  useFrame(job, player, (position) => {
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
