# Vocals over a beat

Record or open a voice, set its volume and start, and export the mix. Built and tested with files and a fake microphone; not yet
used by a singer.

## 1. Where the voice is

In the browser only. No request carries it, the backend and the worker do not know it. It is kept in the browser's own storage
(IndexedDB) as samples, so it is there again after a reload, and is gone when the site data is deleted: the export is the copy to keep.
The page says so. Exports are downloads. `vocals/` and the usual audio formats are in `.gitignore`, for files that are put into this
folder by hand.

The alternative was a folder next to `saved/`, through the backend. It would survive a cleaned browser, but needs an upload, limits,
a database row and a second way to delete, and the voice would leave the browser. It can still be added for the export.

A voice belongs to style, seed, tempo, key and length, and to the song or its loop, not to one job. The same beat with other sounds
keeps the voice.

## 2. Recording

- Raw samples from an audio worklet, not MediaRecorder, which always compresses. Echo cancellation, noise suppression and automatic
  gain are off: they are made for calls and damage singing. So headphones are needed, and the page says so.
- The microphone runs on the clock of the player, so the start is known to the frame. What the output, and the input if the browser
  tells, add as delay is taken off. The rest differs between devices and is corrected with the start field, in steps of 0.01 s.
- A recording starts at the start of a section that is chosen, and ends with the button, the space key or the song.
- One voice for each beat. A new one needs the old one to be removed first, with a question, so no take is lost by accident.
- Some browsers refuse a microphone with another sample rate than the player. The page then says to open a file instead.

## 3. Mix

- A voice is first brought to a common level (-14 dB RMS where it sounds), so 0 dB in the volume field is about as loud as the beat.
- Both are added and only turned down if the sum would pass -1 dB. No limiter, no effects: the beat is mastered already, and a limiter
  would change it. 24 bit, 44.1 kHz, like the beat.
- A song keeps its length, a longer voice fades at the end and the page says so. A loop is repeated until the voice has ended.
- While playing, both are 6 dB lower, so that the sum does not clip in the browser. The balance is the one of the export.

## 4. Not included

Several takes or tracks, cutting, pitch correction, reverb, a voice in saved songs. The microphone is allowed for our own origin only
(`Permissions-Policy: microphone=(self)`), in the studio and in the static demo.
