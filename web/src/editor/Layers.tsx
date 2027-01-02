import { useTexts } from '../i18n/language.ts'
import styles from './Editor.module.css'
import type { LayerRow } from './engine.ts'
import { canEdit } from './roll.ts'
import { BASS, DRUM_TRACKS, DRUMS, effectsOf, notesOf, ticksOf, type Part } from './song.ts'

type Props = {
  part: Part
  /** The same part as it was generated, for what can be switched on again. */
  generated: Part
  rows: readonly LayerRow[]
  current: string
  onOpen: (instrument: string) => void
  onSwitch: (track: string, isOn: boolean) => void
  onEffect: (effect: string, isOn: boolean) => void
}

/** Everything that plays in a part, so that nothing is heard that cannot be seen here. */
export function Layers({ part, generated, rows, current, onOpen, onSwitch, onEffect }: Props) {
  const t = useTexts()
  const e = t.editor
  const soundName = (id: string) => t.soundNames[id] ?? id
  const nameOf = ({ track, layer }: LayerRow) => (track === 'keys' ? e.chords : (t.layerNames[layer] ?? layer))
  const open = (id: string, name: string, sound: string, tracks: readonly string[]) => {
    const isSilent = tracks.every((track) => notesOf(part, track).length === 0)
    return (
      <button key={id} type="button" className={styles.layer} aria-pressed={current === id} data-silent={isSilent} onClick={() => onOpen(id)}>
        <span>
          <b>{name}</b> {sound} {isSilent && <em>{e.silentHere}</em>}
        </span>
        {!isSilent && <Picture part={part} tracks={tracks} />}
      </button>
    )
  }
  const beds = rows.filter((row) => !canEdit(row) && [part, generated].some((each) => notesOf(each, row.track).length > 0))
  const effects = effectsOf(generated)
  return (
    <div className={styles.layers}>
      <div role="group" aria-label={e.instrument}>
        {open(DRUMS, e.drums, '', DRUM_TRACKS)}
        {open(BASS, BASS, soundName(part.sounds[BASS] ?? ''), [BASS])}
        {rows.filter(canEdit).map((row) => open(row.track, nameOf(row), soundName(row.sound), [row.track]))}
      </div>
      {beds.length + effects.length > 0 && (
        <div role="group" aria-label={e.switches}>
          {beds.map((row) => {
            const isOn = notesOf(part, row.track).length > 0
            return (
              <label key={row.track} className={styles.layer} data-silent={!isOn}>
                <span>
                  <input type="checkbox" role="switch" checked={isOn} onChange={(event) => onSwitch(row.track, event.target.checked)} />
                  <b>{nameOf(row)}</b> {soundName(row.sound)}
                </span>
                {isOn && <Picture part={part} tracks={[row.track]} />}
              </label>
            )
          })}
          {effects.map((effect) => (
            <label key={effect} className={styles.layer}>
              <span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={effectsOf(part).includes(effect)}
                  onChange={(event) => onEffect(effect, event.target.checked)}
                />
                <b>{t.layerNames.transitions}</b> {e.effects[effect] ?? effect}
              </span>
            </label>
          ))}
          {effects.length > 0 && <p className="small-print">{e.effectsHint}</p>}
        </div>
      )}
    </div>
  )
}

/** All notes of a part, small: drums by track, the others by pitch. */
function Picture({ part, tracks }: { part: Part; tracks: readonly string[] }) {
  const notes = tracks.flatMap((track, row) => notesOf(part, track).map((note) => ({ note, row: tracks.length > 1 ? tracks.length - row : note[2] })))
  const rows = notes.map(({ row }) => row)
  const low = Math.min(...rows)
  const height = 100 / Math.max(5, Math.max(...rows) - low + 1)
  return (
    <svg viewBox={`0 0 ${ticksOf(part)} 100`} preserveAspectRatio="none" aria-hidden="true">
      {notes.map(({ note, row }, index) => (
        <rect key={index} x={note[0]} y={100 - (row - low + 1) * height} width={Math.max(note[1], ticksOf(part) / 200)} height={height} />
      ))}
    </svg>
  )
}
