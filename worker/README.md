# Worker

Generation and rendering, as a service that takes jobs from RabbitMQ and as a command line tool. Design:
[generator](../docs/design/phase-1-generator.md), [jobs](../docs/design/phase-3-jobs.md).

```
uv sync
uv run usul-worker                # the service, needs docker compose up, a running backend and .env
uv run usul-beat listening-set
uv run usul-beat generate --usul roman-9-8-2223 --tempo 110 --tempo-unit quarter --seed 1
uv run usul-beat player-files
uv run usul-beat sound-test       # rap loops and variants, see docs/design/rap-beat-maker.md
uv run usul-beat song-test        # full rap songs and rhythm loops of both styles, from styles/
uv run pytest                     # needs Docker for test_service.py
uv run ruff check .
uv run ruff format --check .
```

## Commands

`listening-set` writes 5 beats per rhythm and `scores.md` to `output/listening-set-rule-v1/`. It does not
overwrite a score sheet that has been filled in.

`player-files` writes a blind comparison of 9/8 patterns with an answer sheet, and click tracks for recordings,
to `output/player-files/`. Send the two numbered folders. Do not send the answer key.

`sound-test` writes the second round of the rap sound test to `output/sound-test-2/`: a dark loop with variants,
three hard directions, stems, MIDI and measurements. It takes a few minutes and about 150 MB.
`uv run python tools/build_listening_page.py ../output/sound-test-2` adds the page for listening.

`song-test` writes three full songs per style (WAV and MIDI), the drum and 808 loops of seeds 1 to 6, and
`songs.json` to `output/song-test/`. It takes about ten minutes and about 160 MB.
`uv run python tools/build_song_page.py ../output/song-test` adds the page for listening.

`generate` writes `<name>.mid`, `<name>.wav` and `<name>.json` to `output/beats/`.

| Option | Meaning |
| --- | --- |
| `--usul` | Template id: `roman-9-8-2223` or `darbuka-4-4-maqsum` |
| `--tempo`, `--tempo-unit` | Notes per minute and the note that is counted, `quarter` or `eighth`. A DAW shows quarter notes. 110 quarter equals 220 eighth |
| `--seed` | 0 to 4294967295. The same input gives the same files |
| `--density` | Number of filler strokes, 0 to 1. Default 0.5 |
| `--variation` | Difference between bars, 0 to 1. Default 0.4 |
| `--groove` | Strength of the groove model, 0 to 1. Default 0.5 |
| `--groove-model` | `rule-based` (default) or `straight` |
| `--kit` | Id from [sound/catalog.yaml](../sound/catalog.yaml), or a kit folder. Default for `generate`: the default kit of the studio, for the other commands `synth-basic` |
| `--preset` | Mix preset for 4/4 beats, or `none`. Default: what the studio uses. For `generate` only |
| `--name`, `--out` | File name and output folder |

## Kits

A kit is a folder with `kit.yaml` and WAV files (44100 Hz, 16 or 24 bit, mono or stereo). The default kit is
built on first use in `kits/synth-basic/` and shows the full format. `uv run usul-beat kit-comparison` writes the
same beats with every kit and every mix preset at the same loudness, with measurements, to
`output/kit-comparison-2/`. The kits and presets of the service are in [sound/catalog.yaml](../sound/catalog.yaml).

```yaml
format_version: 1
name: my-darbuka
version: "1"
source: "Recorded on 2027-01-15 by ..., permission in ..."
sounds:
  dum:            # dum, tek, ka, kick, snare, clap, closed_hat, open_hat
    gain_db: 0    # optional, -60 to 12
    pan: 0        # optional, -1 left to 1 right
    layers:       # from soft to hard, the last max_velocity is 127
      - max_velocity: 60
        files: [dum-soft-1.wav, dum-soft-2.wav]
      - max_velocity: 127
        files: [dum-hard-1.wav, dum-hard-2.wav]
```

- Cut every file so that the stroke starts at the first sample. Silence before it makes the stroke late.
- The loader brings every file to the same peak level. `gain_db` sets the balance between strokes.
- The files of a layer take turns, so repeated strokes do not sound identical.
- A 9/8 beat needs only `dum`, `tek` and `ka`.
Format 2 is for recordings with matched levels, such as those in `recorded/`. The loader keeps their level. New fields:

| Field | Meaning |
| --- | --- |
| `onset_frames` | Frame of every file where the stroke begins. The sampler starts the file that much earlier |
| `gain_db` of a layer | Added to the gain of the sound, for a layer with a filter |
| `low_pass_hz` of a layer | First order low pass, for a softer or darker layer from the same file |

In format 2 a stroke never uses the same file twice in a row, see [recorded-kits.md](../docs/design/recorded-kits.md).

- Samples from other people need an entry in [data/manifest.yaml](../data/manifest.yaml) first.

## Settings

Settings for RabbitMQ and S3 come from environment variables, then from `../.env`. See
`src/usul_worker/config.py`. Only the service needs them. It serves metrics on port 9100.
