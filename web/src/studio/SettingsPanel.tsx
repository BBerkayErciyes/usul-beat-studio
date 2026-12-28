import { useState, type FormEvent } from 'react'
import type { TempoUnit, Usul } from '../api/beatApi.ts'
import { LIMITS } from '../api/limits.ts'
import { createTimeline, parseMeter } from '../beat/timeline.ts'
import { BARS } from '../beat/pattern.ts'
import type { Kits } from '../beat/preset.ts'
import { useTexts } from '../i18n/language.ts'
import {
  invalidFields,
  tempoRange,
  withUnit,
  withUsul,
  type InvalidField,
  type Settings,
} from '../settings/settings.ts'
import { DrumChoice } from './DrumChoice.tsx'
import { Grouping } from './Grouping.tsx'
import { KitChoice } from './KitChoice.tsx'
import { RhythmGlyph } from './RhythmGlyph.tsx'
import styles from './SettingsPanel.module.css'
import { Slider } from './Slider.tsx'

type Props = {
  usuls: readonly Usul[]
  settings: Settings
  /** Undefined while they are loading. */
  kits: Kits | undefined
  onChange: (settings: Settings) => void
  /** Fields that the server refused. */
  refused: readonly InvalidField[]
  busy: boolean
  /** The rhythm of the beat on the stage. */
  openUsul?: Usul
  onSubmit: () => void
}

const UNITS: readonly TempoUnit[] = ['quarter', 'eighth']
const AMOUNTS = ['density', 'variation', 'groove'] as const

export function SettingsPanel({ usuls, settings, kits, onChange, refused, busy, openUsul, onSubmit }: Props) {
  const t = useTexts()
  // A field is judged after it was left, not while a number is being typed.
  const [visited, setVisited] = useState<ReadonlySet<InvalidField>>(new Set())
  const usul = usuls.find((each) => each.id === settings.usulId) ?? usuls[0]
  const range = tempoRange(usul, settings.unit)
  const invalid = invalidFields(settings, usul)
  const isWrong = (field: InvalidField) =>
    (visited.has(field) && invalid.includes(field)) || refused.includes(field)
  const visit = (field: InvalidField) => setVisited((fields) => new Set(fields).add(field))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (invalid.length === 0) return onSubmit()
    invalid.forEach(visit)
    event.currentTarget.querySelector<HTMLInputElement>(`[name=${invalid[0]}]`)?.focus()
  }

  return (
    <form className={styles.panel} onSubmit={submit} noValidate aria-labelledby="next-beat">
      <h2 id="next-beat">{t.nextBeat}</h2>
      <fieldset>
        <legend>{t.rhythm}</legend>
        {usuls.map((each) => (
          <label key={each.id} className={styles.rhythm}>
            <input
              type="radio"
              name="usul"
              checked={each.id === usul.id}
              onChange={() => onChange(withUsul(settings, each))}
            />
            <RhythmGlyph timeline={createTimeline(parseMeter(each.meter), each.grouping, BARS)} size={38} />
            <span>
              <strong>{t.rhythms[each.id]?.title ?? each.name}</strong>
              <Grouping sizes={each.grouping} />
            </span>
          </label>
        ))}
      </fieldset>
      <p className={styles.note} role="status">
        {openUsul && openUsul.id !== usul.id && t.otherRhythmOpen(t.rhythms[openUsul.id]?.title ?? openUsul.name)}
      </p>

      {kits && (
        <KitChoice
          kits={kits}
          value={settings.kit ?? kits.defaultKit}
          onChange={(kit) => onChange({ ...settings, kit })}
        />
      )}

      {usul.drumStyles.length > 0 && (
        <DrumChoice
          styles={usul.drumStyles}
          source={settings.drums}
          style={settings.drumStyle}
          onChange={(drums) => onChange({ ...settings, ...drums })}
        />
      )}

      <div className={styles.tempo}>
        <label htmlFor="bpm">{t.tempo}</label>
        <span id="bpm-range" className={styles.range}>
          {t.range(range.min, range.max)}
        </span>
        <input
          id="bpm"
          name="bpm"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={settings.bpm}
          aria-invalid={isWrong('bpm')}
          aria-describedby={isWrong('bpm') ? 'bpm-error' : 'bpm-range'}
          onChange={(event) => onChange({ ...settings, bpm: event.target.value })}
          onBlur={() => visit('bpm')}
        />
        <fieldset className={styles.units}>
          <legend className="visually-hidden">{t.tempoUnit}</legend>
          {UNITS.map((unit) => (
            <label key={unit}>
              <input
                type="radio"
                name="unit"
                className="visually-hidden"
                checked={settings.unit === unit}
                onChange={() => onChange(withUnit(settings, unit))}
              />
              <span>{t.units[unit]}</span>
            </label>
          ))}
        </fieldset>
        {isWrong('bpm') && (
          <p id="bpm-error" className={styles.error} role="alert">
            {t.tempoInvalid(range.min, range.max)}
          </p>
        )}
      </div>

      {AMOUNTS.map((name) => (
        <Slider
          key={name}
          label={t[name]}
          hint={t[`${name}Hint`]}
          value={settings[name]}
          {...LIMITS[name]}
          onChange={(value) => onChange({ ...settings, [name]: value })}
        />
      ))}

      <div className={styles.seed}>
        <label className={styles.lock}>
          <input
            type="checkbox"
            checked={settings.seedLocked}
            aria-describedby="seed-hint"
            onChange={(event) => onChange({ ...settings, seedLocked: event.target.checked })}
          />
          {t.lockSeed}
        </label>
        {settings.seedLocked ? (
          <>
            <input
              name="seed"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t.seed}
              value={settings.seed}
              aria-invalid={isWrong('seed')}
              aria-describedby={isWrong('seed') ? 'seed-error' : undefined}
              onChange={(event) => onChange({ ...settings, seed: event.target.value })}
              onBlur={() => visit('seed')}
            />
            {isWrong('seed') && (
              <p id="seed-error" className={styles.error} role="alert">
                {t.seedInvalid(LIMITS.seed.max)}
              </p>
            )}
          </>
        ) : (
          <p id="seed-hint" className={styles.hint}>
            {t.seedHint}
          </p>
        )}
      </div>

      <button type="submit" className="button button-strong" disabled={busy}>
        {busy ? t.making : t.make}
      </button>
    </form>
  )
}
