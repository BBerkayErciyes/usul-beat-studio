import type { Style } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import { AUTO, OFF } from '../song/form.ts'
import styles from './LayerChoices.module.css'

type Props = {
  style: Style
  /** Only the layers that are not on auto. */
  chosen: Readonly<Record<string, string>>
  onChange: (chosen: Record<string, string>) => void
}

/** Every layer on auto, off, or with a sound of its own. */
export function LayerChoices({ style, chosen, onChange }: Props) {
  const t = useTexts()
  const count = Object.keys(chosen).length

  function choose(layer: string, sound: string) {
    const next = { ...chosen, [layer]: sound }
    if (sound === AUTO) delete next[layer]
    onChange(next)
  }

  return (
    <details className={styles.layers}>
      <summary>
        {t.layers} <span>{count === 0 ? t.allAuto : t.layersChosen(count)}</span>
      </summary>
      <p className={styles.hint}>{t.layersHint}</p>
      <div className={styles.grid}>
        {style.layers.map(({ id, sounds }) => (
          <label key={id}>
            {t.layerNames[id] ?? id}
            <select value={chosen[id] ?? AUTO} onChange={(event) => choose(id, event.target.value)}>
              <option value={AUTO}>{t.auto}</option>
              <option value={OFF}>{t.off}</option>
              {sounds.map((sound) => (
                <option key={sound} value={sound}>
                  {t.soundNames[sound] ?? sound}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {count > 0 && (
        <button type="button" className="link" onClick={() => onChange({})}>
          {t.layersReset}
        </button>
      )}
    </details>
  )
}
