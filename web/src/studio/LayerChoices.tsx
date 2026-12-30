import type { Style } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import { AUTO, chosenWith, NOT_LAYERS, OFF, type Layers } from '../song/form.ts'
import styles from './LayerChoices.module.css'

type Props = {
  style: Style
  /** Only the layers that are not on auto. */
  chosen: Layers
  onChange: (chosen: Layers) => void
}

/** Every layer on auto, off, or with a sound of its own. */
export function LayerChoices({ style, chosen, onChange }: Props) {
  const t = useTexts()
  const others = Object.fromEntries(Object.entries(chosen).filter(([id]) => NOT_LAYERS.includes(id)))
  const count = Object.keys(chosen).length - Object.keys(others).length

  const layers = style.layers.filter(({ id }) => !NOT_LAYERS.includes(id))

  return (
    <details className={styles.layers}>
      <summary>
        {t.layers} <span>{count === 0 ? t.allAuto : t.layersChosen(count)}</span>
      </summary>
      <p className={styles.hint}>{t.layersHint}</p>
      <div className={styles.grid}>
        {layers.map(({ id, sounds }) => (
          <label key={id}>
            {t.layerNames[id] ?? id}
            <select value={chosen[id] ?? AUTO} onChange={(event) => onChange(chosenWith(chosen, id, event.target.value))}>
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
        <button type="button" className="link" onClick={() => onChange(others)}>
          {t.layersReset}
        </button>
      )}
    </details>
  )
}
