import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Length, Style } from '../api/beatApi.ts'
import { KEYS, LIMITS } from '../api/limits.ts'
import { useTexts } from '../i18n/language.ts'
import {
  AUTO,
  chosenWith,
  FINISH,
  invalidFields,
  NOT_LAYERS,
  OFF,
  offered,
  POLISHED,
  RHYTHM,
  type Form,
  type InvalidField,
} from '../song/form.ts'
import { Options, type Option } from './Options.tsx'
import styles from './SongForm.module.css'

type Props = {
  catalog: readonly Style[]
  lengths: readonly Length[]
  form: Form
  /** Fields that the server did not accept. */
  refused: readonly InvalidField[]
  busy: boolean
  onChange: (form: Form) => void
  onSubmit: () => void
  /** Stands under the short list. */
  children?: ReactNode
}

/** One setting: a row that shows its value, and what there is to choose when it is opened. */
type Row = {
  id: string
  label: string
  value: string
  /** What the seed does not decide any more. Missing for what always has a value. */
  isMine?: boolean
  problem?: string
  hint?: string
  isNarrow?: boolean
  field?: { text: string; onText: (text: string) => void }
  options?: readonly Option[]
  onChoose: (id: string) => void
}

/** Every setting is seen with its value. Only one is open at a time. */
export function SongForm({ catalog, lengths, form, refused, busy, onChange, onSubmit, children }: Props) {
  const t = useTexts()
  const rowId = useId()
  const [openId, setOpenId] = useState<string | null>(null)
  /** Sounds that the chosen style does not have. */
  const [lost, setLost] = useState<readonly string[]>([])
  const style = catalog.find((each) => each.id === form.styleId) ?? catalog[0]
  const invalid = new Set([...invalidFields(form, style), ...refused])
  const auto = { id: AUTO, text: t.auto, detail: t.seedDecides }
  const choices = { rhythm: t.rhythmNames, sound: t.soundNames }

  function change(next: Form) {
    setLost([])
    onChange(next)
  }

  function chooseStyle(id: string) {
    const next = catalog.find((each) => each.id === id) ?? style
    const layers = offered(form.layers, next)
    onChange({ ...form, styleId: next.id, layers })
    setLost(
      Object.entries(form.layers)
        .filter(([layer]) => !(layer in layers))
        .map(([layer, sound]) => `${t.layerNames[layer] ?? layer}: ${nameOf(layer, sound)}`),
    )
  }

  const nameOf = (layer: string, sound: string) =>
    sound === OFF ? t.off : ((layer === RHYTHM ? choices.rhythm : choices.sound)[sound] ?? sound)

  /** The rhythm is sent as a layer too, but it is never off. */
  function layerRow(id: string, sounds: readonly string[], hint: string): Row {
    const chosen = form.layers[id]
    const names = sounds.map((sound) => ({ id: sound, text: nameOf(id, sound) }))
    return {
      id,
      label: t.layerNames[id] ?? id,
      value: chosen ? nameOf(id, chosen) : t.auto,
      isMine: chosen !== undefined,
      hint,
      options: [auto, ...(NOT_LAYERS.includes(id) ? [] : [{ id: OFF, text: t.off }]), ...names],
      onChoose: (sound) => change({ ...form, layers: chosenWith(form.layers, id, sound) }),
    }
  }

  const song: Row[] = [
    {
      id: 'style',
      label: t.style,
      value: style.name,
      hint: t.scale(t.modes[style.mode] ?? style.mode),
      isNarrow: true,
      options: catalog.map(({ id, name, tempo }) => ({ id, text: name, detail: `${t.range(tempo.min, tempo.max)} BPM` })),
      onChoose: chooseStyle,
    },
    {
      id: 'length',
      label: t.length,
      value: t.lengths[form.length],
      options: lengths.map((length) => ({ id: length, text: t.lengths[length] })),
      onChoose: (length) => change({ ...form, length: length as Length }),
    },
    layerRow(RHYTHM, style.layers.find(({ id }) => id === RHYTHM)?.sounds ?? [], t.rhythmHint),
    {
      id: 'bpm',
      label: t.tempo,
      value: form.bpm.trim() || t.auto,
      isMine: form.bpm.trim() !== '',
      problem: invalid.has('bpm') ? t.tempoInvalid(style.tempo.min, style.tempo.max) : undefined,
      hint: t.tempoHint(style.tempo.min, style.tempo.max),
      field: { text: form.bpm, onText: (bpm) => change({ ...form, bpm }) },
      onChoose: () => change({ ...form, bpm: '' }),
    },
    {
      id: 'key',
      label: t.key,
      value: form.key || t.auto,
      isMine: form.key !== '',
      options: [auto, ...KEYS.map((key) => ({ id: key, text: key }))],
      onChoose: (key) => change({ ...form, key: key === AUTO ? '' : key }),
    },
    {
      id: 'seed',
      label: t.seed,
      value: form.seed.trim() || t.auto,
      isMine: form.seed.trim() !== '',
      problem: invalid.has('seed') ? t.seedInvalid(LIMITS.seed.max) : undefined,
      hint: t.seedHint,
      field: { text: form.seed, onText: (seed) => change({ ...form, seed }) },
      onChoose: () => change({ ...form, seed: '' }),
    },
    {
      id: FINISH,
      label: t.layerNames[FINISH],
      value: form.layers[FINISH] === POLISHED ? t.soundNames[POLISHED] : t.plain,
      isNarrow: true,
      options: [
        { id: POLISHED, text: t.soundNames[POLISHED], detail: t.polishedHint },
        { id: AUTO, text: t.plain, detail: t.plainHint },
      ],
      onChoose: (finish) => change({ ...form, layers: chosenWith(form.layers, FINISH, finish) }),
    },
  ]
  const layers = style.layers.filter(({ id }) => !NOT_LAYERS.includes(id)).map(({ id, sounds }) => layerRow(id, sounds, t.layersHint))
  const open = [...song, ...layers].find(({ id }) => id === openId)
  const problems = song.flatMap(({ id, label, problem }) => (problem && id !== openId ? [`${label}: ${problem}`] : []))

  function close() {
    setOpenId(null)
    if (openId !== null) document.getElementById(rowId + openId)?.focus()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (invalid.size > 0) return
    setOpenId(null)
    onSubmit()
  }

  const list = (title: string, rows: readonly Row[], reset: Form) => (
    <div className={styles.list} role="group" aria-label={title}>
      <h2>
        {title}
        {rows.some(({ isMine }) => isMine) && (
          <button type="button" className="link" aria-label={`${title}: ${t.allAuto}`} onClick={() => change(reset)}>
            {t.allAuto}
          </button>
        )}
      </h2>
      {rows.map(({ id, label, value, isMine, problem, onChoose }) => (
        <div key={id} className={styles.row} data-mine={isMine} data-wrong={problem !== undefined}>
          <button
            type="button"
            id={rowId + id}
            className={styles.open}
            aria-expanded={id === openId}
            aria-label={`${label}: ${value}`}
            data-name={id === 'style' || undefined}
            onClick={() => (id === openId ? close() : setOpenId(id))}
          >
            {/* The space is not seen. Without it the two are one word for a screen reader. */}
            <span>{label}</span> <b>{value}</b>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3.5 1.5 8.5 6l-5 4.5" />
            </svg>
          </button>
          {isMine && (
            <button
              type="button"
              className={styles.back}
              title={t.toAuto}
              aria-label={`${label}: ${t.toAuto}`}
              onClick={() => {
                onChoose(AUTO)
                // The button goes, and the row stays.
                document.getElementById(rowId + id)?.focus()
              }}
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  )

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.rows}>
        <div className={styles.lists}>
          <div className={styles.column}>
            {list(t.theSong, song, {
              ...form,
              bpm: '',
              key: '',
              seed: '',
              layers: chosenWith(form.layers, RHYTHM, AUTO),
            })}
            <p role="status" className={styles.note}>
              {lost.length > 0 && t.notInStyle(lost.join(', '))}
            </p>
            {children}
          </div>
          {list(t.layers, layers, {
            ...form,
            layers: Object.fromEntries(Object.entries(form.layers).filter(([id]) => NOT_LAYERS.includes(id))),
          })}
        </div>
        <div className={styles.foot}>
          {problems.map((problem) => (
            <p key={problem} className={styles.error}>
              {problem}
            </p>
          ))}
          <button type="submit" className="button button-strong" disabled={busy || invalid.size > 0}>
            {busy ? t.making : t.make}
          </button>
        </div>
      </div>

      {open && (
        <Panel key={open.id} title={open.label} onClose={close}>
          {open.hint && <p className={styles.hint}>{open.hint}</p>}
          {open.field && (
            <Field
              label={open.label}
              {...open.field}
              placeholder={t.auto}
              problem={open.problem}
              done={t.done}
              onDone={close}
            />
          )}
          {open.options && (
            <Options
              label={open.label}
              isNarrow={open.isNarrow}
              value={open.id === 'style' ? style.id : valueOf(form, open.id)}
              options={open.options}
              onChoose={(id) => {
                open.onChoose(id)
                close()
              }}
            />
          )}
        </Panel>
      )}
    </form>
  )
}

function valueOf(form: Form, id: string): string {
  if (id === 'length') return form.length
  if (id === 'key') return form.key || AUTO
  return form.layers[id] ?? AUTO
}

/** Beside the rows, or from below on a narrow screen. The rows can still be used. */
function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTexts()
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input, [aria-pressed=true]')?.focus()
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className={styles.place}>
      <div className={styles.shade} onClick={onClose} />
      <div ref={panel} className={styles.panel} role="dialog" aria-labelledby={id}>
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" aria-label={t.close} onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

type FieldProps = {
  label: string
  text: string
  placeholder: string
  problem: string | undefined
  done: string
  onText: (text: string) => void
  onDone: () => void
}

function Field({ label, text, placeholder, problem, done, onText, onDone }: FieldProps) {
  const id = useId()
  return (
    <div className={styles.field}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        aria-invalid={problem !== undefined}
        aria-describedby={problem && id}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          // It ends the typing, and does not make a song.
          event.preventDefault()
          if (!problem) onDone()
        }}
      />
      {problem && (
        <p id={id} className={styles.error}>
          {problem}
        </p>
      )}
      <button type="button" className="button" disabled={problem !== undefined} onClick={onDone}>
        {done}
      </button>
    </div>
  )
}
