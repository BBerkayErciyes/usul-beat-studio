"""The rhythm of a rap beat from a style and a seed: groove, tempo, key, sounds, drums and the 808.

Standard library only. Every decision has its own random stream, derived from the style, the seed and the name
of the decision. So a style can get another hi-hat roll without moving the kicks of any seed.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from random import Random

from usul_worker.beat.chance import chance, pick
from usul_worker.beat.song import BAR, STEP, Note, cut
from usul_worker.beat.style import Cell, Groove, Roll, Style
from usul_worker.beat.writing import SCALES, dealt, figured_bass, stream, written_for

BARS = 8
SNARE_STEP = 8  # Beat 3: the half time feel.
TONICS = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
ABOVE = {"root": 0, "fifth": 7, "octave": 12}
DRUMS = ("kick", "snare", "hats", "percussion")
RHYTHM = (*DRUMS, "808")


@dataclass(frozen=True)
class Beat:
    style_id: str
    seed: int
    groove: str
    bpm: int
    tonic: int  # Pitch class, 0 is C.
    mode: str
    # kick, snare, hat, 808. With written music also open (hat), lead, keys and second.
    sounds: Mapping[str, str]
    tracks: Mapping[str, tuple[Note, ...]]  # kick, snare, hats, percussion, 808.
    colour: str = "main"  # The music that goes with it. A chosen rhythm does not change it.

    @property
    def key(self) -> str:
        return f"{TONICS[self.tonic]} {self.mode.replace('_', ' ')}"


def groove_of(style: Style, seed: int, switched: bool = False) -> str:
    """Seeds that follow each other never share a groove: the grooves are dealt like a shuffled deck."""
    deck = list(style.auto or style.grooves)
    if style.heard and seed in style.heard.seeds:
        deck = list(style.heard.grooves)
    Random(f"{style.streams}:deck").shuffle(deck)
    return deck[(seed + (len(deck) // 2 if switched else 0)) % len(deck)]


def played(style: Style, seed: int, switched: bool, rhythm: str, verse: bool) -> str:
    """The groove of a section: the one of the seed or the chosen one, or what that one has for verses."""
    name = groove_of(style, seed, switched)
    if rhythm and not switched:
        name = rhythm
    elif rhythm == name:  # A beat switch goes to another groove.
        name = groove_of(style, seed)
    return (style.grooves[name].verse if verse else "") or name


def generate(
    style: Style,
    seed: int,
    *,
    block: int = 0,
    switched: bool = False,
    bpm: int | None = None,
    tonic: int | None = None,
    rhythm: str = "",
    verse: bool = False,
) -> Beat:
    """Eight bars. Another block has the same groove and sounds, with other turns, pickups, rolls and 808.
    A switched beat has another groove and other sounds at the same tempo and key.
    `bpm` and `tonic` replace what the seed would give. The rhythm stays the same. `rhythm` is a groove that
    plays instead of the one of the seed, with the sounds of the seed. A `verse` can have a groove of its own.
    """
    style = written_for(style, seed)
    part = " switch" if switched else ""

    def rng(name: str) -> Random:
        return stream(style, seed, name + part)

    def varied(name: str) -> Random:
        return rng(f"{name} {block}" if block else name)

    low, high = style.tempo
    if bpm is None:
        bpm = low + int(stream(style, seed, "tempo").random() * (high - low + 1))
    if tonic is None:
        tonic = int(stream(style, seed, "key").random() * 12)
    given = groove_of(style, seed, switched)
    name = played(style, seed, switched, rhythm, verse)
    groove = style.grooves[name]
    colour = style.grooves[given].colour
    sounds = {kind: pick(rng(f"sound {kind}"), ids) for kind, ids in style.grooves[given].sounds.items()}
    sounds |= style.music[colour].instruments
    kicks = _kicks(groove, rng("kick"), varied("turns"))
    roots = [_into(tonic + above, style.bass_range) for above in style.chord_roots]
    percussion = pick(rng("percussion"), groove.percussion)
    tracks = {
        "kick": _hits("kick", [(bar, step, 127 if step == 0 else 108) for bar, step in kicks]),
        "snare": _snares(groove, varied("snare")),
        "hats": _hats(groove, rng("hats"), varied("rolls"), varied("open hats")),
        "percussion": _hits(
            groove.percussion_lane,
            [(bar, step, 78) for bar in range(BARS) for step in percussion[bar % 2]],
        ),
        "808": _figures(style, seed, groove, varied("808"), tonic)
        if groove.bass.figures
        else _bass(groove, varied("808"), kicks, roots, SCALES[style.mode], tonic),
    }
    if groove.kick_min_steps > 1:  # After the 808, so that its notes stay where they are.
        tracks["kick"] = _apart(tracks["kick"], groove.kick_min_steps)
    if groove.fills:
        tracks |= _filled(groove, varied("fill"), tracks)
    if groove.drops:
        for gap in pick(varied("drop"), groove.drops):
            start = _at(gap.bar, gap.step)
            for track in gap.tracks:
                tracks[track] = cut(tracks[track], start, start + gap.steps * STEP)
    return Beat(style.id, seed, name, bpm, tonic, style.mode, sounds, tracks, colour)


def _figure[T](groove: Groove, rng: Random, figures: Sequence[T]) -> Callable[[int], T]:
    """Which of these plays in a bar: always the same one, or one for each letter of the form."""
    if not groove.form:
        only = pick(rng, figures)
        return lambda bar: only
    order = list(figures)
    rng.shuffle(order)
    return lambda bar: order[groove.letter(bar) % len(order)]


def _filled(groove: Groove, rng: Random, tracks: Mapping[str, tuple[Note, ...]]) -> dict:
    """The drums with fills that grow towards the next bar."""
    result = {name: tracks[name] for name in ("kick", "snare", "hats")}
    lanes = {"kick": ("kick",), "snare": groove.backbeat_lanes[:1], "hats": ("closed_hat", "open_hat")}
    for bar, probability in ((3, 0.35), (7, 0.8)):
        fill = pick(rng, groove.fills)
        if not chance(rng, probability):
            continue
        for name in result:
            notes = cut(result[name], _at(bar, fill.start), _at(bar + 1, 0))
            for lane in lanes[name]:
                steps = getattr(fill, "snare" if name == "snare" else lane)
                loud = 92 if name == "hats" else 118
                places = [
                    (bar, step, round(loud - 34 * (16 - step) / (16 - fill.start) + 8)) for step in steps
                ]
                notes += _hits(lane, places)
            result[name] = tuple(sorted(notes))
    return result


def _apart(kicks: tuple[Note, ...], steps: int) -> tuple[Note, ...]:
    """Kicks a step apart under one 808 note duck it again and again, which is heard as a stutter. The first
    beat of a bar always stays, also when the loop comes round.
    """
    kept: list[Note] = []
    for note in kicks:
        if kept and note.tick - kept[-1].tick < steps * STEP:
            if note.tick % BAR:
                continue
            kept.pop()
        kept.append(note)
    if len(kept) > 1 and kept[0].tick + BARS * BAR - kept[-1].tick < steps * STEP:
        kept.pop()
    return tuple(kept)


def _at(bar: int, step: float) -> int:
    return bar * BAR + round(step * STEP)


def _hits(lane: str, places: list[tuple[int, float, int]]) -> tuple[Note, ...]:
    return tuple(
        Note(_at(bar, step), STEP // 2, velocity=velocity, lane=lane) for bar, step, velocity in places
    )


def _kicks(groove: Groove, cell_rng: Random, turn_rng: Random) -> list[tuple[int, int]]:
    cell = _figure(groove, cell_rng, groove.kick_cells)
    turns = {3: pick(turn_rng, groove.kick_turns), 7: pick(turn_rng, groove.kick_turns)}
    return [(bar, step) for bar in range(BARS) for step in sorted({*cell(bar)[bar % 2], *turns.get(bar, ())})]


def _snares(groove: Groove, rng: Random) -> tuple[Note, ...]:
    backbeat = [(bar, step, 120) for bar in range(BARS) for step in groove.backbeat_of(bar)]
    ghosts = []
    for bar, probability in ((3, 0.3), (7, 0.75)):
        pickup = pick(rng, groove.ghosts)
        if chance(rng, probability):
            ghosts += [(bar, step, 88) for step in pickup if (bar, step, 120) not in backbeat]
    if groove.quiet:
        quiet: Cell = pick(rng, groove.quiet)
        taken = {(bar, step) for bar, step, _ in backbeat + ghosts}
        ghosts += [
            (bar, step, 66) for bar in range(BARS) for step in quiet[bar % 2] if (bar, step) not in taken
        ]
    main, *doubled = groove.backbeat_lanes
    # A second lane doubles the backbeat only, pickups are the first one alone.
    notes = _hits(main, sorted(backbeat + ghosts))
    for lane in doubled:
        notes += _hits(lane, backbeat)
    return notes


def _hats(groove: Groove, pulse_rng: Random, roll_rng: Random, open_rng: Random) -> tuple[Note, ...]:
    pulse = _figure(groove, pulse_rng, groove.hat_pulses)
    rolls = _rolls(groove, roll_rng)
    opened = pick(open_rng, groove.open_hats)
    covered = [(_at(bar, step), _at(bar, step + 2)) for bar, step in opened]
    busy = [(note.tick, note.tick + note.length) for note in rolls] + covered
    plain = [
        Note(
            _at(bar, step),
            STEP,
            velocity=104 if step % 4 == 0 else 74 if step % 2 == 0 else 60,
            lane="closed_hat",
        )
        for bar in range(BARS)
        for step in pulse(bar)
        if not any(start <= _at(bar, step) < end for start, end in busy)
    ]
    # A roll gives way to an open hat.
    rolls = [note for note in rolls if not any(start <= note.tick < end for start, end in covered)]
    open_hats = _hits("open_hat", [(bar, step, 96) for bar, step in opened])
    return tuple(sorted(plain + rolls + list(open_hats)))


def _rolls(groove: Groove, rng: Random) -> list[Note]:
    """Each roll in a bar of its own, the last bar always among them, and never the same twice in a row."""
    low, high = groove.rolls_per_loop
    count = low + int(rng.random() * (high - low + 1))
    free = list(range(BARS - 1))
    bars = [BARS - 1] if count else []
    while len(bars) < count and free:
        bars.append(free.pop(int(rng.random() * len(free))))

    notes: list[Note] = []
    before: Roll | None = None
    for bar in sorted(bars):
        roll = pick(rng, [each for each in groove.rolls if each != before] or list(groove.rolls))
        backbeat = groove.backbeat_of(bar)
        fitting = [
            start
            for start in groove.roll_starts
            if start + roll.steps <= 16 and not any(start <= hit < start + roll.steps for hit in backbeat)
        ]
        if not fitting:
            continue
        notes += roll_notes(bar, pick(rng, fitting), roll)
        before = roll
    return notes


def roll_notes(bar: int, start: int, roll: Roll, lane: str = "closed_hat") -> list[Note]:
    count = roll.steps * STEP // roll.every
    notes = []
    for number in range(count):
        part = number / max(count - 1, 1)
        notes.append(
            Note(
                _at(bar, start) + number * roll.every,
                roll.every,
                velocity=round(roll.velocity[0] + (roll.velocity[1] - roll.velocity[0]) * part),
                lane=lane,
                tune=roll.tune[0] + (roll.tune[1] - roll.tune[0]) * part,
            )
        )
    return notes


def _into(pitch_class: int, bounds: tuple[int, int]) -> int:
    """The note of this pitch class that is the lowest inside the range."""
    low = bounds[0]
    return low + (pitch_class - low) % 12


def _weighted(rng: Random, weights: Mapping[str, float]) -> str:
    left = rng.random() * sum(weights.values())
    for name, weight in weights.items():
        left -= weight
        if left < 0:
            return name
    return name


def _above(name: str, root: int, scale: tuple[int, ...], tonic: int) -> int:
    """`step` is the next note of the scale, the others are fixed distances."""
    if name != "step":
        return root + ABOVE[name]
    return next(pitch for pitch in range(root + 1, root + 4) if (pitch - tonic) % 12 in scale)


def _figures(style: Style, seed: int, groove: Groove, rng: Random, tonic: int) -> tuple[Note, ...]:
    """A written bass line. The last two bars of each half can have the answer of another figure."""
    figures = groove.bass.figures
    main = dealt(style, seed, "bass", figures)
    answer = pick(rng, figures)
    played = figured_bass(style, main, tonic, style.bass_range)
    answered = figured_bass(style, answer, tonic, style.bass_range)
    bars = {6, 7} if chance(rng, 0.7) else {2, 3, 6, 7}
    notes = [note for note in played if note[0] not in bars] + [note for note in answered if note[0] in bars]
    return tuple(
        Note(
            _at(bar, step),
            round(steps * STEP),
            pitch,
            100 if slide else 120 if step == 0 else 106,
            slide=slide,
        )
        for bar, step, steps, pitch, slide in sorted(notes)
    )


def _bass(
    groove: Groove,
    rng: Random,
    kicks: list[tuple[int, int]],
    roots: list[int],
    scale: tuple[int, ...],
    tonic: int,
) -> tuple[Note, ...]:
    """Notes start on kicks, sometimes between them, or where the groove says. A slide continues a note. Of
    eight roots each has one bar, of four each has two.
    """
    halves = [roots[2 * n : 2 * n + 2] if len(roots) == BARS else [roots[n]] * 2 for n in range(BARS // 2)]
    bass = groove.bass
    cells = _figure(groove, rng, bass.cells) if bass.cells else None
    notes: list[Note] = []
    for pair, both in enumerate(halves):
        chosen: list[float] = []  # Steps within the two bars.
        for half in (0, 1):
            if cells is not None:
                chosen += [half * 16 + step for step in cells(2 * pair)[half]]
                continue
            steps = [step for bar, step in kicks if bar == 2 * pair + half]
            picked = {0}
            for step in steps:
                if step and chance(rng, bass.follow_chance):
                    picked.add(step)
                between = step + 2
                if between < 16 and between not in steps and chance(rng, bass.between_chance):
                    picked.add(between)
            chosen += [half * 16 + step for step in sorted(picked)]

        starts: dict[float, tuple[int, bool]] = {}  # Step: pitch, slide.
        for step in chosen:
            above = "root" if step % 16 == 0 else _weighted(rng, bass.pitches)
            starts[step] = (_above(above, both[int(step // 16)], scale, tonic), False)
        for step in bass.slide_at:
            if chance(rng, bass.slide_chance):
                target = _above(_weighted(rng, bass.slide_to), both[step // 16], scale, tonic)
                starts[step] = (target, True)

        ordered: list[float] = []
        for step in sorted(starts):
            if starts[step][1] or not ordered or step - ordered[-1] >= bass.min_steps:
                ordered.append(step)
        before = 0  # The end of the note before, in steps.
        pitch_before = both[0]
        for number, step in enumerate(ordered):
            pitch, slide = starts[step]
            root = both[int(step // 16)]
            until = ordered[number + 1] if number + 1 < len(ordered) else 32
            # In the grooves with a form a short note is held when a slide goes on from it.
            held = groove.form and until < 32 and starts[until][1]
            if bass.max_steps and not held:
                until = min(until, step + bass.max_steps)
            slide = slide and number > 0 and before == step
            if slide and pitch == pitch_before:
                pitch = root if pitch != root else root + ABOVE["octave"]
            velocity = 100 if slide else 122 if step % 16 == 0 else 108
            start = _at(2 * pair, step)
            notes.append(Note(start, _at(2 * pair, until) - start, pitch, velocity, slide=slide))
            before, pitch_before = until, pitch
    return tuple(notes)
