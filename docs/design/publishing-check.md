# Publishing preparation

A check of the README and the static demo before anything is published. Nothing was deployed and the visibility of the repository was
not changed.

## 1. The demo, measured on 2026-12-29

Chromium without a window on the development laptop, local server, one seed for each line. `npm run build:demo`, then a script that
uses the page like a person.

| | |
| --- | --- |
| Styles | all 7 |
| Settings | length (loop, 2 minutes), rhythm, tempo, key, seed, every layer |
| Files | song WAV, loop WAV, MIDI |
| Not included | 3 and 4 minute songs and stems: they need more memory. Saved songs and ratings were added on 2026-12-30, in the storage of the browser |
| First visit | the form at once, the generator after 4 seconds from a local server |
| Download of the first visit | 24 MB compressed: 14.3 MB sounds and generator, 9.6 MB Python and numpy. Kept by the browser afterwards |
| A loop | 5 to 11 seconds |
| A song of 2 minutes | 43 and 68 seconds, two songs |
| Opening a song after a reload | made again, 43 seconds |
| Errors, failed requests, console warnings | none |

The first visit is the weak point: 24 MB take about 20 seconds at 10 Mbit/s. The sounds are not made smaller, because the sound of the
demo is meant to be the sound of the full system. The page shows the progress and the form can be used meanwhile.

### Later: faster, and a smaller download

Changed on 2026-12-30, without a change in the code that makes the sound:

| | Before | Now |
| --- | --- | --- |
| Song of 2 minutes, `hard-weight-draft`, seed 5 | 54 seconds | 32 seconds |
| Sounds and generator | 14.3 MB | 9.6 MB |
| The same song with another kick | everything again | only the kick, the sum and the master |

- **A helper.** A second web worker with the same Python renders instruments and parts, see `worker/src/usul_worker/crew.py`. More than
  one did not help: 32, 31 and 32 seconds with one, two and three. Phones and small computers get none and work as before. When the
  helper fails, the first worker does its tasks. A test compares the bytes of both ways.
- **Kept instruments.** Up to 400 MB of rendered instruments stay for the next song, as in the studio.
- **Packed sounds.** Differences between neighbouring samples, which a zip file makes smaller. Every bit comes back, and a test
  compares all files. Three sounds that no instrument plays are left out.
- The styles are listed in the order of the studio. Styles, rhythms, sounds and their order are compared with the style files in a test.

The times are from one computer that other programs used too, so they say more about the ratio than about the seconds. A song of 2
minutes took up to 2.4 GB in Python before the change; the memory was not measured again.

## 2. Found and fixed

- **The loop came only with the finished song**, after a minute of waiting. Now it can be played and downloaded while the song is being
  rendered, like in the full system. For the song in the browser test that is after about 10 seconds.
- `docs/deployment.md` gave the size of an earlier demo (9 MB), and spoke of a private repository.
- The README did not say what the demo can do, and had no picture of how a song is made.

## 3. Found and not fixed

- Phones: only the layout is tested. Rendering needs several hundred megabytes, so an old phone may stop the page.
- Safari: WebKit runs in CI on Linux. Nobody has tried a real Safari.
- The page offers no way to stop a song that is being made. A new one waits for it.
- The pictures in `docs/screenshots` are of 2027-01-02, made in CI with the full system (`.github/workflows/first-start.yml`).

## 4. Before publishing

The steps are in [deployment.md](../deployment.md) and start with the [release checklist](../validation/release-checklist.md).
