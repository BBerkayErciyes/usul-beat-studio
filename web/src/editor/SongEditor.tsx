import { memo, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Job, SongEditing } from '../api/beatApi.ts'
import { useMakeEdit } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { firstHook, partNames } from '../song/parts.ts'
import { sectionKind } from '../song/songFile.ts'
import { Choice } from '../studio/Choice.tsx'
import { leaveSong } from '../studio/place.ts'
import { Notice } from '../studio/Notice.tsx'
import { PlayerBar, type Follow } from '../studio/PlayerBar.tsx'
import { Page } from '../studio/Tabs.tsx'
import { useFollow } from '../studio/useFollow.ts'
import { useFrame } from '../studio/useFrame.ts'
import { CellGrid, type Cell, type Content, type Row } from './CellGrid.tsx'
import { changed, draftOf, drafts, forget, redone, undone, unsaved, type Draft } from './draft.ts'
import styles from './Editor.module.css'
import { Outdated, type EditorEngine, type Opened } from './engine.ts'
import { Layers } from './Layers.tsx'
import { PianoRoll } from './PianoRoll.tsx'
import { canEdit, inScale, louder, middleOf, nameOf, put as placed, resized, without, type Chosen } from './roll.ts'
import { useInstrument, type Played } from './useInstrument.tsx'
import { useEngine } from './useEngine.ts'
import { Loops } from './loops.ts'
import { sides, useSounds, type Single } from './useSounds.ts'
import {
  added,
  BAR,
  BASS,
  BEAT,
  canPlay,
  countNotes,
  differing,
  DRUMS,
  edit,
  family,
  inCell,
  laneNotes,
  lanesOf,
  MAX_NOTES,
  newHit,
  notesOf,
  placeText,
  restored,
  rolled,
  sameSong,
  slid,
  STEP,
  stepsOf,
  switched,
  ticksOf,
  with_,
  withEffect,
  withGains,
  type Lane,
  type Note,
  type Part,
  type Scope,
  type Song,
} from './song.ts'

type Props = {
  job: Job
  title: string
  editing: SongEditing
  player: Player
  volume: number
  onVolume: (volume: number) => void
  /** Whether its page is the one that is seen. Out of sight it keeps everything, but makes no sound and hears no key. */
  isSeen: boolean
  /** The part that is chosen on any page. Null before somebody has. */
  chosen: number | null
  onPart: (index: number) => void
  song: {
    /** The bar of the song, as long as there is no other sound, or when the song is what is played. */
    bar: ReactNode
    isOn: boolean
    /** How far into a part the song is. Null while it is somewhere else. */
    shareOf: (part: number) => number | null
    /** A part as it is in the finished song. Null where that is not known. */
    clipOf: (part: number) => Promise<Channels | null>
  }
  /** Goes back from the preview to the song. */
  versions: ReactNode
  follow: Follow
  onSaved: (id: string) => void
}

/**
 * Changes the notes of a finished song. The song itself stays, a changed one is a new song. Out of sight it
 * is not drawn again: its grid has hundreds of buttons, and the other pages would wait for them.
 */
export const SongEditor = memo(Editor, (before, now) => !before.isSeen && !now.isSeen)

function Editor(props: Props) {
  const t = useTexts()
  const [attempt, setAttempt] = useState(0)
  const load = useEngine(props.job, props.editing, attempt)
  // A part that is chosen on another page is opened when this one is seen again.
  const [held, setHeld] = useState(props.chosen)
  if (props.isSeen && held !== props.chosen) setHeld(props.chosen)

  if (load.phase === 'open') return <OpenEditor {...props} chosen={held} engine={load.engine} opened={load.opened} />
  return (
    <>
      <Page tab="edit" current={props.isSeen ? 'edit' : null} className={styles.editor}>
        <h1>{t.edit}</h1>
        {load.phase === 'loading' ? (
          <p role="status">{load.share < 1 ? t.editor.loading(Math.floor(load.share * 100)) : t.editor.starting}</p>
        ) : (
          <Notice message={messageOf(load.error, t)}>
            <button type="button" className="button" onClick={() => setAttempt(attempt + 1)}>
              {t.tryAgain}
            </button>
          </Notice>
        )}
      </Page>
      {props.isSeen && props.song.bar}
    </>
  )
}

/** The pitches of the keys on the computer keyboard, from a C on. */
const LOWEST_KEYS = 24
const HIGHEST_KEYS = 84
/** The C below the middle of what a track plays. */
function lowestOf(part: Part, instrument: string): number {
  const middle = middleOf(part, instrument) ?? (instrument === BASS ? 36 : 66)
  return Math.min(HIGHEST_KEYS, Math.max(LOWEST_KEYS, Math.floor((middle - 5) / 12) * 12))
}
/** Bars of a roll, as far as the part has them. */
const ZOOMS = [1, 2, 4, 8]
/** By the ticks of a step. */
const GRIDS = [BEAT, BEAT / 2, STEP, STEP / 2, BEAT / 3, BEAT / 6, 0]

const isWide = '(min-width: 960px)'
const subscribeWidth = (listener: () => void) => {
  const query = window.matchMedia(isWide)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}
const SPLITS = [4, 6, 8]
type Channels = Float32Array<ArrayBuffer>[]

function OpenEditor(props: Props & { engine: EditorEngine; opened: Opened }) {
  const { job, editing, player, isSeen, chosen, onSaved, engine, opened, follow } = props
  const { isOn: playsSong, clipOf, shareOf } = props.song
  const t = useTexts()
  const e = t.editor
  const [draft, setDraft] = useState<Draft>(() => drafts.get(job.id) ?? draftOf(opened.song))
  const { song } = draft
  const index = chosen !== null && chosen < song.song.parts.length ? chosen : firstHook(song.song.parts)
  const [shownIndex, setShownIndex] = useState(index)
  const [scope, setScope] = useState<Scope>('one')
  const [wanted, setWanted] = useState(DRUMS)
  const rows = opened.layers[index] ?? []
  // A part can lack the layer that was open before.
  const instrument = wanted === BASS || rows.some((row) => canEdit(row) && row.track === wanted) ? wanted : DRUMS
  const isPitched = instrument !== DRUMS
  const [chosenNotes, setChosenNotes] = useState<Chosen>(new Set())
  const [keepsKey, setKeepsKey] = useState(true)
  const [grid, setGrid] = useState(STEP)
  const [zoom, setZoom] = useState<number | null>(null)
  const [bar, setBar] = useState(0)
  const [splits, setSplits] = useState<Readonly<Record<number, number>>>({})
  const [cursor, setCursor] = useState<Cell | null>(null)
  const [low, setLow] = useState(() => lowestOf(song.song.parts[index], instrument))
  /** What is heard: the preview, or until it is made the part as it is in the song. */
  const [heard, setHeard] = useState<{ song: Song; index: number; channels: Channels; isClip: boolean } | null>(null)
  const [loops] = useState(() => new Loops(opened.song))
  const [failure, setFailure] = useState<unknown>(null)
  const wide = useSyncExternalStore(subscribeWidth, () => window.matchMedia(isWide).matches)
  const sent = useRef<Song | null>(null)
  const save = useMakeEdit(editing, (id) => {
    // What was changed while the song was sent is not in it, so it is asked about.
    if (song === sent.current) forget(job.id)
    onSaved(id)
  })

  const part = song.song.parts[index]
  const names = partNames(song.song.parts, t)
  const lanes = lanesOf(song, part)
  const key = `edit:${job.id}:${index}`
  const isPlaying = useSyncExternalStore(player.subscribe, () => player.key?.startsWith(`edit:${job.id}:`) ?? false)
  /** The song can still play from the page before. */
  const isSounding = useSyncExternalStore(player.subscribe, () => player.key !== null)
  const ready = heard?.index === index
  const isCurrent = ready && heard.song === song && !heard.isClip
  const hasChanges = !sameSong(song, opened.song)
  const isBed = rows.some(({ track, layer }) => track === instrument && layer === 'pad')
  const bars = Math.min((isPitched && zoom) || (isBed ? 2 : 1) * (wide ? 2 : 1), part.bars)

  if (shownIndex !== index) {
    setShownIndex(index)
    setBar(0)
    setSplits({})
    setCursor(null)
    setChosenNotes(new Set())
    setLow(lowestOf(part, instrument))
  }

  const hear = useEffectEvent((channels: Channels, isClip: boolean) => {
    // The clip is for a part that has nothing yet. An edit goes on with what was heard before it.
    if (isClip && (heard?.index === index || part !== opened.song.song.parts[index])) return
    setHeard({ song, index, channels, isClip })
    if (player.key?.startsWith(`edit:${job.id}:`)) void player.playLoop(key, channels)
  })
  const takeClip = useEffectEvent(() => clipOf(index))
  // While the song plays, nobody hears the preview, and it would be made again for every part that the song comes to.
  useEffect(() => {
    if (playsSong) return
    let isWanted = true
    async function make() {
      const known = loops.get(song, index)
      const made = known ?? sides(await engine.part(song, index))
      loops.set(song, index, made)
      if (!isWanted) return
      isWanted = false
      hear(made, false)
      setFailure(null)
    }
    make().catch((error: unknown) => {
      if (isWanted && !(error instanceof Outdated)) setFailure(error)
    })
    takeClip().then(
      (clip) => {
        if (isWanted && clip) hear(clip, true)
      },
      // The preview comes all the same.
      () => {},
    )
    return () => {
      isWanted = false
    }
  }, [engine, loops, song, index, playsSong])

  // The engine can start again without a loss, and whoever opens another song is asked.
  useEffect(() => {
    if (draft.past.length > 0 || draft.future.length > 0) drafts.set(job.id, draft)
    if (hasChanges) unsaved.add(job.id)
    else unsaved.delete(job.id)
  }, [draft, hasChanges, job.id])
  useEffect(() => {
    if (!hasChanges) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasChanges])
  useEffect(() => {
    if (!isSeen) return
    return () => {
      if (player.key?.startsWith('edit:')) player.stop()
    }
  }, [player, isSeen])

  const singles: Single[] =
    isPitched
      ? [...new Set(notesOf(part, instrument).map((note) => note[2]))].map((pitch) => ({ track: instrument, lane: '', pitch }))
      : lanes.map(({ track, lane }) => ({ track, lane, pitch: 0 }))
  const sound = useSounds(engine, player, index, singles, isCurrent)

  function toggle() {
    if (isSounding) player.stop()
    else if (ready) player.playLoop(key, heard.channels).catch(setFailure)
  }

  /** `next` gets the notes as they are at that moment, because keys can be faster than the page. */
  function change(track: string, next: (notes: readonly Note[], part: Part) => readonly Note[] | null, gesture: string | null = null) {
    setDraft((now) => {
      const at = now.song.song.parts[index]
      const notes = next(notesOf(at, track), at)
      return notes ? changed(now, edit(now.song, index, track, notes, scope), gesture) : now
    })
  }

  function put(track: string, note: Note, gesture: string | null = null) {
    change(track, (notes) => (note[4] === '' ? placed(track, notes, note) : added(notes, note)), gesture)
  }

  const instrumentKeys = useInstrument({
    player,
    isOn: isSeen,
    playing: isPlaying && player.key === key,
    part,
    lanes,
    instrument,
    low,
    toKey: (pitch) => (keepsKey ? inScale(opened.scale, pitch) : pitch),
    msPerTick: 60_000 / song.beat.bpm / BEAT,
    onOctave: (by) => setLow((now) => Math.min(HIGHEST_KEYS, Math.max(LOWEST_KEYS, now + by))),
    onSound: (played: Played) => sound(played),
    onNote: put,
    onUndo: () => setDraft(undone),
    onRedo: () => setDraft(redone),
  })

  /** How far into this part the music is, the preview or the song. */
  const place = () => (player.key === key ? player.position() : shareOf(index))
  useFollow(
    follow.isOn && isSeen && part.bars > bars,
    () => {
      const at = place()
      return at === null || at >= 1 ? null : Math.floor((at * part.bars) / bars) * bars
    },
    setBar,
  )

  /** In all parts, where the loop of this one is. */
  function position(): number | null {
    const inPart = player.key === key ? player.position() : null
    if (inPart === null) return null
    const before = song.song.parts.slice(0, index).reduce((sum, each) => sum + each.bars, 0)
    return (before + inPart * part.bars) / song.song.parts.reduce((sum, each) => sum + each.bars, 0)
  }

  function open(next: string) {
    setWanted(next)
    setCursor(null)
    setChosenNotes(new Set())
    setLow(lowestOf(part, next))
    setBar(0)
  }

  async function finished(): Promise<Song> {
    if (sameSong(song, opened.generated)) return opened.generated
    return withGains(song, ...(await engine.gains()))
  }
  function saveSong() {
    // The lyrics do not go along, so they are asked about before it is made.
    leaveSong(() => {
      player.stop()
      sent.current = song
      save.mutate({ id: job.id, song: finished, key: crypto.randomUUID() })
    }, true)
  }

  const tracks = isPitched ? [instrument] : [...new Set(lanes.map(({ track }) => track))]
  const others = scope === 'every' ? [...new Set(tracks.flatMap((track) => differing(song, index, track)))] : []
  const back = tracks.reduce((now, track) => restored(now, opened.generated, index, track, scope), song)
  const problem = failure ?? save.error
  const hint = !canPlay(song) ? e.silent : countNotes(song) > MAX_NOTES ? e.tooMany : null
  const view = {
    from: bar,
    bars,
    total: ticksOf(part),
    onMove: (to: number) => setBar(Math.min(part.bars - bars, Math.max(0, to))),
    onCursor: setCursor,
  }

  return (
    <>
      <Page tab="edit" current={isSeen ? 'edit' : null} className={styles.editor}>
        <header className={styles.head}>
          <h1>{names[index]}</h1>
          {names.length > 1 && <p>{t.choosePart}</p>}
        </header>

        <div className={styles.tools}>
          {family(song, index).length > 1 && (
            <Choice<Scope>
              label={e.scope}
              value={scope}
              options={[
                ['one', e.one],
                ['every', e.every(t.sectionNames[sectionKind(part.name)] ?? part.name)],
              ]}
              onChange={setScope}
            />
          )}
          <div className={styles.group}>
            <button type="button" className="button" disabled={draft.past.length === 0} onClick={() => setDraft(undone)}>
              {e.undo}
            </button>
            <button type="button" className="button" disabled={draft.future.length === 0} onClick={() => setDraft(redone)}>
              {e.redo}
            </button>
          </div>
          <button
            type="button"
            className={`button button-strong ${styles.save}`}
            disabled={!hasChanges || hint !== null || save.isPending}
            onClick={saveSong}
          >
            {save.isPending ? e.saving : e.save}
          </button>
        </div>
        {hint && <p>{hint}</p>}
        {problem ? <Notice message={messageOf(problem, t)} /> : null}
        {playsSong && hasChanges && <p>{e.songIsOld}</p>}
        {others.length > 0 && <p>{e.different(others.map((at) => names[at]).join(', '))}</p>}

        <div className={styles.work}>
        <Layers
          part={part}
          generated={opened.generated.song.parts[index]}
          rows={rows}
          current={instrument}
          onOpen={open}
          onSwitch={(track, isOn) => setDraft((now) => changed(now, switched(now.song, opened.song, opened.generated, index, track, isOn, scope)))}
          onEffect={(effect, isOn) => setDraft((now) => changed(now, withEffect(now.song, opened.generated, index, effect, isOn, scope)))}
        />
        <div className={styles.sheets}>
        <Bars part={part} from={bar} shown={bars} place={place} onChange={view.onMove} tracks={tracks} />

        {isPitched ? (
          <>
            <RollTools
              part={part}
              track={instrument}
              chosen={chosenNotes}
              onChosen={setChosenNotes}
              change={change}
              grid={grid}
              onGrid={setGrid}
              bars={bars}
              onBars={(next) => {
                setZoom(next)
                setBar(Math.floor(bar / next) * next)
              }}
              keepsKey={keepsKey}
              onKeepsKey={setKeepsKey}
            />
            <PianoRoll
              key={`${index}:${instrument}`}
              part={part}
              track={instrument}
              label={e.notesOf}
              scale={opened.scale}
              keepsKey={keepsKey}
              grid={grid}
              {...view}
              chosen={chosenNotes}
              onChosen={setChosenNotes}
              sound={isSounding ? null : (pitch) => sound({ track: instrument, lane: '', pitch })}
              change={(next, gesture) => change(instrument, next, gesture)}
            >
              <Playhead place={place} part={part} from={bar} bars={bars} />
            </PianoRoll>
          </>
        ) : (
          <DrumGrid
            part={part}
            lanes={lanes}
            splits={splits}
            onSplit={(beat) =>
              setSplits({ ...splits, [beat]: SPLITS[(SPLITS.indexOf(splits[beat] ?? 4) + 1) % SPLITS.length] })
            }
            view={view}
            sound={isSounding ? null : sound}
            change={change}
          >
            <Playhead place={place} part={part} from={bar} bars={bars} />
          </DrumGrid>
        )}

        {!isPitched &&
          cursor?.row === 'closed_hat' && (
            <div className={styles.rolls} role="group" aria-label={e.rolls}>
              <span>{e.rolls}</span>
              {opened.rolls.map((roll, at) => (
                <button
                  key={at}
                  type="button"
                  aria-label={e.roll(roll.length, stepsOf(roll))}
                  title={e.roll(roll.length, stepsOf(roll))}
                  onClick={() => change('hats', (_, now) => rolled(now, cursor.tick, roll))}
                >
                  <svg viewBox={`0 0 ${stepsOf(roll) * STEP} 100`} preserveAspectRatio="none" aria-hidden="true">
                    {roll.map(([tick, , velocity]) => (
                      <rect key={tick} x={tick} y={100 - velocity * 0.75} width={12} height={velocity * 0.75} />
                    ))}
                  </svg>
                </button>
              ))}
            </div>
          )}

        </div>
        </div>
        <div className={styles.tools}>
          <button type="button" className="button" disabled={back === song} onClick={() => setDraft((now) => changed(now, back))}>
            {isPitched ? e.backLayer : e.backDrums}
          </button>
          <button
            type="button"
            className="button"
            disabled={sameSong(song, opened.generated)}
            onClick={() => setDraft((now) => changed(now, opened.generated))}
          >
            {e.backAll}
          </button>
        </div>
        <p className="small-print">{isPitched && `${e.rollHint} `}{e.hint}</p>
        {instrumentKeys}
      </Page>

      {isSeen && playsSong && props.song.bar}
      {isSeen && !playsSong && (
        <PlayerBar
          title={props.title}
          volume={props.volume}
          onVolume={props.onVolume}
          state={isSounding ? 'playing' : 'stopped'}
          ready={ready}
          onToggle={toggle}
          parts={song.song.parts.map((each, at) => ({
            name: names[at],
            label: names[at],
            kind: sectionKind(each.name),
            bars: each.bars,
          }))}
          chosen={index}
          onPart={props.onPart}
          position={position}
          follow={follow}
        >
          {props.versions}
          <span role="status">{!ready ? e.preparing : heard.isClip && heard.song === song ? e.fromSong : isCurrent ? e.preview(names[index]) : e.rendering}</span>
        </PlayerBar>
      )}
    </>
  )
}

/** How far into the part the music is, asked again for every frame. */
type Place = () => number | null

function Playhead({ place, part, from, bars }: { place: Place; part: Part; from: number; bars: number }) {
  const line = useRef<HTMLDivElement>(null)
  useFrame(() => {
    const position = place()
    const at = position === null ? -1 : (position * part.bars - from) / bars
    if (!line.current) return
    line.current.hidden = at < 0 || at >= 1
    line.current.style.setProperty('--at', String(at))
  })
  return <div ref={line} className={styles.playhead} aria-hidden="true" hidden />
}

type BarsProps = { part: Part; from: number; shown: number; place: Place; onChange: (bar: number) => void; tracks: readonly string[] }

/** All bars of the part, small. A click shows them in the grid. */
function Bars({ part, from, shown, place, onChange, tracks }: BarsProps) {
  const e = useTexts().editor
  const line = useRef<HTMLDivElement>(null)
  const pitches = tracks.flatMap((track) => notesOf(part, track).map((note) => note[2]))
  const [lowest, highest] = [Math.min(...pitches), Math.max(...pitches)]
  const yOf = (pitch: number) => (highest === lowest ? 44 : 88 - ((pitch - lowest) / (highest - lowest)) * 88)
  useFrame(() => {
    const position = place()
    if (!line.current) return
    line.current.hidden = position === null || position >= 1
    line.current.style.left = `${(position ?? 0) * 100}%`
  })
  return (
    <div className={styles.bars} role="group" aria-label={e.bars}>
      {Array.from({ length: part.bars }, (_, bar) => (
        <button
          key={bar}
          type="button"
          aria-pressed={bar >= from && bar < from + shown}
          aria-label={e.bar(bar + 1)}
          onClick={() => onChange(Math.floor(bar / shown) * shown)}
        >
          <span aria-hidden="true">{bar + 1}</span>
          <svg viewBox={`0 0 ${BAR} 100`} preserveAspectRatio="none" aria-hidden="true">
            {tracks.flatMap((track) =>
              notesOf(part, track)
                .filter(([tick]) => Math.floor(tick / BAR) === bar)
                .map(([tick, length, pitch, velocity, lane], index) =>
                  lane === '' ? (
                    <rect key={index} x={tick % BAR} y={yOf(pitch)} width={Math.max(40, length)} height={12} />
                  ) : (
                    <rect key={index} x={tick % BAR} y={100 - velocity * 0.7} width={16} height={velocity * 0.7} />
                  ),
                ),
            )}
          </svg>
        </button>
      ))}
      <div ref={line} className={styles.position} aria-hidden="true" hidden />
    </div>
  )
}

type Change = (track: string, next: (notes: readonly Note[], part: Part) => readonly Note[] | null, gesture?: string | null) => void
type View = { from: number; bars: number; total: number; onMove: (bar: number) => void; onCursor: (cell: Cell) => void }
type GridProps = { part: Part; view: View; sound: ((single: Single) => void) | null; change: Change; children: ReactNode }

const loudest = (notes: readonly Note[]) => Math.max(...notes.map((note) => note[3]))

function DrumGrid({ part, lanes, splits, onSplit, view, sound, change, children }: GridProps & { lanes: Lane[]; splits: Readonly<Record<number, number>>; onSplit: (beat: number) => void }) {
  const t = useTexts()
  const e = t.editor
  const rows = lanes.map(({ lane }): Row => ({ id: lane, label: e.lanes[lane] ?? lane }))
  const laneOf = (cell: Cell) => lanes.find(({ lane }) => lane === cell.row)!
  const hitsIn = (now: Part, cell: Cell) => inCell(now, laneOf(cell).track, laneNotes(now, laneOf(cell)), cell.tick, cell.width)
  const contentOf = (cell: Cell): Content => {
    const hits = hitsIn(part, cell)
    return hits.length > 0 ? { velocity: loudest(hits), text: String(hits.length) } : null
  }
  const remove = (cell: Cell) =>
    change(laneOf(cell).track, (notes, now) => {
      const gone = new Set(hitsIn(now, cell))
      return notes.filter((note) => !gone.has(note))
    })
  return (
    <CellGrid
      {...view}
      label={e.drums}
      rows={rows}
      splits={splits}
      onSplit={onSplit}
      splitText={(beat, cells) => e.split(Math.floor(beat / 4) + 1, (beat % 4) + 1, e.splits[cells])}
      cellText={(row, tick, content) => e.cell(row.label, placeText(tick), content && content.velocity)}
      contentOf={contentOf}
      onToggle={(cell) => {
        const lane = laneOf(cell)
        if (contentOf(cell)) return remove(cell)
        sound?.({ ...lane, pitch: 0 })
        change(lane.track, (notes, now) => added(notes, newHit(now, lane, cell.tick)))
      }}
      onRemove={remove}
      onVelocity={(cell, velocity, gesture) =>
        change(
          laneOf(cell).track,
          (notes, now) => {
            const hits = new Set(hitsIn(now, cell))
            if (hits.size === 0) return null
            const by = velocity - loudest([...hits])
            return notes.map((note) =>
              hits.has(note) ? with_(note, { velocity: Math.round(Math.min(127, Math.max(1, note[3] + by))) }) : note,
            )
          },
          gesture,
        )
      }
      marks={(row, start, ticks) =>
        laneNotes(part, lanes.find(({ lane }) => lane === row.id)!)
          .filter(([tick]) => tick >= start && tick < start + ticks)
          .map(([tick, , , velocity]) => (
            <i
              key={tick}
              className={styles.hit}
              style={{ left: `${((tick - start) / ticks) * 100}%`, height: `${(velocity / 127) * 86}%` }}
            />
          ))
      }
    >
      {children}
    </CellGrid>
  )
}

type RollToolsProps = {
  part: Part
  track: string
  chosen: Chosen
  onChosen: (chosen: Chosen) => void
  change: Change
  grid: number
  onGrid: (grid: number) => void
  bars: number
  onBars: (bars: number) => void
  keepsKey: boolean
  onKeepsKey: (keepsKey: boolean) => void
}

/** The settings of the roll, and what can be done with the chosen notes. */
function RollTools({ part, track, chosen, onChosen, change, grid, onGrid, bars, onBars, keepsKey, onKeepsKey }: RollToolsProps) {
  const e = useTexts().editor
  const notes = notesOf(part, track)
  const group = notes.filter((note) => chosen.has(nameOf(note)))
  const [first] = group
  const isOne = group.length === 1
  const length = (by: number) => () => {
    const result = resized(part, track, notes, chosen, first, by * (grid || STEP), grid)
    onChosen(result.chosen)
    change(track, () => result.notes)
  }
  return (
    <div className={`${styles.tools} ${styles.rollTools}`}>
      <label className={styles.field}>
        <input type="checkbox" checked={keepsKey} onChange={(event) => onKeepsKey(event.target.checked)} />
        {e.keepsKey}
      </label>
      <label className={styles.field}>
        {e.grid}
        <select value={grid} onChange={(event) => onGrid(Number(event.target.value))}>
          {GRIDS.map((each) => (
            <option key={each} value={each}>
              {e.grids[each]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        {e.zoom}
        <select value={bars} onChange={(event) => onBars(Number(event.target.value))}>
          {[...new Set([...ZOOMS.filter((each) => each < part.bars), Math.min(part.bars, 8)])].map((each) => (
            <option key={each} value={each}>
              {each}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.group}>
        <label className={styles.field}>
          {e.velocity}
          <input
            type="range"
            min={1}
            max={127}
            disabled={!first}
            value={first ? loudest(group) : 100}
            onChange={(event) => change(track, (all) => louder(all, chosen, event.target.valueAsNumber), `velocity ${[...chosen].join()}`)}
          />
        </label>
        <button type="button" className="button" disabled={!first} onClick={length(-1)}>
          {e.shorter}
        </button>
        <button type="button" className="button" disabled={!first} onClick={length(1)}>
          {e.longer}
        </button>
        {track === BASS && (
          <button
            type="button"
            className={isOne && first[5] ? 'button button-strong' : 'button'}
            aria-pressed={isOne && first[5]}
            disabled={!isOne || slid(notes, first[0]) === null}
            onClick={() => change(BASS, (all) => slid(all, first[0]))}
          >
            {e.slide}
          </button>
        )}
        <button type="button" className="button" disabled={!first} onClick={() => change(track, (all) => without(all, chosen))}>
          {e.remove}
        </button>
      </div>
    </div>
  )
}
