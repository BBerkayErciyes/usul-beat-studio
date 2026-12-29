# Robustness of the studio

A search for faults in the page, the demo, the backend and the worker, by reading the code. Every fault below has a test that failed before
the fix, except the message that stayed. No sound and no contract changes.

## Fixed

| Where | Fault | Now |
| --- | --- | --- |
| Demo | When Python died after it was ready, mostly for lack of memory, the song was "being made" for ever, and so was every later one | The song fails with a text about memory, and the next one starts a new worker |
| Demo | A song whose files were given up and that was made again kept its old, dead download links | It counts as newer, so the page takes the new files |
| Player | Two files started shortly after each other: the slower one could replace the sound that a jump in the song uses | A jump stays in the file that plays |
| Player | Opening another song stopped a saved song that was playing | Only the own song stops |
| Player | A message about one version stayed after a change to the other | It goes |
| Song list | After a failed try, the song before stood under "History, settings only", but its files were still there | It stays under the current songs until its files go |
| Saved songs | One recipe without `jobId`, edited by hand, made every save fail | It is listed, and the others work |
| Texts | No text for "the database does not answer" | Added. A test compares all codes of the backend and the worker with the texts in both languages |

## Looked at and left

- A song in the demo cannot be cancelled. Ending the worker would work, but costs loading Python again.
- The page does not know the current model version, so "make it again" for a song of an earlier version gives another song without saying
  so. It needs a field in the API.
- `processes` of the worker, storage failures, retries and event order: read, no fault found. The end-to-end tests cover them.
