import { useRef } from 'react'
import { useTexts } from '../i18n/language.ts'
import { clockTime, sectionKind } from '../song/songFile.ts'
import { Choice } from './Choice.tsx'
import { PlayerBar, type Follow } from './PlayerBar.tsx'
import { useFrame } from './useFrame.ts'
import type { SongSound, Version } from './useSongSound.ts'

type Props = {
  title: string
  sound: SongSound
  names: readonly string[]
  chosen: number | null
  onPart: (index: number) => void
  locked: boolean
  /** Shows the parts also with the loop, because something else is done with them. */
  needsParts: boolean
  onVersion: (version: Version) => void
  follow: Follow | undefined
  volume: number
  onVolume: (volume: number) => void
}

/** Plays the open song. */
export function SongBar({ title, sound, names, chosen, onPart, locked, needsParts, onVersion, ...shared }: Props) {
  const t = useTexts()
  const { info, hasParts } = sound
  const sections = info?.sections ?? []
  const startOf = (part: number | null) =>
    hasParts && info && part !== null && part < sections.length ? sections[part].start / info.seconds : 0
  // Where it is, or where it will start.
  const position = () => sound.position() ?? startOf(chosen)

  return (
    <PlayerBar
      {...shared}
      title={title}
      state={sound.state}
      ready={sound.data !== undefined}
      onToggle={() => (sound.state === 'stopped' ? sound.play(startOf(chosen)) : sound.stop())}
      parts={
        hasParts || needsParts
          ? sections.map((section, index) => ({
              name: names[index],
              label: t.partAt(names[index], clockTime(section.start)),
              kind: sectionKind(section.name),
              bars: section.bars,
            }))
          : undefined
      }
      chosen={chosen}
      locked={locked}
      onPart={(index) => {
        onPart(index)
        if (hasParts) sound.jump(startOf(index))
      }}
      position={() => (hasParts ? position() : null)}
    >
      {sound.hasBoth && <VersionChoice value={sound.version} onChange={onVersion} />}
      {sound.data ? info && hasParts && <Time seconds={info.seconds} position={position} /> : <span>{t.loadingSound}</span>}
    </PlayerBar>
  )
}

/** On every page at the same place. In the editor the loop is the part that is edited. */
export function VersionChoice({ value, onChange }: { value: Version; onChange: (version: Version) => void }) {
  const t = useTexts()
  return (
    <Choice<Version>
      size="small"
      label={t.version}
      value={value}
      options={[
        ['song', t.song],
        ['loop', t.loopOnly],
      ]}
      onChange={onChange}
    />
  )
}

function Time({ seconds, position }: { seconds: number; position: () => number }) {
  const text = useRef<HTMLSpanElement>(null)
  useFrame(() => {
    if (text.current) text.current.textContent = `${clockTime(position() * seconds)} / ${clockTime(seconds)}`
  })
  return <span ref={text} />
}
