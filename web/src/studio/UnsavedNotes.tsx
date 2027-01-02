import { useEffect, useRef } from 'react'
import { useTexts } from '../i18n/language.ts'
import styles from './UnsavedNotes.module.css'

type Props = { onKeep: () => void; onDiscard: () => void; onClose: () => void }

/** Asks before notes are lost that were changed in the editor and are not a song yet. Escape changes nothing. */
export function UnsavedNotes({ onKeep, onDiscard, onClose }: Props) {
  const t = useTexts().unsavedNotes
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="unsaved-notes" onClose={onClose}>
      <h2 id="unsaved-notes">{t.title}</h2>
      <p>{t.text}</p>
      <div className={styles.row}>
        <button type="button" className="button button-strong" onClick={onKeep}>
          {t.keep}
        </button>
        <button type="button" className="button" onClick={onDiscard}>
          {t.discard}
        </button>
      </div>
    </dialog>
  )
}
