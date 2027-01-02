# 0018: Saved songs are folders, everything else is temporary

Status: accepted, 2026-12-29

## Context

A song has some tens of megabytes, its stems more than 100. Nothing deleted them. Most songs are heard once, and the few
good ones must stay, also when Docker volumes are thrown away.

## Decision

- Saving copies `song.wav`, `loop.wav`, `song.mid` and `recipe.json` into a folder of their own under `saved/`, on the
  computer and outside the containers' volumes. The folder is the only truth: there is no table. A song folder gets its
  name last, so a half copy is never listed. The module `library` does this and knows nothing about jobs.
- The files of a job in the object storage are temporary. When a new song is completed, the ones before it are marked in
  the same transaction, and a sweeper deletes them. Until then the last song can still be heard and saved.
- The job row stays: it holds the settings, which make the same song again.
- Only the delete button deletes a saved song, and only the files that saving wrote.
- Added on 2027-01-02: lyrics that somebody saves are `lyrics.json` in the same folder, and are deleted with it. The recipe never changes.

## Trade-offs

- Two places for files, and saving needs a second copy.
- A bind mount instead of a volume. On Linux the folder must belong to the user of the container.
- No search and no paging in the list, it reads every recipe. Enough for hundreds of songs on one computer. With accounts
  this becomes a table and a bucket.

Rejected: a flag that keeps the files in the object storage (lost with the volume, and not visible as files), deleting at
the moment of the request (the last song would be lost even if the new one fails).
