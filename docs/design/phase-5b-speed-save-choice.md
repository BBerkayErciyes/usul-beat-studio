# Phase 5b: speed, saved songs, a choice for every layer

Planned on 2026-12-29 before building, after the first use of the studio of [phase 5](phase-5-studio.md), and corrected
where it was built differently.
Sound quality is not touched: the same notes give the same samples, however they are rendered.

## 1. Speed

A 2 minute song took 169 s. Where the time goes is measured first, results are at the end. What is known from the code:
a job renders every stem twice (once for the song, once for the zip), one after another, on one core.

- **Pieces.** The unit of work is one instrument in one part of the song. Its key is a hash of everything that decides its
  samples: engine version, instrument, sound and patch, its notes, the kick or snare notes that duck it, bars, tempo, hall.
- **Store of pieces.** Finished pieces are files in a folder of the worker, float32 as before, so nothing is lost. The oldest
  go when it passes its limit. It is a cache: deleting it costs time only. The loop, the song, the stems and the next
  version of the same song read the same pieces.
- **Parallel.** Processes render pieces and then the sums of the parts. The number is a setting, because memory is the limit,
  not cores. The master runs over the whole song and stays in one piece.
- **Loop first.** The worker renders and stores the loop, tells the backend, and goes on with the song. The page plays the
  loop meanwhile.
- **Stems on request.** A button. The worker makes the zip from the pieces that are still there.

| Contract | Content |
| --- | --- |
| `beat.job.requested.v6` | v5 and `layers` |
| `beat.job.previewed.v1` | tempo, key and the loop file, while the job is still rendering |
| `beat.job.completed.v3` | v2 without stems |
| `beat.stems.requested.v1`, `beat.stems.finished.v1` | the settings of a completed job; the zip, or an error code |

## 2. Saved songs

- **Save** copies `song.wav`, `loop.wav`, `song.mid` and `recipe.json` (style, tempo, key, length, seed, layers, versions,
  checksums) to `saved/<date>-<style>-seed<seed>-<id>/`. The folder is next to the code, ignored by git, and is the only
  truth: the list in the page is what is in the folder. It survives an empty database.
- The recipe is written last. A folder without one is not shown and not touched.
- **Unsaved songs.** When a new song is completed, the files of earlier songs are deleted from the storage. Not when it is
  requested, as planned first: a song that fails must not cost the one before. The row stays: that is the recipe in the
  history, and one press makes the song again. A saved song plays from its folder.
- Only songs made after this change are deleted. Songs that were made before there was a save button keep their files.
- Nothing deletes a saved song but the delete button, which asks first.

## 3. A choice for every layer

Ten layers: kick, snare and clap, hats, 808, pad, atmosphere, melody, counter melody, texture, transitions. Each is `auto`,
`off` or the id of a sound. `auto` everywhere is the song of the seed, note for note.

- The style file lists the sounds that a layer offers. The backend shows and checks them, the worker checks again.
- A choice changes the sound, never the random streams. So one changed layer leaves the others as they were, and because a
  piece is found by its content only the changed layer is rendered again, with the sums and the master.
- Exceptions that follow from the mix: without a kick nothing ducks for it, so the 808 and the beds are rendered again too.
- What `auto` leaves out can be switched on: the counter melody is off in every style, because it was turned down in the
  listening of round 2. Texture means bowed metal, scrape and crackle.

## Not in this step

Volumes, editing notes, accounts, saving stems, saving in the static demo. The demo gets the layer choices.

## Results

Measured on 2026-12-29 through the running studio on the same laptop (16 threads, Docker with 7.4 GB), dark style, seed 3,
from the click to the state in the page. One run each, so differences of a few seconds mean nothing.

| | Before | After |
| --- | --- | --- |
| Loop of a 2 minute song can be played | with the song, 125 s | 5 s |
| 2 minute song | 125 s, with stems | 37 s |
| The same song with another kick | 125 s | 19 s, its loop 3 s |
| 4 minute song, rich style, seed 2137474740 | 380 s, with stems | 137 s, its loop 8 s |
| Stems, when asked for | in every song | 33 s |
| Only a loop | 9 s, with stems | 4 s (hard style) |

Before this change, songs of 2 minutes that were made in daily use took 144 to 245 s. The rich style has more layers since then.

- Every instrument was rendered twice, once for the song and once for the stems. Now it is one piece that both read.
- Four processes are the default. Six were slower (47 s against 36 s for the engine alone): memory is the limit, not cores.
- The samples are the same bit for bit as with the engine before, on the same platform. `tests/test_team.py` compares the
  processes with a single one, `tests/test_approved.py` holds the approved songs.
- The pieces of one song take about 370 MB, so the cache of 2 GB holds about five songs.
