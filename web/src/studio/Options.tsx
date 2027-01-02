import styles from './SongForm.module.css'

export type Option = { id: string; text: string; detail?: string }
type Props = {
  label: string
  value: string
  options: readonly Option[]
  /** One beside another needs too much room. */
  isNarrow: boolean | undefined
  onChoose: (id: string) => void
}

/** Buttons and no radios: choosing closes the list, and the arrows would choose at every step. */
export function Options({ label, value, options, isNarrow, onChoose }: Props) {
  return (
    <div className={styles.options} role="group" aria-label={label} data-narrow={isNarrow}>
      {options.map(({ id, text, detail }) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChoose(id)}>
          <span>{text}</span> {detail && <small>{detail}</small>}
        </button>
      ))}
    </div>
  )
}
