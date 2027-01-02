import { useEffect, useState, useSyncExternalStore } from 'react'
import { fileUrl, type Job } from '../api/beatApi.ts'
import { useSongInfo, useSound } from '../api/queries.ts'
import type { Player } from '../audio/player.ts'

export type Version = 'song' | 'loop'

/** The player can also play a saved song, or a part in the editor. */
const isOwn = (player: Player, job: Job) => player.key?.startsWith(`${job.id}:`) ?? false

/** The sound of the open song, or of its loop. While a song is rendered there is only the loop. */
export function useSongSound(job: Job, player: Player) {
  // A song job has both. A loop job, and a beat of the earlier studio, have one file, which is a loop.
  const hasLoop = fileUrl(job, 'loop') !== undefined
  const hasWav = fileUrl(job, 'wav') !== undefined
  const hasBoth = hasLoop && hasWav
  const [chosen, setChosen] = useState<Version | null>(null)
  const version: Version = hasBoth ? (chosen ?? 'song') : 'loop'
  const type = hasLoop && version === 'loop' ? 'loop' : 'wav'
  const key = `${job.id}:${type}`
  const sound = useSound(job, type)
  const info = useSongInfo(job).data ?? null
  const state = useSyncExternalStore(player.subscribe, () => (isOwn(player, job) ? player.state : 'stopped'))
  const [failure, setFailure] = useState<unknown>(null)
  /** Whether the file that plays is the one that the parts are about. */
  const hasParts = version === 'song' || !hasLoop

  useEffect(
    () => () => {
      if (player.key?.startsWith(`${job.id}:`)) player.stop()
    },
    [player, job.id],
  )

  function play(from: number) {
    if (!sound.data) return
    setFailure(null)
    // Who has started with the loop goes on with it when the song is ready.
    setChosen(version)
    player.play(key, sound.data, from, version === 'loop').catch(setFailure)
  }

  return {
    job,
    key,
    type,
    version,
    hasBoth,
    hasParts,
    data: sound.data,
    info,
    state,
    failure: failure ?? sound.error,
    isMissing: sound.error !== null,
    play,
    stop: () => player.stop(),
    /** The next sound is this one, also when the other one arrives meanwhile. */
    keepVersion: () => setChosen(version),
    choose: (next: Version) => {
      player.stop()
      setFailure(null)
      setChosen(next)
    },
    /** Goes on at another place, if it plays. */
    jump: (to: number) => {
      if (state === 'playing') player.seek(to)
      else if (state === 'loading') play(to)
    },
    position: () => (isOwn(player, job) ? player.position() : null),
  }
}
export type SongSound = ReturnType<typeof useSongSound>
