import { useEffect, useState, type ReactNode } from 'react'
import type { Job, Length, SongRequest } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { ApiError } from '../api/errors.ts'
import { LENGTHS } from '../api/limits.ts'
import { useCreateSong, useRetry, useStyles } from '../api/queries.ts'
import { Player } from '../audio/player.ts'
import { LANGUAGES, useLanguage, type Language } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { formOf, initialForm, toRequest, wasSilenced, withoutLayers, type Form, type InvalidField } from '../song/form.ts'
import { Notice } from './Notice.tsx'
import { openBeat, usePlace } from './place.ts'
import { SavedSongs } from './SavedSongs.tsx'
import { SongForm } from './SongForm.tsx'
import { CurrentSong, History } from './SongList.tsx'
import { SongView } from './SongView.tsx'
import styles from './Studio.module.css'

const VOLUME = 0.8

function refusedFields(error: unknown): InvalidField[] {
  if (!(error instanceof ApiError)) return []
  if (error.code === 'TEMPO_OUT_OF_RANGE') return ['bpm']
  return error.fields.filter((field) => field === 'bpm' || field === 'seed')
}

const isSilent = (error: unknown) => error instanceof ApiError && error.code === 'NOTHING_TO_PLAY'

/** On a narrow screen the settings are far below the song, where the answer appears. */
function showSong() {
  window.scrollTo({ top: 0 })
}

type Props = { introduction?: ReactNode; lengths?: readonly Length[] }

export function Studio({ introduction, lengths = LENGTHS }: Props) {
  const { t, language, setLanguage } = useLanguage()
  const { library } = useApi()
  const retry = useRetry()
  const catalog = useStyles()
  const { beatId } = usePlace()
  const [edited, setForm] = useState<Form | null>(null)
  const create = useCreateSong(openBeat)
  const [volume, setVolume] = useState(VOLUME)
  const [player] = useState(() => {
    const created = new Player()
    created.setVolume(VOLUME)
    return created
  })
  useEffect(() => () => player.dispose(), [player])

  const styleList = catalog.data
  const form = edited ?? (styleList ? initialForm(styleList) : null)

  function change(next: Form) {
    setForm(next)
    if (create.isError) create.reset()
  }

  function make(request: SongRequest) {
    create.mutate(
      { request, key: crypto.randomUUID() },
      {
        // The message says that the layers are back on auto. It stays, so this is not a change by the user.
        onError: (error) => {
          if (isSilent(error)) setForm((now) => now && { ...now, layers: withoutLayers(now.layers) })
        },
      },
    )
    showSong()
  }

  function open(id: string) {
    openBeat(id)
    showSong()
  }

  function again(job: Job, sameSeed: boolean) {
    const old = formOf(job, styleList ?? [])
    if (!old) return
    if (wasSilenced(job)) {
      const heard = { ...old, layers: withoutLayers(old.layers) }
      setForm(heard)
      return make(toRequest(heard))
    }
    make(toRequest(sameSeed ? old : { ...old, seed: '' }))
  }

  const notice = create.isError && (
    <Notice message={messageOf(create.error, t)}>
      {/* The same key again, so a song whose answer was lost is not made twice. */}
      {!isSilent(create.error) && (
        <button type="button" className="button" onClick={() => create.mutate(create.variables)}>
          {t.tryAgain}
        </button>
      )}
    </Notice>
  )

  return (
    <div className={styles.studio}>
      {/* Out of the flow, so it takes no cell of the grid. */}
      <header className={styles.top}>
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
      </header>

      <main className={styles.main}>
        {beatId && styleList ? (
          <SongView
            key={beatId}
            id={beatId}
            catalog={styleList}
            player={player}
            volume={volume}
            onVolume={(next) => {
              setVolume(next)
              player.setVolume(next)
            }}
            notice={notice}
            busy={create.isPending}
            onAgain={again}
            onReuse={change}
            formOf={(job) => formOf(job, styleList)}
          />
        ) : (
          <section className={styles.start}>
            <h1>{t.title}</h1>
            {!styleList && catalog.failureReason ? (
              <Notice message={messageOf(catalog.failureReason, t)}>
                <button type="button" className="button" onClick={() => retry(['styles'])}>
                  {t.tryAgain}
                </button>
              </Notice>
            ) : (
              notice || <p role={styleList ? undefined : 'status'}>{styleList ? t.empty : t.loading}</p>
            )}
            <p className="small-print">{t.unheard}</p>
          </section>
        )}
      </main>

      <aside className={styles.side} aria-label={t.settings}>
        {introduction}
        {styleList && form && (
          <>
            <SongForm
              catalog={styleList}
              lengths={lengths}
              form={form}
              refused={refusedFields(create.error)}
              busy={create.isPending}
              onChange={change}
              onSubmit={() => make(toRequest(form))}
            />
            <CurrentSong catalog={styleList} openId={beatId} onOpen={open} />
            {library && <SavedSongs library={library} catalog={styleList} player={player} onReuse={change} />}
            <History catalog={styleList} openId={beatId} onOpen={open} />
          </>
        )}
      </aside>
    </div>
  )
}
