"""Command line: one beat, the listening set, the player files, the kit comparison, or the sound test."""

import argparse
import sys
from dataclasses import replace
from pathlib import Path

from usul_worker.beat.generate import generate_beat
from usul_worker.beat.groove import GROOVE_MODELS
from usul_worker.beat.model import (
    GENERATOR_VERSION,
    BeatParameters,
    LearnedDrums,
    ParameterError,
    Tempo,
    TempoUnit,
)
from usul_worker.beat.trap import has_trap_layer
from usul_worker.catalog import CatalogError, catalog, service_drum_model, service_kit
from usul_worker.config import REPO_ROOT
from usul_worker.export import export_beat
from usul_worker.kit import Kit, KitError, load_kit
from usul_worker.kit_comparison import write_kit_comparison
from usul_worker.listening_set import SCORE_SHEET, ListeningSetError, write_listening_set
from usul_worker.player_files import PlayerFilesError, write_player_files
from usul_worker.sampler import Sampler
from usul_worker.sound_test import TAKES, render_all, write_sound_test
from usul_worker.sound_test_checks import check_take, report
from usul_worker.style_file import load_style
from usul_worker.style_render import write_seeds
from usul_worker.synth_kit import DEFAULT_KIT
from usul_worker.usul_template import UsulTemplateError, load_usul, playable_usuls

OUTPUT_DIR = REPO_ROOT / "output"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="usul-beat", description="Generate 8 bar percussion beats.")
    commands = parser.add_subparsers(dest="command", required=True)

    one = commands.add_parser("generate", help="generate one beat as MIDI, WAV and JSON")
    one.add_argument("--usul", required=True, help=f"template id: {', '.join(playable_usuls())}")
    one.add_argument("--tempo", required=True, type=int, help="notes per minute, counted in --tempo-unit")
    one.add_argument(
        "--tempo-unit",
        required=True,
        choices=[unit.value for unit in TempoUnit],
        help="the note value that --tempo counts. A DAW shows quarter notes",
    )
    one.add_argument("--seed", required=True, type=int, help="0 to 4294967295")
    one.add_argument("--density", type=float, default=0.5, help="number of filler strokes, 0 to 1")
    one.add_argument("--variation", type=float, default=0.4, help="difference between bars, 0 to 1")
    one.add_argument("--groove", type=float, default=0.5, help="strength of the groove model, 0 to 1")
    one.add_argument("--groove-model", choices=sorted(GROOVE_MODELS), default="rule-based")
    one.add_argument("--drums", choices=("trap", "learned"), default="trap", help="4/4: who writes the kit")
    one.add_argument(
        "--drum-style", choices=("rock", "funk", "hiphop"), default="rock", help="of the learned drums"
    )
    one.add_argument("--name", help="file name without extension")
    one.add_argument("--out", type=Path, default=OUTPUT_DIR / "beats", help="output folder")

    many = commands.add_parser("listening-set", help="generate 5 beats per rhythm and a score sheet")
    many.add_argument("--out", type=Path, default=OUTPUT_DIR / f"listening-set-{GENERATOR_VERSION}")

    player = commands.add_parser("player-files", help="pattern comparison and click tracks for a player")
    player.add_argument("--out", type=Path, default=OUTPUT_DIR / "player-files")

    kits = commands.add_parser("kit-comparison", help="the same beats with every kit and mix preset")
    kits.add_argument("--out", type=Path, default=OUTPUT_DIR / "kit-comparison-2")

    sounds = commands.add_parser(
        "sound-test", help="rap loops and variants to judge the sound, see the design"
    )
    sounds.add_argument("--out", type=Path, default=OUTPUT_DIR / "sound-test-2")

    rhythm = commands.add_parser("rhythm", help="rap beats of one style from seeds, as audio and MIDI")
    rhythm.add_argument("--style", default="dark-atmos-draft")
    rhythm.add_argument("--seeds", type=_positive, default=8, help="seeds 1 to this number")
    rhythm.add_argument("--out", type=Path, default=OUTPUT_DIR / "rhythm-dark")

    kit_help = f"kit folder, or one of {', '.join(catalog().kits)}. Default: "
    one.add_argument("--kit", default=catalog().default_kit, help=kit_help + catalog().default_kit)
    one.add_argument(
        "--preset", help=f"none, or one of {', '.join(catalog().presets)}. Default: as in the studio"
    )
    for command in (many, player):
        command.add_argument("--kit", default=DEFAULT_KIT.name, help=kit_help + DEFAULT_KIT.name)
    return parser


def main(argv: list[str] | None = None) -> int:
    try:
        arguments = _parser().parse_args(argv)
        if arguments.command == "generate":
            _generate(arguments)
        elif arguments.command == "listening-set":
            _listening_set(arguments)
        elif arguments.command == "player-files":
            _player_files(arguments)
        elif arguments.command == "sound-test":
            _sound_test(arguments)
        elif arguments.command == "rhythm":
            _rhythm(arguments)
        else:
            level = write_kit_comparison(arguments.out)
            print(f"{arguments.out.resolve()}, all files at {level:.1f} LUFS")
    except (
        ParameterError,
        UsulTemplateError,
        KitError,
        CatalogError,
        ListeningSetError,
        PlayerFilesError,
        OSError,
    ) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


def _generate(arguments: argparse.Namespace) -> None:
    usul = load_usul(arguments.usul)
    parameters = BeatParameters(
        usul_id=usul.id,
        tempo=Tempo(arguments.tempo, TempoUnit(arguments.tempo_unit)),
        seed=arguments.seed,
        density=arguments.density,
        variation=arguments.variation,
        groove=arguments.groove,
    )
    learned = None
    if arguments.drums == "learned":
        model_id = next(entry.id for entry in catalog().drum_models.values() if entry.offered)
        learned = LearnedDrums(arguments.drum_style, model_id), service_drum_model(model_id)
    beat = generate_beat(usul, parameters, GROOVE_MODELS[arguments.groove_model], learned)
    if arguments.preset is None:
        beat = replace(beat, preset=catalog().preset_for(usul, arguments.kit))
    elif arguments.preset != "none":
        if not has_trap_layer(usul):
            raise ParameterError(f"{usul.id} has no trap drums, so it has no mix preset")
        beat = replace(beat, preset=catalog().preset(arguments.preset))
    name = arguments.name or f"{usul.id}-{arguments.tempo}-{arguments.tempo_unit}-seed{arguments.seed}"
    if learned and not arguments.name:
        name += f"-learned-{arguments.drum_style}"
    if Path(name).name != name:
        raise ParameterError(f"name must be a file name without a folder, got {name!r}")

    files = export_beat(beat, _sampler(arguments.kit), arguments.out, name)
    for path in (files.midi, files.wav, files.metadata):
        print(path.resolve())
    if not usul.verified_by_musician:
        print(f"Note: no musician has verified the template {usul.id} yet.")


def _listening_set(arguments: argparse.Namespace) -> None:
    files = write_listening_set(arguments.out, _sampler(arguments.kit))
    print(f"{len(files)} beats in {arguments.out.resolve()}")
    print(f"Scores: {(arguments.out / SCORE_SHEET).resolve()}")
    print("Note: no musician has verified the templates yet.")


def _player_files(arguments: argparse.Namespace) -> None:
    files = write_player_files(arguments.out, _kit(arguments.kit))
    print(f"Send, pattern comparison: {files.comparison.resolve()}")
    print(f"Send, click tracks:       {files.clicks.resolve()}")
    print(f"Do not send or open yet:  {files.answer_key.resolve()}")


def _sound_test(arguments: argparse.Namespace) -> None:
    rendered = render_all()
    write_sound_test(arguments.out, rendered)
    text = report({take: check_take(each, TAKES[take]) for take, each in rendered.items()})
    (arguments.out / "measurements.txt").write_text(text, encoding="utf-8", newline="\n")
    print(text)
    print(f"Files: {arguments.out.resolve()}")


def _rhythm(arguments: argparse.Namespace) -> None:
    style = load_style(arguments.style)
    print(write_seeds(arguments.out, style, range(1, arguments.seeds + 1)))
    print(f"Files: {arguments.out.resolve()}")


def _positive(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("at least 1")
    return value


def _kit(name: str) -> Kit:
    return service_kit(name) if name in catalog().kits else load_kit(Path(name))


def _sampler(kit: str) -> Sampler:
    return Sampler(_kit(kit))


if __name__ == "__main__":
    sys.exit(main())
