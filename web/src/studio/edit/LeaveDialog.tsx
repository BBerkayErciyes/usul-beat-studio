import { useEffect, useRef } from 'react'
import { useTexts } from '../../i18n/language.ts'
import styles from './Dialog.module.css'

/** Asks before unsaved changes are lost. */
export function LeaveDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const t = useTexts()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="leave" onClose={onStay}>
      <h2 id="leave">{t.edit.leaveTitle}</h2>
      <p>{t.edit.leaveText}</p>
      <div className={styles.actions}>
        <button type="button" className="button button-strong" onClick={onStay}>
          {t.edit.stay}
        </button>
        <button type="button" className="button" onClick={onLeave}>
          {t.edit.discard}
        </button>
      </div>
    </dialog>
  )
}
