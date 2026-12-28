import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Job, Usul } from '../../api/beatApi.ts'
import { useBeatFile, useKit, useSaveEdit, useSound } from '../../api/queries.ts'
import type { LoopPlayer } from '../../audio/loopPlayer.ts'
import type { Timing } from '../../audio/preview.ts'
import type { BeatFile } from '../../beat/beatFile.ts'
import { existingCell, moveCell, type Cell, type Direction } from '../../beat/cursor.ts'
import {
  eventAt,
  isSilent,
  missingAnchors,
  nextStrength,
  rowsFor,
  STRENGTHS,
  toggleEvent,
  totalTicks,
  withVelocity,
  type BeatEvent,
  type Edit,
  type Strength,
} from '../../beat/edit.ts'
import { changeHistory, isChanged, startHistory } from '../../beat/history.ts'
import { BARS, type Stroke } from '../../beat/pattern.ts'
import { createTimeline, parseMeter } from '../../beat/timeline.ts'
import { useTexts } from '../../i18n/language.ts'
import { messageOf } from '../../i18n/messages.ts'
import { Notice } from '../Notice.tsx'
import { openBeat, openSavedBeat, useLeaveGuard } from '../place.ts'
import type { Clock } from '../playhead.ts'
import { PlayButton } from '../PlayButton.tsx'
import { Slider } from '../Slider.tsx'
import { useMedia } from '../useMedia.ts'
import { useSpaceKey } from '../useSpaceKey.ts'
import { findCell } from './cells.ts'
import { EditGrid } from './EditGrid.tsx'
import styles from './Editor.module.css'
import { LeaveDialog } from './LeaveDialog.tsx'
import { useEditKeys } from './useEditKeys.ts'
import { usePreview } from './usePreview.ts'

type Props = { job: Job; usul: Usul; player: LoopPlayer; volume: number; onVolume: (volume: number) => void }

/** Changes a finished beat. Nothing is sent before it is saved as a new one. */
export function Editor({ job, usul, player, volume, onVolume }: Props) {
  const t = useTexts()
  const file = useBeatFile(job)
  if (file.data && job.editable) {
    return <EditView job={job} usul={usul} file={file.data} player={player} volume={volume} onVolume={onVolume} />
  }
  return (
    <main className={styles.editor}>
      <Header job={job} usul={usul}>
        {file.error ? (
          <Notice message={messageOf(file.error, t)}>
            <button type="button" className="button" onClick={() => void file.refetch()}>
              {t.tryAgain}
            </button>
          </Notice>
        ) : (
          <p role="status">{file.isPending ? t.loading : job.editable ? t.edit.tooOld : t.edit.otherVersion}</p>
        )}
        <button type="button" className="button" onClick={() => openBeat(job.id)}>
          {t.edit.close}
        </button>
      </Header>
    </main>
  )
}

function Header({ job, usul, children }: { job: Job; usul: Usul; children?: ReactNode }) {
  const t = useTexts()
  return (
    <header className={styles.header}>
      <h1>{t.edit.title(t.rhythms[usul.id]?.title ?? usul.name)}</h1>
      <p>{t.edit.intro(job.seed)}</p>
      {children}
    </header>
  )
}

const NO_SOLO: ReadonlySet<Stroke> = new Set()

function EditView({ job, usul, file, player, volume, onVolume }: Props & { file: BeatFile }) {
  const t = useTexts()
  const root = useRef<HTMLElement>(null)
  const timeline = useMemo(() => createTimeline(parseMeter(usul.meter), usul.grouping, BARS), [usul])
  const timing = useMemo<Timing>(
    () => ({
      ticks: totalTicks(timeline),
      frames: file.frames,
      microsecondsPerQuarter: file.microsecondsPerQuarter,
    }),
    [timeline, file],
  )
  const rows = rowsFor(timeline)
  const barsPerLine = useMedia('(min-width: 1010px)') ? 2 : 1

  const [history, dispatch] = useReducer(changeHistory, file.edit, startHistory)
  const edit = history.present
  const { events } = edit
  const changed = isChanged(history)
  const missing = missingAnchors(history.original.events, events)

  const kit = useKit(file.kit)
  const original = useSound(job)
  const { preview, error: previewError } = usePreview(edit, kit.data, timing, NO_SOLO)
  useEffect(() => {
    if (preview) player.swap('edit', preview.buffer)
  }, [player, preview])

  const [startBar, setStartBar] = useState(0)
  const [cursor, setCursor] = useState<Cell>({ stroke: 'dum', gridTick: 0 })
  const [tool, setTool] = useState<'strokes' | 'strength'>('strokes')
  const [playError, setPlayError] = useState<unknown>(null)
  const [leave, setLeave] = useState<(() => void) | null>(null)
  const state = useSyncExternalStore(player.subscribe, () => player.state)
  const clock = useMemo<Clock>(
    () => ({ running: state === 'playing', read: () => player.position() }),
    [player, state],
  )
  useEffect(() => () => player.stop(), [player])

  // A second try of the same edit uses the same key, so no beat is made twice.
  const saveKey = useRef<{ edit: Edit; key: string }>(null)
  const save = useSaveEdit(openSavedBeat)
  const canSave = changed && !isSilent(edit) && !save.isPending
  useLeaveGuard(changed && !save.isSuccess, (go) => setLeave(() => go))

  const sound = preview?.buffer ?? original.data
  const isPlaying = state !== 'stopped'

  function toggle() {
    if (isPlaying) return player.stop()
    if (!sound) return
    setPlayError(null)
    player.play(preview ? 'edit' : job.id, sound, startBar / timeline.bars).catch(setPlayError)
  }
  useSpaceKey(toggle)

  function changeEvents(next: readonly BeatEvent[]) {
    if (next !== events) dispatch({ type: 'change', edit: { ...edit, events: next } })
  }

  function focusCell(cell: Cell) {
    setCursor(cell)
    if (root.current) findCell(root.current, cell)?.focus()
  }

  function act(cell: Cell, strong: boolean) {
    const present = eventAt(events, cell.stroke, cell.gridTick)
    if (tool === 'strength' && present) {
      changeEvents(withVelocity(events, cell, nextStrength(present.velocity)))
      setCursor(cell)
      return
    }
    const velocity = strong ? STRENGTHS.strong : STRENGTHS.normal
    const next = toggleEvent(events, cell, velocity, timing.ticks)
    changeEvents(next)
    // The button of a hit between two steps goes away together with the hit.
    if (present) focusCell(existingCell(cell, next, timeline))
    else setCursor(cell)
  }

  useEditKeys({
    onUndo: () => dispatch({ type: 'undo' }),
    onRedo: () => dispatch({ type: 'redo' }),
    onMove: (direction: Direction) =>
      focusCell(moveCell(existingCell(cursor, events, timeline), direction, { timeline, rows, events, barsPerLine })),
    onStrength: (strength: Strength) => changeEvents(withVelocity(events, cursor, STRENGTHS[strength])),
  })

  function submit() {
    if (saveKey.current?.edit !== edit) saveKey.current = { edit, key: crypto.randomUUID() }
    player.stop()
    save.mutate({ parentId: job.id, edit, key: saveKey.current.key })
  }

  function close() {
    if (changed) setLeave(() => () => openBeat(job.id))
    else openBeat(job.id)
  }

  const soundError = kit.error ?? previewError
  return (
    <main ref={root} className={styles.editor}>
      <Header job={job} usul={usul} />
      <div className={styles.bar}>
        <PlayButton state={state} ready={sound !== undefined} onClick={toggle} />
        <div className={styles.history} role="group" aria-label={t.edit.changes}>
          <button
            type="button"
            className="button"
            aria-keyshortcuts="Control+Z"
            disabled={history.past.length === 0}
            onClick={() => dispatch({ type: 'undo' })}
          >
            {t.edit.undo}
          </button>
          <button
            type="button"
            className="button"
            aria-keyshortcuts="Control+Shift+Z Control+Y"
            disabled={history.future.length === 0}
            onClick={() => dispatch({ type: 'redo' })}
          >
            {t.edit.redo}
          </button>
          <button
            type="button"
            className="button"
            disabled={!changed}
            onClick={() => dispatch({ type: 'change', edit: history.original })}
          >
            {t.edit.original}
          </button>
        </div>
        <div className={styles.save}>
          <button type="button" className="button button-strong" disabled={!canSave} onClick={submit}>
            {save.isPending ? t.making : t.edit.save}
          </button>
          <button type="button" className="button" onClick={close}>
            {t.edit.close}
          </button>
        </div>
      </div>

      <div className={styles.messages}>
        {save.error && (
          <Notice message={messageOf(save.error, t)}>
            <button type="button" className="button" onClick={submit}>
              {t.tryAgain}
            </button>
          </Notice>
        )}
        {playError !== null && <Notice message={messageOf(playError, t)} />}
        {soundError !== null && (
          <Notice message={{ ...messageOf(soundError, t), title: t.edit.noPreview }}>
            <button type="button" className="button" onClick={() => void kit.refetch()}>
              {t.tryAgain}
            </button>
          </Notice>
        )}
        <div role="status">
          {missing.length > 0 && <p className={styles.note}>{t.edit.patternChanged(missing.length)}</p>}
          {isSilent(edit) && <p className={styles.note}>{t.edit.silent}</p>}
        </div>
      </div>

      <div className={styles.columns}>
        <div className={styles.work}>
          <fieldset className={styles.tools}>
            <legend className="visually-hidden">{t.edit.tool}</legend>
            {(['strokes', 'strength'] as const).map((each) => (
              <label key={each}>
                <input type="radio" name="tool" checked={tool === each} onChange={() => setTool(each)} />
                <span>{t.edit.tools[each]}</span>
              </label>
            ))}
            <p>{t.edit.toolHints[tool]}</p>
          </fieldset>
          <EditGrid
            timeline={timeline}
            rows={rows}
            events={events}
            barsPerLine={barsPerLine}
            cursor={cursor}
            clock={clock}
            startBar={startBar}
            onStartBar={(bar) => {
              setStartBar(bar)
              player.seek(bar / timeline.bars)
            }}
            onCell={act}
          />
        </div>
        <aside className={styles.side} aria-label={t.edit.panel}>
          <Slider label={t.volume} value={volume} min={0} max={1} hideValue onChange={onVolume} />
        </aside>
      </div>
      {leave && (
        <LeaveDialog
          onStay={() => setLeave(null)}
          onLeave={() => {
            setLeave(null)
            leave()
          }}
        />
      )}
    </main>
  )
}
