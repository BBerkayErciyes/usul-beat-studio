import { useEffect, useState, useSyncExternalStore } from 'react'
import { fileName, type SavedSong, type SongLibrary, type Style } from '../api/beatApi.ts'
import { useDeleteSaved, useRetry, useSavedSongs } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'
import { useLanguage } from '../i18n/language.ts'
import { messageOf } from '../i18n/messages.ts'
import { textOf } from '../lyrics/words.ts'
import { formOf, type Form } from '../song/form.ts'
import { Notice } from './Notice.tsx'
import styles from './SavedSongs.module.css'

type Props = { library: SongLibrary; catalog: readonly Style[]; player: Player; onReuse: (form: Form) => void }

/** The songs in the folder of saved songs. */
export function SavedSongs({ library, catalog, player, onReuse }: Props) {
  const { t } = useLanguage()
  const retry = useRetry()
  const songs = useSavedSongs(library)
  // It can only be stopped here.
  useEffect(
    () => () => {
      if (player.key?.startsWith('saved:')) player.stop()
    },
    [player],
  )

  return (
    <section className={styles.saved} aria-labelledby="saved">
      <h1 id="saved">{t.saved}</h1>
      {songs.data?.length === 0 && <p>{t.noSaved}</p>}
      {!songs.data && songs.failureReason !== null && (
        <Notice message={messageOf(songs.failureReason, t)}>
          <button type="button" className="button" onClick={() => retry(['saved'])}>
            {t.tryAgain}
          </button>
        </Notice>
      )}
      <ul>
        {songs.data?.map((song) => (
          <Item key={song.id} song={song} library={library} catalog={catalog} player={player} onReuse={onReuse} />
        ))}
      </ul>
    </section>
  )
}

function Item({ song, library, catalog, player, onReuse }: Props & { song: SavedSong }) {
  const { t, language } = useLanguage()
  const remove = useDeleteSaved(library)
  const [asking, setAsking] = useState(false)
  const [showsLyrics, setShowsLyrics] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)
  const key = `saved:${song.id}`
  const isPlaying = useSyncExternalStore(player.subscribe, () => player.key === key)
  const name = catalog.find((style) => style.id === song.styleId)?.name ?? song.styleId
  const facts = `${song.bpm} BPM, ${song.key}, ${t.seed.toLocaleLowerCase(language)} ${song.seed}`
  const length = t.lengths[song.length as keyof typeof t.lengths] ?? song.length
  const label = `${name}, ${facts}`
  const form = formOf(song, catalog)
  const question = song.lyrics ? t.removeWithLyrics : t.removeQuestion

  function toggle() {
    setFailure(null)
    if (isPlaying) player.stop()
    else player.play(key, () => library.loadSong(song), 0, song.length === 'loop').catch(setFailure)
  }

  function confirmed() {
    if (isPlaying) player.stop()
    remove.mutate(song.id)
  }

  const problem = failure ?? remove.error
  return (
    <li>
      <h2>{name}</h2>
      <span>
        {facts}, {length}
        {song.edited && `, ${t.edited}`}
      </span>
      <span className={styles.detail}>
        {new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(song.savedAt))}
      </span>
      <div className={styles.actions}>
        <button type="button" className="link" aria-label={`${isPlaying ? t.stop : t.play}: ${label}`} onClick={toggle}>
          {isPlaying ? t.stop : t.play}
        </button>
        {song.files.map((file) => (
          <a
            key={file.type}
            className="link"
            href={file.url}
            download={fileName(song, file.type)}
            aria-label={`${t.download}: ${t.fileKinds[file.type]}, ${label}`}
          >
            {t.fileKinds[file.type]}
          </a>
        ))}
        {song.lyrics && (
          <button
            type="button"
            className="link"
            aria-label={`${t.showLyrics}: ${label}`}
            aria-expanded={showsLyrics}
            onClick={() => setShowsLyrics(!showsLyrics)}
          >
            {t.showLyrics}
          </button>
        )}
        {form && (
          <button type="button" className="link" aria-label={`${t.settings}: ${label}`} onClick={() => onReuse(form)}>
            {t.settings}
          </button>
        )}
        {!asking && (
          <button type="button" className="link" aria-label={`${t.remove}: ${label}`} onClick={() => setAsking(true)}>
            {t.remove}
          </button>
        )}
      </div>
      {song.lyrics && showsLyrics && <pre className={styles.lyrics}>{textOf(song.lyrics)}</pre>}
      {asking && (
        <div className={styles.actions} role="group" aria-label={question}>
          <span>{question}</span>
          <button type="button" className="link" disabled={remove.isPending} onClick={confirmed}>
            {t.removeYes}
          </button>
          <button type="button" className="link" onClick={() => setAsking(false)}>
            {t.removeNo}
          </button>
        </div>
      )}
      {problem ? <Notice message={messageOf(problem, t)} /> : null}
    </li>
  )
}
