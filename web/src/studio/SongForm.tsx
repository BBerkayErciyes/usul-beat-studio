import type { FormEvent } from 'react'
import type { Length, Style } from '../api/beatApi.ts'
import { KEYS, LIMITS } from '../api/limits.ts'
import { useTexts } from '../i18n/language.ts'
import { AUTO, chosenWith, FINISH, invalidFields, offered, POLISHED, RHYTHM, type Form, type InvalidField } from '../song/form.ts'
import { LayerChoices } from './LayerChoices.tsx'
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
}

export function SongForm({ catalog, lengths, form, refused, busy, onChange, onSubmit }: Props) {
  const t = useTexts()
  const style = catalog.find((each) => each.id === form.styleId) ?? catalog[0]
  const rhythms = style.layers.find(({ id }) => id === RHYTHM)?.sounds ?? []
  const invalid = new Set([...invalidFields(form, style), ...refused])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (invalid.size === 0) onSubmit()
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h2>{t.settings}</h2>

      <fieldset>
        <legend>{t.style}</legend>
        {catalog.map((each) => (
          <label key={each.id} className={styles.style}>
            <input
              type="radio"
              name="style"
              checked={each.id === style.id}
              onChange={() => onChange({ ...form, styleId: each.id, layers: offered(form.layers, each) })}
            />
            <strong>{each.name}</strong>
            <span>
              {t.range(each.tempo.min, each.tempo.max)} BPM, {t.modes[each.mode] ?? each.mode}
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>{t.length}</legend>
        <div className={styles.lengths}>
          {lengths.map((length) => (
            <label key={length}>
              <input
                type="radio"
                name="length"
                className="visually-hidden"
                checked={form.length === length}
                onChange={() => onChange({ ...form, length })}
              />
              <span>{t.lengths[length]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.rhythm}>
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

      <div className={styles.seed}>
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

      <button type="submit" className={`button button-strong ${styles.make}`} disabled={busy || invalid.size > 0}>
        {busy ? t.making : t.make}
      </button>
    </form>
  )
}
