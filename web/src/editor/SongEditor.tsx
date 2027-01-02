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
  edit,
  family,
  inCell,
  laneNotes,
  lanesOf,
  MAX_NOTES,
  newBass,
  newHit,
  notesOf,
  restored,
  rolled,
  sameNotes,
  slid,
  STEP,
  stepsOf,
  ticksOf,
  with_,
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
 * Changes the drums and the 808 of a finished song. The song itself stays, a changed one is a new song. Out of sight it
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

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const pitchName = (pitch: number) => `${NOTES[pitch % 12]}${Math.floor(pitch / 12) - 1}`
const LOWEST = 24
const HIGHEST = 60
const RANGE = 24
/** Two octaves from a C on, with as many of the notes as possible. */
function lowestOf(part: Part): number {
  const pitches = notesOf(part, BASS).map((note) => note[2])
  const inside = (low: number) => pitches.filter((pitch) => pitch >= low && pitch <= low + RANGE).length
  return [24, 36].reduce((best, low) => (inside(low) > inside(best) ? low : best), LOWEST)
}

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
  const [instrument, setInstrument] = useState<'drums' | typeof BASS>('drums')
  const [bar, setBar] = useState(0)
  const [splits, setSplits] = useState<Readonly<Record<number, number>>>({})
  const [cursor, setCursor] = useState<Cell | null>(null)
  const [low, setLow] = useState(() => lowestOf(song.song.parts[index]))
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
  const hasChanges = !sameNotes(song, opened.song)
  const bars = Math.min(wide ? 2 : 1, part.bars)

  if (shownIndex !== index) {
    setShownIndex(index)
    setBar(0)
    setSplits({})
    setCursor(null)
    setLow(lowestOf(part))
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
    instrument === BASS
      ? [...new Set(notesOf(part, BASS).map((note) => note[2]))].map((pitch) => ({ track: BASS, lane: '', pitch }))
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
    change(track, (notes) => added(notes, note), gesture)
  }

  const instrumentKeys = useInstrument({
    player,
    isOn: isSeen,
    playing: isPlaying && player.key === key,
    part,
    lanes,
    instrument,
    low,
    msPerTick: 60_000 / song.beat.bpm / BEAT,
    onOctave: (by) => setLow((now) => Math.min(HIGHEST - RANGE, Math.max(LOWEST, now + by))),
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

  async function finished(): Promise<Song> {
    if (sameNotes(song, opened.generated)) return opened.generated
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

  const tracks = instrument === BASS ? [BASS] : [...new Set(lanes.map(({ track }) => track))]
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
          <Choice<'drums' | typeof BASS>
            label={e.instrument}
            value={instrument}
            options={[
              ['drums', e.drums],
              [BASS, '808'],
            ]}
            onChange={(next) => {
              setInstrument(next)
              setCursor(null)
            }}
          />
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

        <Bars part={part} from={bar} shown={bars} place={place} onChange={view.onMove} tracks={tracks} />

        {instrument === BASS ? (
          <div className={styles.bass}>
            <BassGrid part={part} low={low} scale={opened.scale} view={view} sound={isSounding ? null : sound} change={change}>
              <Playhead place={place} part={part} from={bar} bars={bars} />
            </BassGrid>
          </div>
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

        {instrument === BASS ? (
          <BassTools part={part} cursor={cursor} low={low} onLow={setLow} change={change} />
        ) : (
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
          )
        )}

        <div className={styles.tools}>
          <button type="button" className="button" disabled={back === song} onClick={() => setDraft((now) => changed(now, back))}>
            {instrument === BASS ? e.backBass : e.backDrums}
          </button>
          <button
            type="button"
            className="button"
            disabled={sameNotes(song, opened.generated)}
            onClick={() => setDraft((now) => changed(now, opened.generated))}
          >
            {e.backAll}
          </button>
        </div>
        <p className="small-print">{e.hint}</p>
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
                .map(([tick, , , velocity, lane]) => (
                  <rect key={`${lane}${tick}`} x={tick % BAR} y={100 - velocity * 0.7} width={16} height={velocity * 0.7} />
                )),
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

/** Bar, beat and 16th, all from 1 on. */
const placeText = (tick: number) =>
  [Math.floor(tick / BAR), Math.floor((tick % BAR) / BEAT), Math.round(((tick % BEAT) / STEP) * 100) / 100]
    .map((number) => number + 1)
    .join(', ')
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

function BassGrid({ part, low, scale, view, sound, change, children }: GridProps & { low: number; scale: readonly number[] }) {
  const t = useTexts()
  const e = t.editor
  const notes = notesOf(part, BASS)
  const rows = Array.from({ length: RANGE + 1 }, (_, index): Row => {
    const pitch = low + RANGE - index
    return { id: String(pitch), label: pitchName(pitch), isMarked: !scale.includes(pitch % 12) }
  })
  const noteIn = (now: Part, cell: Cell) =>
    inCell(now, BASS, notesOf(now, BASS), cell.tick, cell.width).find((note) => String(note[2]) === cell.row)
  const contentOf = (cell: Cell): Content => {
    const note = noteIn(part, cell)
    return note ? { velocity: note[3], text: '' } : null
  }
  const remove = (cell: Cell) =>
    change(BASS, (all, now) => {
      const gone = noteIn(now, cell)
      return gone ? all.filter((note) => note !== gone) : null
    })
  const lengthen = (cell: Cell, steps: number) =>
    change(BASS, (all, now) => {
      const chosen = noteIn(now, cell)
      return chosen ? withLength(all, chosen, chosen[1] + steps * STEP) : null
    })
  return (
    <CellGrid
      {...view}
      label="808"
      rows={rows}
      splits={{}}
      splitText={() => ''}
      cellText={(row, tick, content) =>
        e.cell(row.isMarked ? `${row.label}, ${e.outside}` : row.label, placeText(tick), content && content.velocity)
      }
      contentOf={contentOf}
      onToggle={(cell) => {
        if (contentOf(cell)) return remove(cell)
        const pitch = Number(cell.row)
        sound?.({ track: BASS, lane: '', pitch })
        change(BASS, (all, now) => {
          // One note at a time: another pitch in the same step gives way.
          const gone = new Set(inCell(now, BASS, all, cell.tick, cell.width))
          return added(all.filter((note) => !gone.has(note)), newBass(now, cell.tick, pitch))
        })
      }}
      onRemove={remove}
      onLength={lengthen}
      onVelocity={(cell, velocity, gesture) =>
        change(
          BASS,
          (all, now) => {
            const chosen = noteIn(now, cell)
            const next = Math.round(Math.min(127, Math.max(1, velocity)))
            return chosen ? all.map((note) => (note === chosen ? with_(note, { velocity: next }) : note)) : null
          },
          gesture,
        )
      }
      marks={(row, start, ticks) =>
        notes
          .filter((note) => String(note[2]) === row.id && note[0] < start + ticks && note[0] + note[1] > start)
          .map((note) => {
            const from = Math.max(note[0], start)
            const to = Math.min(note[0] + note[1], start + ticks)
            return (
              <i
                key={note[0]}
                className={styles.note}
                data-slide={note[5]}
                style={{
                  left: `${((from - start) / ticks) * 100}%`,
                  width: `${((to - from) / ticks) * 100}%`,
                  opacity: 0.45 + (note[3] / 127) * 0.55,
                }}
              >
                {to === note[0] + note[1] && (
                  <LengthHandle
                    ticks={ticks}
                    onDrag={(by, gesture) =>
                      change(
                        BASS,
                        (all) => {
                          const chosen = all.find((each) => each[0] === note[0])
                          return chosen ? withLength(all, chosen, Math.round((note[1] + by) / 60) * 60) : null
                        },
                        gesture,
                      )
                    }
                  />
                )}
              </i>
            )
          })
      }
    >
      {children}
    </CellGrid>
  )
}

/** A longer note stops at the next one, and a shorter one lets go of the slide that starts at its end. */
function withLength(notes: readonly Note[], chosen: Note, length: number): Note[] {
  const next = Math.min(...notes.map((note) => note[0]).filter((tick) => tick > chosen[0]))
  const longest = Math.max(chosen[1], Math.min(next - chosen[0], 4 * BAR))
  return notes.map((note) => (note === chosen ? with_(note, { length: Math.min(longest, Math.max(60, length)) }) : note))
}

function LengthHandle({ ticks, onDrag }: { ticks: number; onDrag: (by: number, gesture: string) => void }) {
  const held = useRef<{ x: number; perPixel: number; name: string; drag: typeof onDrag } | null>(null)
  return (
    <b
      className={styles.handle}
      onPointerDown={(event) => {
        const row = event.currentTarget.parentElement?.parentElement
        if (!row) return
        event.currentTarget.setPointerCapture(event.pointerId)
        // The length at the start of the drag is the one that counts.
        held.current = { x: event.clientX, perPixel: ticks / row.clientWidth, name: crypto.randomUUID(), drag: onDrag }
      }}
      onPointerMove={(event) => {
        const { current } = held
        if (current) current.drag((event.clientX - current.x) * current.perPixel, current.name)
      }}
      onPointerUp={() => (held.current = null)}
      onPointerCancel={() => (held.current = null)}
    />
  )
}

/** What can be done with the 808 note under the cursor. */
function BassTools({ part, cursor, low, onLow, change }: { part: Part; cursor: Cell | null; low: number; onLow: (low: number) => void; change: Change }) {
  const e = useTexts().editor
  const notes = notesOf(part, BASS)
  const chosen = cursor && inCell(part, BASS, notes, cursor.tick, cursor.width).find((note) => String(note[2]) === cursor.row)
  const isHidden = notes.some((note) => note[2] < low || note[2] > low + RANGE)
  const length = (steps: number) => () => change(BASS, (all) => chosen ? withLength(all, chosen, chosen[1] + steps * STEP) : null)
  return (
    <div className={styles.tools}>
      <div className={styles.group}>
        <button type="button" className="button" disabled={low <= LOWEST} onClick={() => onLow(low - 12)}>
          {e.lower}
        </button>
        <button type="button" className="button" disabled={low >= HIGHEST - RANGE} onClick={() => onLow(low + 12)}>
          {e.higher}
        </button>
      </div>
      <div className={styles.group}>
        <button type="button" className="button" disabled={!chosen} onClick={length(-1)}>
          {e.shorter}
        </button>
        <button type="button" className="button" disabled={!chosen} onClick={length(1)}>
          {e.longer}
        </button>
        <button
          type="button"
          className={chosen?.[5] ? 'button button-strong' : 'button'}
          aria-pressed={chosen?.[5] ?? false}
          disabled={!chosen || slid(notes, chosen[0]) === null}
          onClick={() => change(BASS, (all) => (chosen ? slid(all, chosen[0]) : null))}
        >
          {e.slide}
        </button>
      </div>
      {isHidden && <p>{e.hidden}</p>}
    </div>
  )
}

