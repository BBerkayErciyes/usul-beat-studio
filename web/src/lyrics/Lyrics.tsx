import { useId, useState } from 'react'
import { fileName, type Job } from '../api/beatApi.ts'
import { useLanguage, useTexts } from '../i18n/language.ts'
import { partNames } from '../song/parts.ts'
import { clockTime, sectionKind, type Section, type SongInfo } from '../song/songFile.ts'
import { Notice } from '../studio/Notice.tsx'
import { FLOWS, measure, rangeOf, SCHEMES, type Bar, type Flow, type Range, type Scheme } from './bars.ts'
import styles from './Lyrics.module.css'
import { lyricsStore, NO_TEXT, type SongText } from './lyricsStore.ts'

/** Nobody raps there. */
const WITHOUT_WORDS = ['intro', 'outro']
const EMPTY = { text: '', scheme: 'AABB' } as const

type Props = {
  job: Job
  info: SongInfo
  /** The part that is written, by its number in the song. */
  chosen: number
}

/** Words for the beat, one line for each bar, with their syllables and rhymes. They stay in this browser. */
export function Lyrics({ job, info, chosen }: Props) {
  const t = useTexts()
  const [song, setSong] = useState(() => lyricsStore.load(job))
  const [isKept, setKept] = useState(true)
  const [asking, setAsking] = useState(false)

  // As in the bar, or all hooks look the same.
  const names = partNames(info.sections, t)
  const parts = info.sections
    .map((section, index) => ({ section, id: String(index), kind: sectionKind(section.name), name: names[index] }))
    .filter(({ kind }) => !WITHOUT_WORDS.includes(kind))
  const part = parts.find(({ id }) => id === String(chosen))
  const firstHook = parts.find(({ kind }) => kind === 'hook')
  const hookText = firstHook && song.parts[firstHook.id]?.text
  const isEmpty = !Object.values(song.parts).some((part) => part.text.trim())
  const nameOf = ({ section, name }: { section: Section; name: string }) => t.lyrics.part(name, clockTime(section.start))

  function keep(next: SongText) {
    setSong(next)
    try {
      lyricsStore.save(job, next)
      setKept(true)
    } catch {
      setKept(false)
    }
  }

  function change(id: string, part: Partial<{ text: string; scheme: Scheme }>) {
    keep({ ...song, parts: { ...song.parts, [id]: { ...EMPTY, ...song.parts[id], ...part } } })
  }

  function download() {
    const text = parts
      .filter(({ id }) => song.parts[id]?.text.trim())
      .map((each) => `[${nameOf(each)}]\n${song.parts[each.id].text.trimEnd()}\n`)
      .join('\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    link.download = fileName(job, 'metadata').replace(/\.json$/, '-lyrics.txt')
    link.click()
    // The browser has to have read it before.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }

  return (
    <section className={styles.lyrics} aria-labelledby="lyrics">
      <h1 id="lyrics">{t.lyrics.title}</h1>
      {!isKept && <Notice message={t.lyrics.notKept} />}
      {part ? (
        <Part
          key={part.id}
          name={nameOf(part)}
          section={part.section}
          bpm={info.bpm}
          range={rangeOf(song.flow, info.bpm, part.kind === 'hook')}
          {...(song.parts[part.id] ?? EMPTY)}
          onChange={(changes) => change(part.id, changes)}
          hook={part.kind === 'hook' && part.id !== firstHook?.id ? hookText : undefined}
        />
      ) : (
        <p>{t.lyrics.noWords}</p>
      )}
      <div className={styles.row}>
        <label className={styles.choice}>
          {t.lyrics.flow}
          <select value={song.flow} onChange={(event) => keep({ ...song, flow: event.target.value as Flow })}>
            {FLOWS.map((flow) => (
              <option key={flow} value={flow}>
                {t.lyrics.flows[flow]}
              </option>
            ))}
          </select>
        </label>

        {!isEmpty && (
          <>
            <button type="button" className="button" onClick={download}>
              {t.lyrics.download}
            </button>
            {asking ? (
              <div className={styles.row} role="group" aria-label={t.lyrics.removeQuestion}>
                <span>{t.lyrics.removeQuestion}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setAsking(false)
                    keep({ ...NO_TEXT, flow: song.flow })
                  }}
                >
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
