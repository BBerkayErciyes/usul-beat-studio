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
| Not included | 3 and 4 minute songs, stems, saved songs: they need more memory or the backend |
| First visit | the form at once, the generator after 4 seconds from a local server |
| Download of the first visit | 24 MB compressed: 14.3 MB sounds and generator, 9.6 MB Python and numpy. Kept by the browser afterwards |
| A loop | 5 to 11 seconds |
| A song of 2 minutes | 43 and 68 seconds, two songs |
| Opening a song after a reload | made again, 43 seconds |
| Errors, failed requests, console warnings | none |

The first visit is the weak point: 24 MB take about 20 seconds at 10 Mbit/s. The sounds are not made smaller, because the sound of the
demo is meant to be the sound of the full system. The page shows the progress and the form can be used meanwhile.

## 2. Found and fixed

- **The loop came only with the finished song**, after a minute of waiting. Now it can be played and downloaded while the song is being
  rendered, like in the full system. For the song in the browser test that is after about 10 seconds.
- `docs/deployment.md` gave the size of an earlier demo (9 MB), and spoke of a private repository.
- The README did not say what the demo can do, and had no picture of how a song is made.

## 3. Found and not fixed

- Phones: only the layout is tested. Rendering needs several hundred megabytes, so an old phone may stop the page.
- Safari: WebKit runs in CI on Linux. Nobody has tried a real Safari.
- The page offers no way to stop a song that is being made. A new one waits for it.
- `docs/screenshots/studio.png` is older than the rhythm choice. New pictures need the full system, which was not started for this check.

## 4. Before publishing

The steps are in [deployment.md](../deployment.md) and start with the [release checklist](../validation/release-checklist.md).
