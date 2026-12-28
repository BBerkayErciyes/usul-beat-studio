import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Job, Usul } from '../../api/beatApi.ts'
import { useBeatFile, useKit, useSaveEdit, useSound } from '../../api/queries.ts'
import { createCountIn } from '../../audio/click.ts'
import { SAMPLE_RATE, type LoopPlayer } from '../../audio/loopPlayer.ts'
import type { Timing } from '../../audio/preview.ts'
import type { BeatFile } from '../../beat/beatFile.ts'
import { existingCell, moveCell, type Cell, type Direction } from '../../beat/cursor.ts'
import {
  addEvent,
  controlOf,
  eventAt,
  isSilent,
  missingAnchors,
  newEvent,
  nextStrength,
  placeHit,
  rowsFor,
  STRENGTHS,
  toggleEvent,
  totalTicks,
  withVelocity,
  type BeatEvent,
  type Edit,
  type Mix,
  type Strength,
} from '../../beat/edit.ts'
import { changeHistory, isChanged, startHistory } from '../../beat/history.ts'
import { BARS, type Stroke } from '../../beat/pattern.ts'
import { presetAfterChange, type Kits } from '../../beat/preset.ts'
import { createTimeline, parseMeter } from '../../beat/timeline.ts'
import { useTexts } from '../../i18n/language.ts'
import { messageOf } from '../../i18n/messages.ts'
import { COMMAND_KEYS, keyLabel, loadPlaying, storePlaying, type PlayingSettings } from '../../settings/playing.ts'
import { KitChoice } from '../KitChoice.tsx'
import { Notice } from '../Notice.tsx'
import { openBeat, openSavedBeat, useLeaveGuard } from '../place.ts'
import type { Clock } from '../playhead.ts'
import { PlayButton } from '../PlayButton.tsx'
import { Slider } from '../Slider.tsx'
import { useMedia } from '../useMedia.ts'
import { useSpaceKey } from '../useSpaceKey.ts'
import { CalibrationDialog } from './CalibrationDialog.tsx'
import { findCell } from './cells.ts'
import { EditGrid } from './EditGrid.tsx'
import styles from './Editor.module.css'
import { HelpDialog } from './HelpDialog.tsx'
import { KeyPanel, RecordPanel } from './KeyPanel.tsx'
import { LeaveDialog } from './LeaveDialog.tsx'
import { RecordStatus } from './RecordStatus.tsx'
import { SoundPanel } from './SoundPanel.tsx'
import { useEditKeys } from './useEditKeys.ts'
import { useKeyboardLayout } from './useKeyboardLayout.ts'
import { usePreview } from './usePreview.ts'
import { useStrikes } from './useStrikes.ts'

type Props = {
  job: Job
  usul: Usul
  kits: Kits | undefined
  player: LoopPlayer
  volume: number
  onVolume: (volume: number) => void
}

/** Changes a finished beat. Nothing is sent before it is saved as a new one. */
export function Editor(props: Props) {
  const { job, usul } = props
  const t = useTexts()
  const file = useBeatFile(job)
  if (file.data && job.editable) {
    return <EditView {...props} file={file.data} />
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
/** A slider that rests for this many milliseconds starts a new step of undo. */
const SLIDER_REST = 1000
/** Milliseconds between a recorded hit and the next version of the loop. Longer than half a step at 60 bpm. */
const RECORDING_PAUSE = 200

function EditView({ job, usul, kits, file, player, volume, onVolume }: Props & { file: BeatFile }) {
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
  const rows = useMemo(() => rowsFor(timeline), [timeline])
  const barsPerLine = useMedia('(min-width: 1010px)') ? 2 : 1

  const [history, dispatch] = useReducer(changeHistory, file.edit, startHistory)
  const edit = history.present
  const { events } = edit
  const changed = isChanged(history)
  const missing = missingAnchors(history.original.events, events)

  const checksumOf = (id: string) =>
    id === file.edit.kit ? file.kitChecksum : (kits?.kits.find((each) => each.id === id)?.sha256 ?? undefined)
  const offered = kits?.kits.filter((each) => each.offered).flatMap(({ id }) => checksumOf(id) ?? []) ?? []
  const kit = useKit(checksumOf(edit.kit), offered)
  const preset = useMemo(
    () => presetAfterChange({ kit: file.edit.kit, preset: file.preset }, edit.kit, kits, rows.includes('kick')),
    [file, edit.kit, kits, rows],
  )
  const original = useSound(job)
  const state = useSyncExternalStore(player.subscribe, () => player.state)
  /** Number of the running recording. Its changes are one step of undo. */
  const [pass, setPass] = useState(0)
  const passes = useRef(0)
  const [solo, setSolo] = useState(NO_SOLO)
  const drag = useRef({ slider: '', at: 0, number: 0 })
  const isRecording = pass > 0 && state !== 'stopped'
  const {
    preview,
    takes,
    error: previewError,
  } = usePreview(edit, kit.data, timing, preset, solo, isRecording ? RECORDING_PAUSE : 0)
  const quiet = useMemo(
    () =>
      new Set(
        rows.filter((stroke) => controlOf(edit.mix, stroke).muted || (solo.size > 0 && !solo.has(stroke))),
      ),
    [rows, edit.mix, solo],
  )
  const strike = useStrikes(player, kit.data, takes, edit, preset, preview, rows)

  const [startBar, setStartBar] = useState(0)
  const [cursor, setCursor] = useState<Cell>({ stroke: 'dum', gridTick: 0 })
  const [tool, setTool] = useState<'strokes' | 'strength'>('strokes')
  const [playError, setPlayError] = useState<unknown>(null)
  const [leave, setLeave] = useState<(() => void) | null>(null)
  const [stepMode, setStepMode] = useState(false)
  const [dialog, setDialog] = useState<'help' | 'calibration' | null>(null)
  const [playing, setPlaying] = useState(loadPlaying)
  const layout = useKeyboardLayout()
  const clock = useMemo<Clock>(
    () => ({ running: state === 'playing', read: () => player.position() }),
    [player, state],
  )
  useEffect(() => {
    // The page was opened with a click, so the audio may start. With an address it waits for the first key.
    if (navigator.userActivation?.hasBeenActive) player.warmUp()
    return () => player.stop()
  }, [player])
  useEffect(() => player.setClick(playing.click), [player, playing.click])

  // A second try of the same edit uses the same key, so no beat is made twice.
  const saveKey = useRef<{ edit: Edit; key: string }>(null)
  const save = useSaveEdit(openSavedBeat)
  const canSave = changed && !isSilent(edit) && !save.isPending
  useLeaveGuard(changed && !save.isSuccess, (go) => setLeave(() => go))

  const sound = preview?.buffer ?? original.data
  const isPlaying = state !== 'stopped'

  function toggle() {
    setPass(0)
    if (isPlaying) return player.stop()
    if (!sound) return
    setPlayError(null)
    player.play(preview ? 'edit' : job.id, sound, startBar / timeline.bars).catch(setPlayError)
  }
  useSpaceKey(toggle)

  function changePlaying(next: PlayingSettings) {
    setPlaying(next)
    storePlaying(next)
  }

  function startRecording() {
    if (!preview) return
    setPlayError(null)
    const countIn = createCountIn(timeline, timing)
    player.play('edit', preview.buffer, startBar / timeline.bars, countIn).catch(setPlayError)
    passes.current += 1
    setPass(passes.current)
  }

  function stopRecording() {
    // Before the first bar there is nothing to go on with.
    if ((player.placeAt(performance.now(), 0)?.elapsed ?? -1) < 0) player.stop()
    else player.stopClicks()
    setPass(0)
  }

  function record() {
    if (isRecording) stopRecording()
    else startRecording()
  }

  function changeEvents(next: readonly BeatEvent[]) {
    if (next === events) return
    dispatch({ type: 'change', edit: { ...edit, events: next }, tag: isRecording ? `pass ${pass}` : undefined })
  }

  function changeKit(chosen: string) {
    dispatch({
      type: 'change',
      edit: (present) => (present.kit === chosen ? present : { ...present, kit: chosen }),
      tag: isRecording ? `pass ${pass}` : undefined,
    })
  }

  function changeMix(change: (mix: Mix) => Mix, slider?: string) {
    let tag: string | undefined
    if (slider) {
      const now = performance.now()
      const { current: last } = drag
      const isSameDrag = last.slider === slider && now - last.at < SLIDER_REST
      drag.current = { slider, at: now, number: isSameDrag ? last.number : last.number + 1 }
      tag = `drag ${drag.current.number}`
    }
    if (isRecording) tag = `pass ${pass}`
    dispatch({ type: 'change', edit: (present) => ({ ...present, mix: change(present.mix) }), tag })
  }

  /** The stroke of a key press during a recording, or undefined before the first step. */
  function hitAt(stroke: Stroke, velocity: number, timeStamp: number): BeatEvent | undefined {
    const at = player.placeAt(timeStamp, playing.delay / 1000)
    const halfStep = timing.frames / SAMPLE_RATE / (timing.ticks / timeline.ticksPerStep) / 2
    if (!at || at.elapsed < -halfStep) return undefined
    const { gridTick, offset } = placeHit(at.place * timing.ticks, timeline, playing.quantize)
    return newEvent(stroke, gridTick, velocity, offset)
  }

  function playStroke(stroke: Stroke, strong: boolean, timeStamp: number) {
    if (!rows.includes(stroke)) return
    const velocity = strong ? STRENGTHS.strong : STRENGTHS.normal
    const hit = isRecording ? hitAt(stroke, velocity, timeStamp) : undefined
    // First the sound, then everything that takes time.
    strike(stroke, velocity, hit)
    if (hit) {
      dispatch({
        type: 'change',
        edit: (present) => {
          const next = addEvent(present.events, hit, timing.ticks)
          return next === present.events ? present : { ...present, events: next }
        },
        tag: `pass ${pass}`,
      })
    } else if (stepMode && !isRecording) {
      const cell = existingCell({ stroke, gridTick: cursor.gridTick }, events, timeline)
      const next = toggleEvent(events, cell, velocity, timing.ticks)
      changeEvents(next)
      focusCell(existingCell(cell, next, timeline))
    }
  }

  function switchStepMode() {
    if (!stepMode) focusCell(existingCell(cursor, events, timeline))
    setStepMode(!stepMode)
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
    keys: playing.keys,
    stepMode,
    onStroke: playStroke,
    onRecord: record,
    onStepMode: switchStepMode,
    onEscape: () => isRecording && stopRecording(),
    onUndo: () => !isRecording && dispatch({ type: 'undo' }),
    onRedo: () => !isRecording && dispatch({ type: 'redo' }),
    onMove: (direction: Direction) =>
      focusCell(moveCell(existingCell(cursor, events, timeline), direction, { timeline, rows, events, barsPerLine })),
    onStrength: (strength: Strength) => changeEvents(withVelocity(events, cursor, STRENGTHS[strength])),
  })

  function submit() {
    if (saveKey.current?.edit !== edit) saveKey.current = { edit, key: crypto.randomUUID() }
    setPass(0)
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
        <button
          type="button"
          className={`button ${styles.record}`}
          data-on={isRecording || undefined}
          aria-keyshortcuts="R"
          disabled={!preview}
          onClick={record}
        >
          {isRecording ? t.playing.stopRecording : t.playing.record}
        </button>
        {isRecording && (
          <RecordStatus
            key={pass}
            player={player}
            secondsPerBeat={(timing.frames / SAMPLE_RATE / timing.ticks) * timeline.ticksPerBeat}
            beatsPerBar={timeline.meter[0]}
          />
        )}
        <div className={styles.history} role="group" aria-label={t.edit.changes}>
          <button
            type="button"
            className="button"
            aria-keyshortcuts="Control+Z"
            disabled={isRecording || history.past.length === 0}
            onClick={() => dispatch({ type: 'undo' })}
          >
            {t.edit.undo}
          </button>
          <button
            type="button"
            className="button"
            aria-keyshortcuts="Control+Shift+Z Control+Y"
            disabled={isRecording || history.future.length === 0}
            onClick={() => dispatch({ type: 'redo' })}
          >
            {t.edit.redo}
          </button>
          <button
            type="button"
            className="button"
            disabled={isRecording || !changed}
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
      </div>

      <div className={styles.columns}>
        <div className={styles.work}>
          <div className={styles.toolbar}>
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
            <div className={styles.switches}>
              <label>
                <input type="checkbox" aria-keyshortcuts="T" checked={stepMode} onChange={switchStepMode} />
                {t.playing.stepMode(keyLabel(COMMAND_KEYS.step, layout))}
              </label>
              <button type="button" className="link" onClick={() => setDialog('help')}>
                {t.playing.shortcuts}
              </button>
            </div>
          </div>
          <EditGrid
            timeline={timeline}
            rows={rows}
            events={events}
            barsPerLine={barsPerLine}
            cursor={cursor}
            stepMode={stepMode}
            quiet={quiet}
            keyOf={(stroke) => keyLabel(playing.keys[stroke], layout)}
            clock={clock}
            startBar={startBar}
            onStartBar={(bar) => {
              setStartBar(bar)
              // A recording goes on where it is. The bar counts for the next one.
              if (!isRecording) player.seek(bar / timeline.bars)
            }}
            onCell={act}
          />
          <div role="status" className={styles.notes}>
            {missing.length > 0 && <p className={styles.note}>{t.edit.patternChanged(missing.length)}</p>}
            {isSilent(edit) && <p className={styles.note}>{t.edit.silent}</p>}
          </div>
        </div>
        <aside className={styles.side} aria-label={t.edit.panel}>
          <Slider label={t.sound.listening} value={volume} min={0} max={1} hideValue onChange={onVolume} />
          <SoundPanel mix={edit.mix} rows={rows} solo={solo} onMix={changeMix} onSolo={setSolo}>
            {kits && (
              <KitChoice
                kits={kits}
                value={edit.kit}
                original={file.edit.kit}
                isReady={(id) => checksumOf(id) !== undefined}
                onChange={changeKit}
              />
            )}
          </SoundPanel>
          <KeyPanel playing={playing} onPlaying={changePlaying} />
          <RecordPanel
            playing={playing}
            onPlaying={changePlaying}
            onCalibrate={() => {
              setPass(0)
              player.stop()
              setDialog('calibration')
            }}
          />
        </aside>
      </div>
      {dialog === 'help' && <HelpDialog keys={playing.keys} rows={rows} onClose={() => setDialog(null)} />}
      {dialog === 'calibration' && (
        <CalibrationDialog
          player={player}
          onUse={(delay) => changePlaying({ ...playing, delay })}
          onClose={() => setDialog(null)}
        />
      )}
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
