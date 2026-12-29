import type { Style } from "../api/beatApi.ts";
import { useTexts } from "../i18n/language.ts";
import { AUTO, chosenWith, OFF, RHYTHM, type Layers } from "../song/form.ts";
import styles from "./LayerChoices.module.css";

type Props = {
  style: Style;
  /** Only the layers that are not on auto. */
  chosen: Layers;
  onChange: (chosen: Layers) => void;
};

/** Every layer on auto, off, or with a sound of its own. */
export function LayerChoices({ style, chosen, onChange }: Props) {
  const t = useTexts();
  const { [RHYTHM]: rhythm, ...sounds } = chosen;
  const count = Object.keys(sounds).length;

  const layers = style.layers.filter(({ id }) => id !== RHYTHM);

  return (
    <details className={styles.layers}>
      <summary>
        {t.layers}{" "}
        <span>{count === 0 ? t.allAuto : t.layersChosen(count)}</span>
      </summary>
      <p className={styles.hint}>{t.layersHint}</p>
      <div className={styles.grid}>
        {layers.map(({ id, sounds }) => (
          <label key={id}>
            {t.layerNames[id] ?? id}
            <select
              value={chosen[id] ?? AUTO}
              onChange={(event) =>
                onChange(chosenWith(chosen, id, event.target.value))
              }
            >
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
        <button
          type="button"
          className="link"
          onClick={() => onChange(rhythm ? { [RHYTHM]: rhythm } : {})}
        >
          {t.layersReset}
        </button>
      )}
    </details>
  );
}
