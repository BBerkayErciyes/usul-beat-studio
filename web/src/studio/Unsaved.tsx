import { useEffect, useRef } from 'react'
import { useTexts } from '../i18n/language.ts'
import styles from './Unsaved.module.css'

/** What the open song would lose. */
export type Loss = Readonly<{ notes: boolean; words: boolean }>
type Props = { loss: Loss; onBack: (tab: 'edit' | 'words') => void; onDiscard: () => void; onClose: () => void }

/** Asks before changed notes or words are lost. Escape changes nothing. */
export function Unsaved({ loss, onBack, onDiscard, onClose }: Props) {
  const t = useTexts().unsaved
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const title = loss.notes && loss.words ? t.both : loss.notes ? t.notes.title : t.words.title
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="unsaved" onClose={onClose}>
      <h2 id="unsaved">{title}</h2>
      {loss.notes && <p>{t.notes.text}</p>}
      {loss.words && <p>{t.words.text}</p>}
      <div className={styles.row}>
        {loss.notes && (
          <button type="button" className="button button-strong" onClick={() => onBack('edit')}>
            {t.notes.back}
          </button>
        )}
        {loss.words && (
          <button type="button" className="button button-strong" onClick={() => onBack('words')}>
            {t.words.back}
          </button>
        )}
        <button type="button" className="button" onClick={onDiscard}>
          {t.discard}
        </button>
      </div>
    </dialog>
  )
}
