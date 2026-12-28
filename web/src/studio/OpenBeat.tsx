import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { fileName, fileUrl, isFinal, type BeatRequest, type Job, type Usul } from '../api/beatApi.ts'
import { useBeatFile, usePattern, useRetry, useSaveAgain, useSound, type useJob } from '../api/queries.ts'
import type { LoopPlayer } from '../audio/loopPlayer.ts'
import { BARS } from '../beat/pattern.ts'
import { barSeconds, createTimeline, parseMeter, type Timeline } from '../beat/timeline.ts'
import type { Kits } from '../beat/preset.ts'
import { useTexts } from '../i18n/language.ts'
import { failureOf, messageOf } from '../i18n/messages.ts'
import { quartersPerMinute, requestOf } from '../settings/settings.ts'
import { DrumHead } from './DrumHead.tsx'
import { Grid } from './Grid.tsx'
import { Notice } from './Notice.tsx'
import { PlayButton } from './PlayButton.tsx'
import { editBeat, openBeat } from './place.ts'
import styles from './OpenBeat.module.css'
import { usePlayhead, type Clock } from './playhead.ts'
import { Progress } from './Progress.tsx'
import { Slider } from './Slider.tsx'
import { Stage } from './Stage.tsx'
import { useSpaceKey } from './useSpaceKey.ts'

const SILENT: Clock = { running: false, read: () => null }

type Common = {
  kits: Kits | undefined
  player: LoopPlayer
  volume: number
  onVolume: (volume: number) => void
  /** A problem with a request that was made from this page. */
  notice: ReactNode
  busy: boolean
  onMake: (request: BeatRequest) => void
  lockedSeed: string | null
  onLockSeed: (seed: number) => void
}

type OpenProps = Common & { id: string; job: ReturnType<typeof useJob>; usuls: readonly Usul[] }

export function OpenBeat({ id, job, usuls, ...common }: OpenProps) {
  const t = useTexts()
  const retry = useRetry()
  const usul = usuls.find((each) => each.id === job.data?.usulId)
  const timeline = useMemo(() => createTimeline(parseMeter(usul?.meter ?? '4/4'), usul?.grouping ?? [], BARS), [usul])
  const problem = job.error ?? (job.data ? null : job.failureReason)

  if (job.data?.state === 'COMPLETED') {
    return <ReadyBeat job={job.data} usul={usul} emptyTimeline={timeline} {...common} />
  }
  const label = usul ? t.drum(usul.meter, usul.grouping.join('+')) : t.loading
  const inProgress = job.data && !isFinal(job.data) ? job.data : undefined
  return (
    <>
      <Stage
        usul={usul}
        drum={<WaitingDrum timeline={timeline} label={label} job={inProgress} />}
      >
        {common.notice}
        {problem ? (
          <Notice message={messageOf(problem, t)}>
            <button type="button" className="button" onClick={() => retry(['job', id])}>
              {t.tryAgain}
            </button>
          </Notice>
        ) : job.data?.state === 'FAILED' ? (
          <FailedJob job={job.data} kits={common.kits} busy={common.busy} onMake={common.onMake} />
        ) : inProgress ? (
          <Progress job={inProgress} connected={job.connected} />
        ) : (
          <p role="status">{t.loading}</p>
        )}
      </Stage>
      <Grid timeline={timeline} notes={[]} clock={SILENT} startBar={0} />
    </>
  )
}

/** While a beat is made, the drum counts its groups at its tempo. */
function WaitingDrum({ timeline, label, job }: { timeline: Timeline; label: string; job?: Job }) {
  const speed = job && quartersPerMinute(job.tempo)
  const clock = useMemo<Clock>(() => {
    if (!speed) return SILENT
    const seconds = barSeconds(timeline, speed) * timeline.bars
    return { running: true, read: () => ((performance.now() / 1000) % seconds) / seconds }
  }, [timeline, speed])
  return <DrumHead timeline={timeline} label={label} clock={clock} countsOnly />
}

function FailedJob({ job, kits, busy, onMake }: { job: Job } & Pick<Common, 'kits' | 'busy' | 'onMake'>) {
  const t = useTexts()
  const { sameSeed, ...message } = failureOf(job, t)
  const saveAgain = useSaveAgain(openBeat)
  return (
    <>
      {saveAgain.error && <Notice message={messageOf(saveAgain.error, t)} />}
      <Notice message={message}>
        <button
          type="button"
          className="button"
          disabled={busy || saveAgain.isPending}
          onClick={() =>
            job.parentId
              ? saveAgain.mutate({ job, key: crypto.randomUUID() })
              : onMake(requestOf(job, { sameSeed }, kits))
          }
        >
          {sameSeed ? t.tryAgain : t.anotherTake}
        </button>
      </Notice>
    </>
  )
}

type ReadyProps = Common & { job: Job; usul?: Usul; emptyTimeline: Timeline }

function ReadyBeat({ job, usul, emptyTimeline, player, volume, onVolume, notice, busy, ...props }: ReadyProps) {
  const t = useTexts()
  const pattern = usePattern(job, usul?.grouping ?? [])
  const sound = useSound(job)
  const file = useBeatFile(job)
  const [startBar, setStartBar] = useState(0)
  const [playingBar, setPlayingBar] = useState<number | null>(null)
  const [playError, setPlayError] = useState<unknown>(null)
  const state = useSyncExternalStore(player.subscribe, () => player.state)
  const isPlaying = state !== 'stopped'

  const { timeline, notes } = pattern.data ?? { timeline: emptyTimeline, notes: [] }
  const clock = useMemo<Clock>(
    () => ({ running: state === 'playing', read: () => player.position() }),
    [player, state],
  )
  usePlayhead(clock, timeline, (move) => setPlayingBar(move?.at.bar ?? null))
  // Another beat, or none, must not leave this one playing.
  useEffect(() => () => player.stop(), [player])

  function toggle() {
    if (isPlaying) return player.stop()
    if (!sound.data) return
    setPlayError(null)
    player.play(job.id, sound.data, startBar / timeline.bars).catch(setPlayError)
  }
  useSpaceKey(toggle)

  function startAt(bar: number) {
    setStartBar(bar)
    player.seek(bar / timeline.bars)
  }

  const bar = playingBar ?? startBar
  const fileError = sound.error ?? pattern.error
  const midi = fileUrl(job, 'midi')
  const wav = fileUrl(job, 'wav')
  const isLocked = props.lockedSeed === String(job.seed)
  return (
    <>
      <Stage
        usul={usul}
        drum={
          <DrumHead
            timeline={timeline}
            notes={notes}
            bar={bar}
            label={`${t.bar(bar + 1)}. ${t.drum(timeline.meter.join('/'), timeline.groups.map(({ size }) => size).join('+'))}`}
            clock={clock}
          />
        }
      >
        {notice}
        {playError !== null && <Notice message={messageOf(playError, t)} />}
        {fileError && (
          <Notice message={messageOf(fileError, t)}>
            <button
              type="button"
              className="button"
              onClick={() => {
                if (sound.error) void sound.refetch()
                if (pattern.error) void pattern.refetch()
              }}
            >
              {t.tryAgain}
            </button>
          </Notice>
        )}

        <dl className={styles.facts}>
          {job.parentId && (
            <div>
              <dt>{t.edited}</dt>
              <dd>
                <button type="button" className="link" onClick={() => openBeat(job.parentId!)}>
                  {t.openParent}
                </button>
              </dd>
            </div>
          )}
          <div>
            <dt>{t.tempo}</dt>
            <dd>
              {job.tempo.bpm} {t.perMinute[job.tempo.unit]}
              {/* No row of its own, the grid below needs the height. */}
              <span>
                <strong>{t.kit}</strong> <span>{t.kits[job.kit] ?? job.kit}</span>
              </span>
              {job.drums && (
                <span>
                  <strong>{t.drums}</strong>{' '}
                  <span>
                    {job.drums.style
                      ? `${t.drumSources.learned}, ${t.drumStyles[job.drums.style] ?? job.drums.style}`
                      : t.drumSources.trap}
                  </span>
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>{t.settings}</dt>
            <dd>{t.amounts(job.density, job.variation, job.groove)}</dd>
          </div>
          <div>
            <dt>{t.seed}</dt>
            <dd>
              {job.seed}
              {isLocked ? (
                <span>{t.seedKept}</span>
              ) : (
                <button type="button" className="link" onClick={() => props.onLockSeed(job.seed)}>
                  {t.keepSeed}
                </button>
              )}
            </dd>
          </div>
        </dl>

        <div className={styles.actions}>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => props.onMake(requestOf(job, { sameSeed: false }, props.kits))}
          >
            {t.anotherTake}
          </button>
          <span className={styles.downloads}>
            <a className="link" href={midi} download={fileName(job, 'midi')}>
              {t.downloadMidi}
            </a>
            <a className="link" href={wav} download={fileName(job, 'wav')}>
              {t.downloadWav}
            </a>
          </span>
        </div>
        {job.parentId && <p className="small-print">{t.downloadNote}</p>}
      </Stage>
      <div className={styles.transport}>
        <PlayButton state={state} ready={sound.data !== undefined} onClick={toggle} />
        <Slider
          label={t.volume}
          value={volume}
          min={0}
          max={1}
          hideValue
          onChange={onVolume}
        />
        {!job.editable || file.data === null ? (
          <p className={styles.fixed}>{job.editable ? t.edit.tooOld : t.edit.otherVersion}</p>
        ) : (
          <button
            type="button"
            className={`button ${styles.edit}`}
            disabled={!file.data}
            onClick={() => editBeat(job.id)}
          >
            {t.edit.open}
          </button>
        )}
      </div>
      <Grid
        timeline={timeline}
        notes={notes}
        clock={clock}
        startBar={startBar}
        onStartBar={sound.data && startAt}
      />
    </>
  )
}
