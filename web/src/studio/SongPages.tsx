import { useState, type ReactNode } from 'react'
import { fileUrl, isFinal, type Job } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useRetry, useSound } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { SAMPLE_RATE } from '../audio/rate.ts'
import { SongEditor } from '../editor/SongEditor.tsx'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { Lyrics } from '../lyrics/Lyrics.tsx'
import { firstHook, partNames, WITHOUT_WORDS } from '../song/parts.ts'
import { sectionKind } from '../song/songFile.ts'
import { Notice } from './Notice.tsx'
import { openBeat, type Tab } from './place.ts'
import { SongBar, VersionChoice } from './SongBar.tsx'
import styles from './SongPages.module.css'
import { Page } from './Tabs.tsx'
import { useFollow, useFollowing } from './useFollow.ts'
import { useSongSound, type Version } from './useSongSound.ts'
import { Vocals } from './Vocals.tsx'

type Props = {
  job: Job
  name: string
  tab: Tab
  player: Player
  volume: number
  onVolume: (volume: number) => void
  /** How far the song is. */
  status: ReactNode
}

/** The pages that work on the open song, and the bar that plays it on every page. */
export function SongPages({ job, name, tab, player, volume, onVolume, status }: Props) {
  const t = useTexts()
  const retry = useRetry()
  const { editor } = useApi()
  const sound = useSongSound(job, player)
  const [open, setOpen] = useState<{ part: number; isHeard: boolean } | null>(null)
  /** The last open part where somebody raps. */
  const [rapped, setRapped] = useState<number | null>(null)
  const [isRecording, setRecording] = useState(false)
  const [isFollowing, setFollowing] = useFollowing()
  /** In the editor the loop is the part with its changes, until somebody asks for the song. */
  const [wantsSong, setWantsSong] = useState(false)
  const canEdit = editor !== undefined && job.state === 'COMPLETED' && Boolean(job.styleId)
  // The engine needs a lot of memory, so it starts with the first look. Then it stays as long as the song is open.
  const [wasEdited, setEdited] = useState(tab === 'edit')
  if (tab === 'edit' && !wasEdited) setEdited(true)

  const { info } = sound
  const sections = info?.sections ?? []
  const names = partNames(sections, t)
  const needsPart = tab === 'edit' || tab === 'words'
  // Two pages always work on some part. On the others nothing is chosen at first, and the song starts at its start.
  const chosen = open?.part ?? null
  const part = chosen ?? firstHook(sections)
  /** Nobody raps there. In a break somebody can, but then it is opened by hand. */
  const isSilent = (index: number, isHeard: boolean) => {
    const kind = sectionKind(sections[index]?.name ?? '')
    return WITHOUT_WORDS.includes(kind) || (kind === 'break' && isHeard)
  }
  // The lyrics keep the part before, so that the page is never empty while the song goes on.
  const isHeld = chosen !== null && isSilent(chosen, open?.isHeard ?? false)
  const written = isHeld ? (rapped ?? firstHook(sections)) : part
  const start = open?.isHeard ? written : part
  const from = sound.hasParts && sections.length > 1 ? { name: names[start], seconds: sections[start].start } : null

  function show(index: number, isHeard: boolean) {
    // What was opened by hand stays so while the song is in it.
    if (isHeard && index === chosen) return
    setOpen({ part: index, isHeard })
    if (!isSilent(index, isHeard)) setRapped(index)
  }
  const choosePart = (index: number) => show(index, false)

  /** Where the song is: the part, and how far into it. Null while it does not play. */
  function place(): { part: number; share: number } | null {
    const at = sound.hasParts && info ? sound.position() : null
    if (at === null || !info) return null
    const seconds = at * info.seconds
    // A jump lands on the start of a part, and rounding can put it just before.
    const now = sections.findLastIndex(({ start }) => start <= seconds + 0.02)
    if (now < 0) return null
    const { start, bars } = sections[now]
    return { part: now, share: Math.max(0, seconds - start) / ((bars * 240) / info.bpm) }
  }
  useFollow(isFollowing && needsPart, () => place()?.part ?? null, (index) => show(index, true))

  const wholeSong = useSound(job, 'wav', canEdit && wasEdited).data
  /** A part cut out of the finished song, which is there long before the editor has made its own. */
  async function clipOf(part: number) {
    if (!info || !wholeSong || part >= sections.length) return null
    const samples = await player.samples(`${job.id}:wav`, wholeSong)
    const start = Math.round(sections[part].start * SAMPLE_RATE)
    const end = start + Math.round(((sections[part].bars * 240) / info.bpm) * SAMPLE_RATE)
    return end <= samples[0].length ? samples.map((channel) => new Float32Array(channel.subarray(start, end))) : null
  }

  function chooseVersion(version: Version) {
    if (tab === 'edit') setWantsSong(version === 'song')
    sound.choose(version)
  }

  const hasBar = fileUrl(job, 'wav') !== undefined || fileUrl(job, 'loop') !== undefined
  const bar = hasBar && (
    <SongBar
      title={name}
      sound={sound}
      names={names}
      chosen={needsPart ? part : chosen}
      onPart={choosePart}
      locked={isRecording}
      needsParts={tab === 'words'}
      onVersion={chooseVersion}
      follow={
        needsPart && sections.length > 1
          ? { isOn: isFollowing, canMove: sound.hasParts, onChange: setFollowing }
          : undefined
      }
      volume={volume}
      onVolume={onVolume}
    />
  )
  const isEditorSeen = canEdit && tab === 'edit'

  return (
    <>
      {sound.failure !== null && (
        <div className={styles.problem}>
          <Notice message={messageOf(sound.failure, t)}>
            {sound.isMissing && (
              <button type="button" className="button" onClick={() => retry(['sound', job.id, sound.type])}>
                {t.tryAgain}
              </button>
            )}
          </Notice>
        </div>
      )}

      <Page tab="words" current={tab} className={styles.words}>
        {tab === 'words' && status}
        {!job.styleId && <p>{t.onlyPlayed}</p>}
        {!hasBar && !isFinal(job) && <p>{t.whenReady}</p>}
        {job.styleId && hasBar && (
          <div className={styles.columns}>
            {info ? <Lyrics job={job} info={info} chosen={written} silent={isHeld ? names[part] : null} /> : <p>{t.linesLater}</p>}
            {sound.data ? (
              <Vocals
                key={sound.key}
                job={job}
                sound={{ key: sound.key, data: sound.data, loop: sound.version === 'loop' }}
                from={from}
                player={player}
                isSeen={tab === 'words'}
                onRecording={(started) => {
                  setRecording(started)
                  // The loop stays when the song is ready meanwhile.
                  if (started) sound.keepVersion()
                }}
              />
            ) : (
              <p>{t.loadingSound}</p>
            )}
          </div>
        )}
      </Page>

      {canEdit && wasEdited ? (
        <SongEditor
          job={job}
          title={name}
          editing={editor}
          player={player}
          volume={volume}
          onVolume={onVolume}
          isSeen={tab === 'edit'}
          chosen={chosen}
          onPart={choosePart}
          song={{
            bar,
            // A song that was started on another page goes on.
            isOn: sound.hasBoth && sound.version === 'song' && (wantsSong || sound.state !== 'stopped'),
            shareOf: (index) => {
              const now = place()
              return now?.part === index ? now.share : null
            },
            clipOf,
          }}
          versions={sound.hasBoth && <VersionChoice value="loop" onChange={chooseVersion} />}
          follow={{ isOn: isFollowing, canMove: true, onChange: setFollowing }}
          onSaved={openBeat}
        />
      ) : (
        <Page tab="edit" current={tab} className={styles.words}>
          {tab === 'edit' && status}
          {!isFinal(job) && <p>{t.whenReady}</p>}
          {!job.styleId && <p>{t.onlyPlayed}</p>}
        </Page>
      )}
      {!isEditorSeen && bar}
    </>
  )
}
