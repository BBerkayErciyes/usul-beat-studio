import { useEffect, useRef } from 'react'
import type { Stroke } from '../../beat/pattern.ts'
import { useTexts } from '../../i18n/language.ts'
import { COMMAND_KEYS, keyLabel, type KeyMap } from '../../settings/playing.ts'
import styles from './Dialog.module.css'
import { useKeyboardLayout } from './useKeyboardLayout.ts'

type Props = { keys: KeyMap; rows: readonly Stroke[]; onClose: () => void }

/** Every shortcut of the edit view. */
export function HelpDialog({ keys, rows, onClose }: Props) {
  const t = useTexts()
  const layout = useKeyboardLayout()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const { help } = t.playing
  const letter = (code: string) => keyLabel(code, layout)
  const actions: [string[], string][] = [
    [[help.space], help.play],
    [[letter(COMMAND_KEYS.record)], help.record],
    [['Esc'], help.escape],
    [[letter(COMMAND_KEYS.step)], help.step],
    [['←', '→', '↑', '↓'], help.arrows],
    [['Enter'], help.enter],
    [['1', '2', '3'], help.strengths],
    [['Ctrl', 'Z'], t.edit.undo],
    [['Ctrl', 'Shift', 'Z'], t.edit.redo],
  ]
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="help" onClose={onClose}>
      <h2 id="help">{t.playing.shortcuts}</h2>
      <dl className={styles.keys}>
        {rows.map((stroke) => (
          <div key={stroke}>
            <dt>
              <kbd>{letter(keys[stroke])}</kbd>
            </dt>
            <dd>{t.strokes[stroke]}</dd>
          </div>
        ))}
        {actions.map(([names, text]) => (
          <div key={text}>
            <dt>
              {names.map((name) => (
                <kbd key={name}>{name}</kbd>
              ))}
            </dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <p>{help.strong}</p>
      <div className={styles.actions}>
        <button type="button" className="button button-strong" onClick={() => dialog.current?.close()}>
          {t.edit.close}
        </button>
      </div>
    </dialog>
  )
}
