import type { Job, SongLibrary } from "../api/beatApi.ts";
import { useSavedSongs, useSaveSong } from "../api/queries.ts";
import { useTexts } from "../i18n/language.ts";
import { messageOf } from "../i18n/messages.ts";
import { Notice } from "./Notice.tsx";

/** Keeps a completed song. Without this its files go when the next one is ready. */
export function SaveSong({ job, library }: { job: Job; library: SongLibrary }) {
  const t = useTexts();
  const save = useSaveSong(library);
  const isSaved =
    useSavedSongs(library).data?.some((song) => song.jobId === job.id) ?? false;
  return (
    <div>
      <button
        type="button"
        className={isSaved ? "button" : "button button-strong"}
        disabled={isSaved || save.isPending}
        onClick={() => save.mutate(job)}
      >
        {isSaved ? t.isSaved : save.isPending ? t.saving : t.save}
      </button>
      {!isSaved && <p className="small-print">{t.saveHint}</p>}
      {save.error && <Notice message={messageOf(save.error, t)} />}
    </div>
  );
}
