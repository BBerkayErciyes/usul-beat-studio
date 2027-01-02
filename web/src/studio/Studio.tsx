import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Job, Length, SongRequest } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { ApiError } from '../api/errors.ts'
import { LENGTHS } from '../api/limits.ts'
import { useCreateSong, useJob, useRetry, useStyles } from '../api/queries.ts'
import { Player } from '../audio/player.ts'
import { drafts, forget, unsaved } from '../editor/draft.ts'
import { LANGUAGES, useLanguage, type Language } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { typedWords } from '../lyrics/words.ts'
import { formOf, initialForm, toRequest, wasSilenced, withoutLayers, type Form, type InvalidField } from '../song/form.ts'
import { Notice } from './Notice.tsx'
import { guardSong, leaveSong, openBeat, openTab, usePlace } from './place.ts'
import { SavedSongs } from './SavedSongs.tsx'
import { SongForm } from './SongForm.tsx'
import { CurrentSong, History } from './SongList.tsx'
import { SongPages } from './SongPages.tsx'
import { SongStatus } from './SongStatus.tsx'
import { SongSummary } from './SongSummary.tsx'
import styles from './Studio.module.css'
import { Page, Tabs } from './Tabs.tsx'
import { Unsaved, type Loss } from './Unsaved.tsx'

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
  const { beatId, tab } = usePlace()
  const job = useJob(beatId)
  const [edited, setForm] = useState<Form | null>(null)
  const settings = useRef<HTMLElement>(null)
  const create = useCreateSong(openBeat)
  const [volume, setVolume] = useState(VOLUME)
  const [player] = useState(() => {
    const created = new Player()
    created.setVolume(VOLUME)
    return created
  })
  useEffect(() => () => player.dispose(), [player])
  /** What was wanted when the open song had something to lose. */
  const [leaving, setLeaving] = useState<{ go: () => void; loss: Loss } | null>(null)
  /** The changes that somebody has agreed to lose. They are deleted only when another song is there: making it can fail. */
  const agreed = useRef(new Set<unknown>())
  useEffect(() => {
    if (beatId === null) return
    const given = agreed.current
    const notes = () => unsaved.has(beatId) && (drafts.get(beatId) ?? beatId)
    const words = () => typedWords.unsaved(beatId)
    const stop = guardSong((go, keepsNotes) => {
      const loss = {
        notes: !keepsNotes && unsaved.has(beatId) && !given.has(notes()),
        words: words() !== undefined && !given.has(words()),
      }
      if (!loss.notes && !loss.words) return false
      setLeaving({
        loss,
        go: () => {
          if (!keepsNotes) given.add(notes())
          given.add(words())
          go()
        },
      })
      return true
    })
    return () => {
      stop()
      if (given.has(notes())) forget(beatId)
      if (words() && given.has(words())) typedWords.forget(beatId)
      given.clear()
    }
  }, [beatId])

  const styleList = catalog.data
  const form = edited ?? (styleList ? initialForm(styleList) : null)
  const song = beatId && styleList ? job.data : undefined

  function change(next: Form) {
    setForm(next)
    if (create.isError) create.reset()
  }

  function reuse(next: Form) {
    change(next)
    if (tab !== 'make') openTab('make')
    requestAnimationFrame(() => {
      const place = settings.current?.getBoundingClientRect()
      if (place && place.top > window.innerHeight / 2) settings.current?.scrollIntoView()
    })
  }

  /** The new song takes the place of the open one. */
  const make = (request: SongRequest) => leaveSong(() => send(request))

  function send(request: SongRequest) {
    create.mutate(
      { request, key: crypto.randomUUID() },
      {
        // The message says that the layers are back on auto. It stays, so this is not a change by the user.
        onError: (error) => {
          if (isSilent(error)) setForm((now) => now && { ...now, layers: withoutLayers(now.layers) })
        },
      },
    )
    // Also from another page: the answer appears with the song.
    openTab('make')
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
  // The styles and the song have to arrive first. Null when nothing is missing.
  const missing = !styleList ? catalog.failureReason : beatId && !song ? job.failureReason : null
  const isWaiting = !styleList || (beatId !== null && !song)
  const waiting = missing ? (
    <Notice message={messageOf(missing, t)}>
      <button type="button" className="button" onClick={() => retry(styleList ? ['job', beatId] : ['styles'])}>
        {t.tryAgain}
      </button>
    </Notice>
  ) : (
    isWaiting && <p role="status">{t.loading}</p>
  )
  const status = song && <SongStatus job={song} connected={job.connected} busy={create.isPending} onAgain={again} />
  const name = song && (styleList?.find((each) => each.id === song.styleId)?.name ?? song.styleId ?? song.usulId ?? '')
  const songForm = song && formOf(song, styleList ?? [])
  const lists = styleList && { catalog: styleList, openId: beatId, onOpen: openBeat }

  return (
    <div className={styles.studio} data-player={Boolean(song && song.artifacts.length > 0)}>
      <header className={styles.top}>
        <p className={styles.name}>{t.title}</p>
        <Tabs current={tab} library={library} />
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

      {leaving && beatId && (
        <Unsaved
          loss={leaving.loss}
          onBack={(page) => {
            setLeaving(null)
            openTab(page)
          }}
          onDiscard={() => {
            setLeaving(null)
            leaving.go()
          }}
          onClose={() => setLeaving(null)}
        />
      )}
      <main className={styles.main}>
        <Page tab="make" current={tab} className={styles.make}>
          <section className={styles.settings} aria-label={t.settings} ref={settings}>
            {styleList && form && (
              <SongForm
                catalog={styleList}
                lengths={lengths}
                form={form}
                refused={refusedFields(create.error)}
                busy={create.isPending}
                onChange={change}
                onSubmit={() => make(toRequest(form))}
              >
                {introduction}
              </SongForm>
            )}
            {!form && introduction}
          </section>
          <section className={styles.song} aria-label={t.openSong}>
            <div>
              {song && name !== undefined ? (
                <SongSummary key={song.id} job={song} name={name} onReuse={songForm ? () => reuse(songForm) : undefined}>
                  {notice}
                  {tab === 'make' && status}
                </SongSummary>
              ) : (
                <>
                  <h1>{t.title}</h1>
                  {notice || waiting || <p className={styles.empty}>{t.empty}</p>}
                  {!beatId && <p className="small-print">{t.unheard}</p>}
                  {!beatId && lists && tab === 'make' && <CurrentSong {...lists} />}
                </>
              )}
            </div>
          </section>
        </Page>

        <Page tab="saved" current={tab} className={styles.saved}>
          {tab === 'saved' && lists && (
            <>
              {library && <SavedSongs library={library} catalog={lists.catalog} player={player} onReuse={reuse} />}
              <div>
                <CurrentSong {...lists} />
                <History {...lists} />
              </div>
            </>
          )}
          {tab === 'saved' && !lists && waiting}
        </Page>

        {song && name !== undefined ? (
          <SongPages
            key={song.id}
            job={song}
            name={name}
            tab={tab}
            player={player}
            volume={volume}
            onVolume={(next) => {
              setVolume(next)
              player.setVolume(next)
            }}
            status={status}
          />
        ) : (
          (['edit', 'words'] as const).map((each) => (
            <Page key={each} tab={each} current={tab} className={styles.nothing}>
              {tab === each &&
                (waiting || (
                  <>
                    <h1>{t.noSong}</h1>
                    <p>{t.noSongHint}</p>
                    <button type="button" className="button button-strong" onClick={() => openTab('make')}>
                      {t.toMake}
                    </button>
                  </>
                ))}
            </Page>
          ))
        )}
      </main>
    </div>
  )
}
