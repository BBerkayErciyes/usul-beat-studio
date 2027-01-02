import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { fileName, type Job, type Lyrics as Words } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useRetry, useSavedSongs, useSaveSong } from '../api/queries.ts'
import { useLanguage, useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { partNames, WITHOUT_WORDS } from '../song/parts.ts'
import { clockTime, sectionKind, type Section, type SongInfo } from '../song/songFile.ts'
import { Notice } from '../studio/Notice.tsx'
import { FLOWS, measure, rangeOf, SCHEMES, type Bar, type Flow, type Range, type Scheme } from './bars.ts'
import styles from './Lyrics.module.css'
import { earlierWords, hasWords, NO_WORDS, textOf, typedWords } from './words.ts'

const EMPTY = { text: '', scheme: 'AABB' } as const

type Props = {
  job: Job
  info: SongInfo
  /** The part that is written, by its number in the song. */
  chosen: number
  /** The part that is chosen or heard instead, when nobody raps there. */
  silent: string | null
}

/** Words for the beat, one line for each bar, with their syllables and rhymes. They are kept with the saved song. */
export function Lyrics({ job, info, chosen, silent }: Props) {
  const t = useTexts()
  const retry = useRetry()
  const { library } = useApi()
  const songs = useSavedSongs(library)
  const save = useSaveSong(library)
  const typed = useSyncExternalStore(typedWords.subscribe, () => typedWords.get(job.id))
  const [asking, setAsking] = useState(false)
  const isUnsaved = typed?.isUnsaved ?? false
  useEffect(() => {
    if (!isUnsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isUnsaved])

  // Somebody who types before it is known would write over what is saved.
  if (library && !songs.data) {
    return songs.failureReason === null ? (
      <p role="status">{t.loading}</p>
    ) : (
      <Notice message={messageOf(songs.failureReason, t)}>
        <button type="button" className="button" onClick={() => retry(['saved'])}>
          {t.tryAgain}
        </button>
      </Notice>
    )
  }

  const saved = songs.data?.find(({ jobId }) => jobId === job.id)
  const words = typed?.words ?? saved?.lyrics ?? NO_WORDS
  const isEmpty = !hasWords(words)
  const earlier = isEmpty ? earlierWords(job, songs.data ?? []) : null
  const canSave = saved !== undefined || job.state === 'COMPLETED'

  // As in the bar, or all hooks look the same.
  const names = partNames(info.sections, t)
  const parts = info.sections
    .map((section, index) => ({ section, id: String(index), kind: sectionKind(section.name), name: names[index] }))
    .filter(({ kind }) => !WITHOUT_WORDS.includes(kind))
  const part = parts.find(({ id }) => id === String(chosen))
  const firstHook = parts.find(({ kind }) => kind === 'hook')
  const hookText = firstHook && words.parts[firstHook.id]?.text
  const nameOf = ({ section, name }: { section: Section; name: string }) => t.lyrics.part(name, clockTime(section.start))

  const type = (next: Words) => typedWords.set(job.id, next, saved?.lyrics)

  function change(each: (typeof parts)[number], changes: Partial<{ text: string; scheme: Scheme }>) {
    const part = { ...EMPTY, ...words.parts[each.id], ...changes, title: nameOf(each) }
    type({ ...words, parts: { ...words.parts, [each.id]: part } })
  }

  /** The words of a song with the same parts, under the names that the parts have here. */
  function take({ flow, parts: old }: Words) {
    const fitting = parts.filter(({ id }) => id in old).map((each) => [each.id, { ...old[each.id], title: nameOf(each) }])
    type({ flow, parts: Object.fromEntries(fitting) })
  }

  function remove() {
    setAsking(false)
    type({ ...NO_WORDS, flow: words.flow })
    if (saved?.lyrics) save.mutate(job)
  }

  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([textOf(words)], { type: 'text/plain;charset=utf-8' }))
    link.download = fileName(job, 'metadata').replace(/\.json$/, '-lyrics.txt')
    link.click()
    // The browser has to have read it before.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }

  return (
    <section className={styles.lyrics} aria-labelledby="lyrics">
      <div className={styles.head}>
        <h1 id="lyrics">{t.lyrics.title}</h1>
        {/* Beside the title, so that the lines stay where they are when it comes and goes. */}
        <p aria-live="polite">{silent !== null && part && t.lyrics.held(silent, part.name)}</p>
      </div>
      {part ? (
        <Part
          key={part.id}
          name={nameOf(part)}
          section={part.section}
          bpm={info.bpm}
          range={rangeOf(words.flow, info.bpm, part.kind === 'hook')}
          {...(words.parts[part.id] ?? EMPTY)}
          onChange={(changes) => change(part, changes)}
          hook={part.kind === 'hook' && part.id !== firstHook?.id ? hookText : undefined}
        />
      ) : (
        <p>{t.lyrics.noWords}</p>
      )}
      {earlier && (
        <p>
          <button type="button" className="link" onClick={() => take(earlier)}>
            {t.lyrics.earlier}
          </button>
        </p>
      )}
      <div className={styles.row}>
        {library && (
          <>
            <button
              type="button"
              className="button button-strong"
              disabled={!isUnsaved || !canSave || save.isPending}
              onClick={() => save.mutate(job)}
            >
              {save.isPending ? t.saving : saved ? t.lyrics.save : t.lyrics.saveBoth}
            </button>
            <span role="status" className={styles.state} data-unsaved={isUnsaved}>
              {isUnsaved ? t.lyrics.unsaved : saved?.lyrics && t.lyrics.isSaved}
            </span>
          </>
        )}
        <label className={styles.choice}>
          {t.lyrics.flow}
          <select value={words.flow} onChange={(event) => type({ ...words, flow: event.target.value as Flow })}>
            {FLOWS.map((flow) => (
              <option key={flow} value={flow}>
                {t.lyrics.flows[flow]}
              </option>
            ))}
          </select>
        </label>

        {!isEmpty && (
          <>
            <button type="button" className="link" onClick={download}>
              {t.lyrics.download}
            </button>
            {asking ? (
              <div className={styles.row} role="group" aria-label={t.lyrics.removeQuestion}>
                <span>{t.lyrics.removeQuestion}</span>
                <button type="button" className="link" onClick={remove}>
                  {t.removeYes}
                </button>
                <button type="button" className="link" onClick={() => setAsking(false)}>
                  {t.removeNo}
                </button>
              </div>
            ) : (
              <button type="button" className="link" onClick={() => setAsking(true)}>
                {t.lyrics.remove}
              </button>
            )}
          </>
        )}
      </div>
      {isUnsaved && !canSave && <p className={styles.hint}>{t.lyrics.saveLater}</p>}
      {save.error && <Notice message={messageOf(save.error, t)} />}
      <p className={styles.hint}>{t.lyrics.hint}</p>
      <p className={styles.hint}>{t.lyrics.legend}</p>
    </section>
  )
}

type PartProps = {
  name: string
  section: Section
  bpm: number
  range: Range
  text: string
  scheme: Scheme
  onChange: (part: Partial<{ text: string; scheme: Scheme }>) => void
  /** The text of the first hook, for a later one. */
  hook: string | undefined
}

function Part({ name, section, bpm, range, text, scheme, onChange, hook }: PartProps) {
  const { language, t } = useLanguage()
  const id = useId()
  const bars = measure(text, section.bars, scheme, range)
  const seconds = (240 / bpm).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (
    <section className={styles.part} aria-labelledby={id}>
      <div className={styles.head}>
        <h2 id={id}>{name}</h2>
        <p>{t.lyrics.size(section.bars, seconds, ...range)}</p>
        <label>
          <span className="visually-hidden">{t.lyrics.schemeOf(name)}</span>
          <select value={scheme} onChange={(event) => onChange({ scheme: event.target.value as Scheme })}>
            {SCHEMES.map((each) => (
              <option key={each}>{each}</option>
            ))}
          </select>
        </label>
      </div>
      {hook?.trim() && !text.trim() && (
        <button type="button" className="link" onClick={() => onChange({ text: hook })}>
          {t.lyrics.copyHook}
        </button>
      )}
      <div className={styles.lines}>
        <textarea
          lang="tr"
          wrap="off"
          spellCheck={false}
          aria-labelledby={id}
          // An empty line that was just begun needs its place too.
          rows={Math.max(section.bars, text.split('\n').length)}
          value={text}
          onChange={(event) => onChange({ text: event.target.value })}
        />
        <ol aria-label={t.lyrics.barsOf(name)}>
          {bars.map((bar, index) => (
            <BarNotes key={index} bar={bar} index={index} hasPlace={index < section.bars} />
          ))}
        </ol>
      </div>
    </section>
  )
}

/** What the page has to say about one bar, in one line. */
function BarNotes({ bar, index, hasPlace }: { bar: Bar; index: number; hasPlace: boolean }) {
  const t = useTexts().lyrics
  const notes: { text: string; isWarning?: boolean }[] = []
  if (!hasPlace) notes.push({ text: t.noPlace, isWarning: true })
  if (bar.unclear.length > 0) notes.push({ text: t.unclear(bar.unclear.join(', ')), isWarning: true })
  else if (bar.syllables !== null) notes.push({ text: t.syllables(bar.syllables) })
  if (bar.off > 0) notes.push({ text: t.many(bar.off), isWarning: true })
  if (bar.off < 0) notes.push({ text: t.few(-bar.off), isWarning: true })
  if (bar.rhyme && bar.partner !== null) {
    const { level, syllables, ending, repeat } = bar.rhyme
    notes.push({ text: t.withBar(repeat ? t.repeat : t.levels(syllables)[level], bar.partner + 1) })
    if (ending) notes.push({ text: t.ending(ending) })
  }
  if (bar.uneven) notes.push({ text: t.uneven, isWarning: true })
  if (bar.inner.length > 0) notes.push({ text: t.inner(bar.inner.join(', ')) })

  return (
    <li data-level={bar.rhyme?.level} title={notes.map(({ text }) => text).join(', ')}>
      <span className="visually-hidden">{t.bar(index + 1)}</span>
      <span aria-hidden="true">{index + 1}</span>
      <span className={styles.letter}>{bar.letter}</span>
      <span className={styles.notes}>
        {notes.map(({ text, isWarning }, place) => (
          <span key={text} data-warning={isWarning}>
            {place > 0 && ', '}
            {text}
          </span>
        ))}
      </span>
    </li>
  )
}
