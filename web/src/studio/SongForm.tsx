import type { FormEvent } from 'react'
import type { Length, Style } from '../api/beatApi.ts'
import { KEYS, LIMITS } from '../api/limits.ts'
import { useTexts } from '../i18n/language.ts'
import {
  AUTO,
  chosenWith,
  countChosen,
  FINISH,
  invalidFields,
  offered,
  POLISHED,
  RHYTHM,
  type Form,
  type InvalidField,
} from '../song/form.ts'
import { Choice } from './Choice.tsx'
import { LayerChoices } from './LayerChoices.tsx'
import styles from './SongForm.module.css'

type Props = {
  catalog: readonly Style[]
  lengths: readonly Length[]
  form: Form
  /** Fields that the server did not accept. */
  refused: readonly InvalidField[]
  busy: boolean
  /** Whether everything that the seed can decide is shown too. */
  isOpen: boolean
  onOpen: (isOpen: boolean) => void
  onChange: (form: Form) => void
  onSubmit: () => void
}

export function SongForm({ catalog, lengths, form, refused, busy, isOpen, onOpen, onChange, onSubmit }: Props) {
  const t = useTexts()
  const style = catalog.find((each) => each.id === form.styleId) ?? catalog[0]
  const rhythms = style.layers.find(({ id }) => id === RHYTHM)?.sounds ?? []
  const invalid = new Set([...invalidFields(form, style), ...refused])
  const count = countChosen(form)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (invalid.size === 0) onSubmit()
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h2>{t.newSong}</h2>

      <fieldset>
        <legend className="visually-hidden">{t.style}</legend>
        {catalog.map((each) => (
          <label key={each.id} className={styles.style}>
            <input
              type="radio"
              name="style"
              className="visually-hidden"
              checked={each.id === style.id}
              onChange={() => onChange({ ...form, styleId: each.id, layers: offered(form.layers, each) })}
            />
            <strong>{each.name}</strong>
            <span>{t.range(each.tempo.min, each.tempo.max)} BPM</span>
          </label>
        ))}
        <p className={styles.hint}>{t.scale(t.modes[style.mode] ?? style.mode)}</p>
      </fieldset>

      <Choice<Length>
        size="wide"
        isLabelled
        label={t.length}
        value={form.length}
        options={lengths.map((length) => [length, t.lengths[length]] as const)}
        onChange={(length) => onChange({ ...form, length })}
      />

      <div className={styles.field}>
        <label>
          {t.rhythm}
          <select
            value={form.layers[RHYTHM] ?? AUTO}
            aria-describedby="rhythm-hint"
            onChange={(event) => onChange({ ...form, layers: chosenWith(form.layers, RHYTHM, event.target.value) })}
          >
            <option value={AUTO}>{t.auto}</option>
            {rhythms.map((rhythm) => (
              <option key={rhythm} value={rhythm}>
                {t.rhythmNames[rhythm] ?? rhythm}
              </option>
            ))}
          </select>
        </label>
        <p id="rhythm-hint" className={styles.hint}>
          {t.rhythmHint}
        </p>
      </div>

      <div className={styles.finish}>
        <label>
          <input
            type="checkbox"
            checked={form.layers[FINISH] === POLISHED}
            aria-describedby="finish-hint"
            onChange={(event) =>
              onChange({ ...form, layers: chosenWith(form.layers, FINISH, event.target.checked ? POLISHED : AUTO) })
            }
          />
          {t.finish}
        </label>
        <p id="finish-hint" className={styles.hint}>
          {t.finishHint}
        </p>
      </div>

      {/* Open while a field in it is wrong, so that the reason is seen. */}
      <details open={isOpen || invalid.size > 0}>
        <summary
          onClick={(event) => {
            event.preventDefault()
            onOpen(!isOpen)
          }}
        >
          {t.details} <span>{count === 0 ? t.allAuto : t.layersChosen(count)}</span>
        </summary>
        <div className={styles.details}>
          <div className={styles.pair}>
            <label>
              {t.tempo}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder={t.auto}
                value={form.bpm}
                aria-invalid={invalid.has('bpm')}
                aria-describedby={invalid.has('bpm') ? 'bpm-error' : undefined}
                onChange={(event) => onChange({ ...form, bpm: event.target.value })}
              />
            </label>
            <label>
              {t.key}
              <select value={form.key} onChange={(event) => onChange({ ...form, key: event.target.value })}>
                <option value="">{t.auto}</option>
                {KEYS.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>
            {invalid.has('bpm') && (
              <p id="bpm-error" className={styles.error}>
                {t.tempoInvalid(style.tempo.min, style.tempo.max)}
              </p>
            )}
          </div>

          <div className={styles.field}>
            <label>
              {t.seed}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder={t.auto}
                value={form.seed}
                aria-invalid={invalid.has('seed')}
                aria-describedby="seed-hint"
                onChange={(event) => onChange({ ...form, seed: event.target.value })}
              />
            </label>
            <p id="seed-hint" className={invalid.has('seed') ? styles.error : styles.hint}>
              {invalid.has('seed') ? t.seedInvalid(LIMITS.seed.max) : t.seedHint}
            </p>
          </div>

          <LayerChoices style={style} chosen={form.layers} onChange={(layers) => onChange({ ...form, layers })} />
        </div>
      </details>

      <div className={styles.foot}>
        <button type="submit" className="button button-strong" disabled={busy || invalid.size > 0}>
          {busy ? t.making : t.make}
        </button>
      </div>
    </form>
  )
}
