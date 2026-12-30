# Ratings

A thumb up or down on a finished song, kept with everything that is needed to make the song again, and an export. Data only: nothing
learns from it, and the generator does not know it.

## 1. What is stored

Table `rating`, one row for each song: up or down, when, and the recipe: style, tempo, key, length, seed, chosen layers and model
version. It is a copy, not a reference to the job, so a rating outlives the job. Another thumb replaces the first, and the same thumb
again takes it back. What was taken back is not kept.

The files are not stored. The model version covers rules, styles and sound, so the recipe gives the same song with the same version, and
groove, notes and sounds can be derived from it later. With another version it gives another song: a rating is about its version only.

A song can also be rated after its files were deleted, because it was heard before. Failed songs and beats of the earlier studio cannot
be rated.

## 2. API

| | |
| --- | --- |
| `PUT /api/v1/jobs/{id}/rating` | `{"liked": true}`, 204 |
| `DELETE /api/v1/jobs/{id}/rating` | 204, also when there is none |
| `GET /api/v1/ratings` | all, newest first |
| `GET /api/v1/ratings/export` | the same as a file, `ratings.json`, with a format version |

The page has two buttons under the player and a link to the export as soon as there is a rating. The static demo keeps the
ratings in the storage of the browser and exports the same form (`web/src/demo/keep.ts`).

## 3. For a later model

- One person rates, so it is a taste and not a quality. The export holds no name, and must say whose it is if there are ever more.
- Who only rates what is striking gives a skewed sample. Songs without a rating are in the job table and are not "neutral".
- Songs made to test one layer differ in one thing only. That is the most useful kind, and the recipe shows it.
