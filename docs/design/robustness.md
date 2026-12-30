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

## Second round, on all parts together

Found on the branch with pull requests 16 to 22, above all in voice, ratings, saving and layer choice. Again every fault has a test that
failed before.

| Where | Fault | Now |
| --- | --- | --- |
| Voice | Opening another song while the browser asked for the microphone: it was recorded anyway, without an end, and the parts of the song stayed locked | The microphone is turned off and nothing plays |
| Voice | The full song got ready in that moment and took the place of the loop, with the same result | The version is kept from the click on |
| Voice | A take was written 0.3 seconds after its end. A reload in between lost it | It is written at once |
| Voice | A microphone that drops out for a moment (Bluetooth) made the rest of the take too early | The gap is silence |
| Voice | With a voice in the open song, saved songs played 6 dB too quiet | Only the song with the voice is turned down |
| Voice | A voice with a negative start began with a click in the export | It is faded in, as in the player |
| Voice | After a file was chosen, the space key asked for a file again instead of playing | It plays |
| Demo | The early loop came without tempo and key. A voice over it disappeared when the song was ready, and its file was called `undefinedbpm` | Both come with the loop, as in the studio |
| Ratings, saved songs | With the server away, a thumb or a deletion showed no error, for as long as it was away | The error is shown at once |
| Saved songs | The recipe was deleted first. When another program had the WAV open, the song was gone from the list and its 25 MB stayed | The recipe goes last, the song stays listed and can be deleted later |
| Saved songs | A song could not be saved a second time on the same day if somebody had put a file into its old folder | It gets a folder of its own |
| Layers | When only a layer is left that is silent in this song, the page said to restart all services | It says to turn a layer on or to try another seed |
| Layers | After the warning that every layer is off, they stayed off, and the next try gave the same warning | The warning puts them back on auto. When what was left is silent in this song, the button tries again with all layers on auto |

Checked without a fault: every sound of every layer and every rhythm in all seven styles as notes (6020 songs), and 112 loops in which
only one layer plays, with and without the finished mix, as audio: none is silent, broken or too loud.

## Looked at and left

- A song in the demo cannot be cancelled. Ending the worker would work, but costs loading Python again.
- The page does not know the current model version, so "make it again" for a song of an earlier version gives another song without saying
  so. It needs a field in the API.
- `processes` of the worker, storage failures, retries and event order: read, no fault found. The end-to-end tests cover them.
