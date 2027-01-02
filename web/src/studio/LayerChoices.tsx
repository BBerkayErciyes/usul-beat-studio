import type { Style } from '../api/beatApi.ts'
import { useTexts } from '../i18n/language.ts'
import { AUTO, chosenWith, NOT_LAYERS, OFF, withoutLayers, type Layers } from '../song/form.ts'
import styles from './SongForm.module.css'

type Props = {
  style: Style
  /** Only the layers that are not on auto. */
  chosen: Layers
  onChange: (chosen: Layers) => void
}

/** Every layer on auto, off, or with a sound of its own. */
export function LayerChoices({ style, chosen, onChange }: Props) {
  const t = useTexts()
  const others = withoutLayers(chosen)
  const layers = style.layers.filter(({ id }) => !NOT_LAYERS.includes(id))

  return (
    <fieldset>
      <legend>{t.layers}</legend>
      <p className={styles.hint}>{t.layersHint}</p>
      <div className={styles.layers}>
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
      {Object.keys(others).length < Object.keys(chosen).length && (
        <button type="button" className="link" onClick={() => onChange(others)}>
          {t.layersReset}
        </button>
      )}
    </fieldset>
  )
}
