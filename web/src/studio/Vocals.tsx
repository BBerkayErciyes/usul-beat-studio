import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fileName, type Job } from '../api/beatApi.ts'
import { channelsOf, type Player } from '../audio/player.ts'
import { SAMPLE_RATE } from '../audio/rate.ts'
import { record, RecordError } from '../audio/recorder.ts'
import { cutSeconds, encodeWav, GAIN_DB, levelled, MAX_SECONDS, mixDown, secondsOf, type Vocal } from '../audio/vocal.ts'
import { vocalStore } from '../audio/vocalStore.ts'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { clockTime, sectionKind, type Section } from '../song/songFile.ts'
import { Notice } from './Notice.tsx'
import styles from './Vocals.module.css'

type Props = {
  job: Job
  /** The file that plays, and its name in the player. */
  sound: { key: string; data: ArrayBuffer; loop: boolean }
  sections: readonly Section[]
  player: Player
  onRecording: (started: boolean) => void
}
type Phase = 'loading' | 'ready' | 'starting' | 'recording' | 'working'
type Problem = { title: string; text: string }

/** A beat with the same notes in time keeps its voice, whatever its sounds are. An edited song has its own. */
const placeOf = ({ id, parentId, styleId, seed, bpm, key, length }: Job, loop: boolean) =>
  [...(parentId ? [id] : []), styleId, seed, bpm, key, length, loop ? 'loop' : 'song'].join(':')

/** 44 bytes of header, then two channels of 24 bit. */
const secondsOfFile = (data: ArrayBuffer) => (data.byteLength - 44) / 6 / SAMPLE_RATE

/** A voice over the beat. It stays in this browser. */
export function Vocals({ job, sound, sections, player, onRecording }: Props) {
  const t = useTexts()
  const place = placeOf(job, sound.loop)
  const [phase, setPhase] = useState<Phase>('loading')
  const [vocal, setVocal] = useState<Vocal | null>(null)
  const [from, setFrom] = useState(0)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const recording = useRef<{ finish: () => void } | null>(null)
  /** False once the page shows something else. */
  const isHere = useRef(true)
  const { key } = sound
  const isOn = useSyncExternalStore(player.subscribe, () => player.key === key)
  const unsaved = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)

  useEffect(() => {
    let wanted = true
    vocalStore
      .load(place)
      .catch(() => undefined)
      .then((kept) => {
        if (!wanted) return
        setVocal(kept ?? null)
        setPhase('ready')
      })
    return () => {
      wanted = false
    }
  }, [place])

  useEffect(() => {
    player.setVocal(key, vocal)
    return () => player.setVocal(key, null)
  }, [player, key, vocal])

  // The song has ended, or somebody has stopped it.
  useEffect(() => {
    if (!isOn) recording.current?.finish()
  }, [isOn])
  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
      recording.current?.finish()
      unsaved.current?.save()
    }
  }, [])

  function keep(next: Vocal) {
    setVocal(next)
    // A voice has many megabytes, so the steps of a slider are not all written.
    if (unsaved.current) clearTimeout(unsaved.current.timer)
    const save = () => {
      if (unsaved.current) clearTimeout(unsaved.current.timer)
      unsaved.current = null
      vocalStore.save(place, next).catch(() => setProblem(t.vocalNotKept))
    }
    unsaved.current = { timer: setTimeout(save, 300), save }
  }

  function add(name: string, channels: Parameters<typeof levelled>[0], offset: number) {
    const same = levelled(channels)
    if (!same) setProblem(t.vocalProblems.silent)
    else {
      keep({ name, channels: same, gainDb: 0, offset: Math.round(offset * 1000) / 1000 })
      // A take cannot be sung again the same way, so it does not wait.
      unsaved.current?.save()
    }
  }

  function fail(error: unknown) {
    setProblem(error instanceof RecordError ? t.vocalProblems[error.problem] : messageOf(error, t))
  }

  async function start() {
    setProblem(null)
    setPhase('starting')
    // From now on: the browser can ask for the microphone for a long time.
    onRecording(true)
    player.stop()
    const giveUp = () => {
      onRecording(false)
      setPhase('ready')
    }
    try {
      const running = await record(await player.context())
      try {
        if (isHere.current) await player.play(key, sound.data, from / secondsOfFile(sound.data), sound.loop)
      } catch (error) {
        running.cancel()
        throw error
      }
      const heard = isHere.current ? player.heard() : null
      if (!heard) {
        // Left or stopped while it was starting.
        running.cancel()
        giveUp()
        return
      }
      const limit = setTimeout(() => player.stop(), MAX_SECONDS * 1000)
      recording.current = {
        finish: () => {
          recording.current = null
          onRecording(false)
          clearTimeout(limit)
          running
            .stop()
            .then((take) => add(t.recordingName, [take.samples], heard(take.startedAt) - take.delay))
            .catch(fail)
            .finally(() => setPhase('ready'))
        },
      }
      setPhase('recording')
    } catch (error) {
      fail(error)
      giveUp()
    }
  }

  async function openFile(file: File | undefined) {
    if (!file) return
    setProblem(null)
    setPhase('working')
    try {
      const context = await player.context()
      const buffer = await context.decodeAudioData(await file.arrayBuffer()).catch(() => null)
      if (!buffer) setProblem(t.vocalProblems.unreadable)
      else if (buffer.duration > MAX_SECONDS) setProblem(t.vocalProblems.long)
      else add(file.name, channelsOf(buffer).slice(0, 2).map((channel) => channel.slice()), 0)
    } catch (error) {
      fail(error)
    }
    setPhase('ready')
  }

  async function exportMix() {
    if (!vocal) return
    setProblem(null)
    setPhase('working')
    try {
      const file = encodeWav(mixDown(await player.samples(key, sound.data), vocal, sound.loop))
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = fileName(job, sound.loop ? 'loop' : 'wav').replace(/(-loop)*\.wav$/, '$1-vocals.wav')
      link.click()
      // The browser has to have read it before.
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    } catch (error) {
      fail(error)
    }
    setPhase('ready')
  }

  function remove() {
    setAsking(false)
    setVocal(null)
    if (unsaved.current) clearTimeout(unsaved.current.timer)
    unsaved.current = null
    vocalStore.remove(place).catch(() => setProblem(t.vocalNotRemoved))
  }

  const cut = vocal && !sound.loop ? cutSeconds(vocal, secondsOfFile(sound.data)) : 0
  return (
    <section className={styles.vocals} aria-labelledby="vocals">
      <h2 id="vocals">{t.vocals}</h2>
      {problem && <Notice message={problem} />}

      {phase === 'recording' && (
        <div className={styles.row}>
          <button type="button" className="button" onClick={() => player.stop()}>
            {t.stopRecording}
          </button>
          <p role="status" className={styles.live}>
            {t.recording}
          </p>
        </div>
      )}

      {!vocal && phase !== 'recording' && (
        <>
          <p className={styles.hint}>{t.vocalsHint}</p>
          <div className={styles.row}>
            {sections.length > 1 && (
              <label className={styles.from}>
                {t.recordFrom}
                <select value={from} onChange={(event) => setFrom(Number(event.target.value))}>
                  {sections.map((section) => (
                    <option key={section.start} value={section.start}>
                      {clockTime(section.start)} {t.sectionNames[sectionKind(section.name)] ?? section.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className="button" disabled={phase !== 'ready'} onClick={start}>
              {t.record}
            </button>
            <label className={styles.file} data-disabled={phase !== 'ready'}>
              <input
                type="file"
                className="visually-hidden"
                accept="audio/*"
                disabled={phase !== 'ready'}
                onChange={(event) => {
                  void openFile(event.target.files?.[0])
                  event.target.value = ''
                }}
              />
              <span className="button">{t.openVocal}</span>
            </label>
          </div>
        </>
      )}

      {vocal && (
        <>
          <p>
            <strong>{vocal.name}</strong>, {clockTime(secondsOf(vocal))}
          </p>
          <div className={styles.row}>
            <label className={styles.field}>
              {t.vocalVolume(vocal.gainDb)}
              <input
                type="range"
                {...GAIN_DB}
                step={1}
                value={vocal.gainDb}
                onChange={(event) => keep({ ...vocal, gainDb: Number(event.target.value) })}
              />
            </label>
            <Offset value={vocal.offset} onChange={(offset) => keep({ ...vocal, offset })} />
          </div>
          <p className={styles.hint}>{t.vocalStartHint}</p>
          {cut > 0.05 && <p>{t.vocalCut(cut.toFixed(1))}</p>}
          <div className={styles.row}>
            <button type="button" className="button" disabled={phase !== 'ready'} onClick={exportMix}>
              {phase === 'working' ? t.exporting : t.exportMix}
            </button>
            {!asking && (
              <button type="button" className="link" onClick={() => setAsking(true)}>
                {t.removeVocal}
              </button>
            )}
            {asking && (
              <div className={styles.row} role="group" aria-label={t.removeVocalQuestion}>
                <span>{t.removeVocalQuestion}</span>
                <button type="button" className="link" onClick={remove}>
                  {t.removeYes}
                </button>
                <button type="button" className="link" onClick={() => setAsking(false)}>
                  {t.removeNo}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}

/** Seconds. What is typed counts when it is a number. */
function Offset({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  const t = useTexts()
  const [text, setText] = useState<string | null>(null)
  return (
    <label className={styles.field}>
      {t.vocalStart}
      <input
        type="number"
        step={0.01}
        min={-MAX_SECONDS}
        max={MAX_SECONDS}
        value={text ?? value}
        onChange={(event) => {
          setText(event.target.value)
          const seconds = event.target.valueAsNumber
          if (Math.abs(seconds) <= MAX_SECONDS) onChange(seconds)
        }}
        onBlur={() => setText(null)}
      />
    </label>
  )
}
