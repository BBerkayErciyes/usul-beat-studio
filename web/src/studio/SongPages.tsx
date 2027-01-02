import { useState, type ReactNode } from 'react'
import { fileUrl, isFinal, type Job } from '../api/beatApi.ts'
import { useApi } from '../api/context.ts'
import { useRetry } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { SongEditor } from '../editor/SongEditor.tsx'
import { useTexts } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { Lyrics } from '../lyrics/Lyrics.tsx'
import { firstHook, partNames } from '../song/parts.ts'
import { Notice } from './Notice.tsx'
import { openBeat, type Tab } from './place.ts'
import { SongBar } from './SongBar.tsx'
import styles from './SongPages.module.css'
import { Page } from './Tabs.tsx'
import { useSongSound } from './useSongSound.ts'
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
  const [chosen, setChosen] = useState<number | null>(null)
  const [isRecording, setRecording] = useState(false)
  const canEdit = editor !== undefined && job.state === 'COMPLETED' && Boolean(job.styleId)
  // The engine needs a lot of memory, so it starts with the first look. Then it stays as long as the song is open.
  const [wasEdited, setEdited] = useState(tab === 'edit')
  if (tab === 'edit' && !wasEdited) setEdited(true)

  const { info } = sound
  const sections = info?.sections ?? []
  const names = partNames(sections, t)
  const needsPart = tab === 'edit' || tab === 'words'
  // Two pages always work on some part. On the others nothing is chosen at first, and the song starts at its start.
  const part = chosen ?? firstHook(sections)
  const from = sound.hasParts && sections.length > 1 ? { name: names[part], seconds: sections[part].start } : null

  const hasBar = fileUrl(job, 'wav') !== undefined || fileUrl(job, 'loop') !== undefined
  const bar = hasBar && (
    <SongBar
      title={name}
      sound={sound}
      names={names}
      chosen={needsPart ? part : chosen}
      onPart={setChosen}
      locked={isRecording}
      needsParts={tab === 'words'}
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
            {info ? <Lyrics job={job} info={info} chosen={part} /> : <p>{t.linesLater}</p>}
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
          onPart={setChosen}
          songBar={bar}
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
