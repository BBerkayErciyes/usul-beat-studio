import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { BeatRequest } from '../api/beatApi.ts'
import { ApiError } from '../api/errors.ts'
import { useCreateBeat, useJob, useKits, useRetry, useUsuls } from '../api/queries.ts'
import { LoopPlayer } from '../audio/loopPlayer.ts'
import { BARS } from '../beat/pattern.ts'
import { createTimeline, parseMeter } from '../beat/timeline.ts'
import { LANGUAGES, useLanguage, type Language } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { DEFAULTS } from '../settings/defaults.ts'
import {
  initialSettings,
  toRequest,
  withJob,
  withLockedSeed,
  type InvalidField,
  type Settings,
} from '../settings/settings.ts'
import { DrumHead } from './DrumHead.tsx'
import { Editor } from './edit/Editor.tsx'
import { Grid } from './Grid.tsx'
import { Notice } from './Notice.tsx'
import { OpenBeat } from './OpenBeat.tsx'
import type { Clock } from './playhead.ts'
import { RecentBeats } from './RecentBeats.tsx'
import { SettingsPanel } from './SettingsPanel.tsx'
import { Stage } from './Stage.tsx'
import { StrokeKey } from './StrokeKey.tsx'
import styles from './Studio.module.css'
import { openBeat, usePlace } from './place.ts'

const SILENT: Clock = { running: false, read: () => null }

/** Names of the API for the fields of the form. */
const FIELDS: Record<string, InvalidField> = { 'tempo.bpm': 'bpm', seed: 'seed' }

function refusedFields(error: unknown): InvalidField[] {
  if (!(error instanceof ApiError)) return []
  if (error.code === 'TEMPO_OUT_OF_RANGE') return ['bpm']
  return error.fields.flatMap((field) => FIELDS[field] ?? [])
}

/** On a narrow screen the settings are far below the stage, where the answer appears. */
function showStage() {
  window.scrollTo({ top: 0 })
}

export function Studio({ introduction }: { introduction?: ReactNode }) {
  const { t, language, setLanguage } = useLanguage()
  const retry = useRetry()
  const usuls = useUsuls()
  const kits = useKits().data
  const { beatId, editing } = usePlace()
  const job = useJob(beatId)
  const [edited, setEdited] = useState<Settings | null>(null)
  const create = useCreateBeat(openBeat)
  const [volume, setVolume] = useState(DEFAULTS.volume)
  const [player] = useState(() => {
    const created = new LoopPlayer()
    created.setVolume(DEFAULTS.volume)
    return created
  })
  useEffect(() => () => player.dispose(), [player])

  const settings = edited ?? (usuls.data ? initialSettings(usuls.data) : null)
  const usul = usuls.data?.find((each) => each.id === settings?.usulId)
  const timeline = useMemo(
    () => createTimeline(parseMeter(usul?.meter ?? '1/4'), usul?.grouping ?? [], BARS),
    [usul],
  )

  function change(next: Settings) {
    setEdited(next)
    if (create.isError) create.reset()
  }

  function make(request: BeatRequest) {
    create.mutate({ request, key: crypto.randomUUID() })
    showStage()
  }

  const notice = create.isError && (
    <Notice message={messageOf(create.error, t)}>
      {/* The same key again, so a beat whose answer was lost is not made twice. */}
      <button type="button" className="button" onClick={() => create.mutate(create.variables)}>
        {t.tryAgain}
      </button>
    </Notice>
  )
  const isAway = !usuls.data && usuls.failureReason !== null
  const changeVolume = (next: number) => {
    setVolume(next)
    player.setVolume(next)
  }
  const languages = (
    <div className={styles.languages} role="group" aria-label={t.language}>
      {(Object.keys(LANGUAGES) as Language[]).map((each) => (
        <button
          key={each}
          type="button"
          lang={each}
          aria-pressed={each === language}
          onClick={() => setLanguage(each)}
        >
          {LANGUAGES[each]}
        </button>
      ))}
    </div>
  )

  const beatUsul = usuls.data?.find((each) => each.id === job.data?.usulId)
  if (editing && job.data?.state === 'COMPLETED' && beatUsul) {
    return (
      <div className={styles.editing}>
        {languages}
        <Editor
          key={job.data.id}
          job={job.data}
          usul={beatUsul}
          kits={kits}
          player={player}
          volume={volume}
          onVolume={changeVolume}
        />
      </div>
    )
  }

  return (
    <div className={styles.studio}>
      {languages}

      <main className={styles.main}>
        {beatId && usuls.data ? (
          <OpenBeat
            key={beatId}
            id={beatId}
            job={job}
            usuls={usuls.data}
            kits={kits}
            player={player}
            volume={volume}
            onVolume={changeVolume}
            notice={notice}
            busy={create.isPending}
            onMake={make}
            lockedSeed={settings?.seedLocked ? settings.seed : null}
            onLockSeed={(seed) => settings && change(withLockedSeed(settings, seed))}
          />
        ) : (
          <>
            <Stage
              usul={usul}
              drum={
                <DrumHead
                  timeline={timeline}
                  label={usul ? t.drum(usul.meter, usul.grouping.join('+')) : t.loading}
                  clock={SILENT}
                />
              }
            >
              {isAway ? (
                <Notice message={messageOf(usuls.failureReason, t)}>
                  <button type="button" className="button" onClick={() => retry(['usuls'])}>
                    {t.tryAgain}
                  </button>
                </Notice>
              ) : (
                notice || (usuls.data ? <StrokeKey /> : <p role="status">{t.loading}</p>)
              )}
            </Stage>
            <div className={styles.emptyGrid}>
              <Grid timeline={timeline} notes={[]} clock={SILENT} startBar={0} />
            </div>
          </>
        )}
      </main>

      <aside className={styles.side} aria-label={t.settings}>
        {introduction}
        {usuls.data && settings && (
          <>
            <SettingsPanel
              usuls={usuls.data}
              settings={settings}
              kits={kits}
              onChange={change}
              refused={refusedFields(create.error)}
              busy={create.isPending}
              openUsul={beatUsul}
              onSubmit={() => make(toRequest(settings, usul!))}
            />
            <RecentBeats
              usuls={usuls.data}
              openId={beatId}
              onOpen={(id) => {
                openBeat(id)
                showStage()
              }}
              onReuse={(job) => change(withJob(settings, job, kits))}
            />
          </>
        )}
      </aside>
    </div>
  )
}
