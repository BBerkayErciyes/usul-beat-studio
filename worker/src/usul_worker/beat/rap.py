"""The rhythm of a rap loop from a style and a seed: tempo, key, sounds, drums and the 808.

Standard library only. Every decision has its own random stream, derived from the style, the seed and the name
of the decision. So a style can get another hi-hat roll without moving the kicks of any seed.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from random import Random

from usul_worker.beat.chance import chance, pick
from usul_worker.beat.song import BAR, STEP, Note
from usul_worker.beat.style import Bass, Drums, Roll, Style

BARS = 8
SNARE_STEP = 8  # Beat 3: the half time feel.
TONICS = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
ABOVE = {"root": 0, "fifth": 7, "octave": 12}


@dataclass(frozen=True)
class Beat:
    style_id: str
    seed: int
    bpm: int
    tonic: int  # Pitch class, 0 is C.
    mode: str
    sounds: Mapping[str, str]  # kick, snare, hat, 808.
    tracks: Mapping[str, tuple[Note, ...]]  # kick, snare, hats, percussion, 808.

    @property
    def key(self) -> str:
        return f"{TONICS[self.tonic]} {self.mode.replace('_', ' ')}"


def stream(style: Style, seed: int, name: str) -> Random:
    return Random(f"{style.id}:{seed}:{name}")


def generate(style: Style, seed: int) -> Beat:
    def rng(name: str) -> Random:
        return stream(style, seed, name)

    low, high = style.tempo
    bpm = low + int(rng("tempo").random() * (high - low + 1))
    tonic = int(rng("key").random() * 12)
    sounds = {kind: pick(rng(f"sound {kind}"), ids) for kind, ids in style.sounds.items()}
    kicks = _kicks(style.drums, rng("kick"))
    roots = [_into(tonic + above, style.bass.range) for above in style.chord_roots]
    tracks = {
        "kick": _hits("kick", [(bar, step, 127 if step == 0 else 108) for bar, step in kicks]),
        "snare": _snares(style.drums, rng("snare")),
        "hats": _hats(style.drums, rng("hats"), rng("rolls"), rng("open hats")),
        "percussion": _hits("snap", [(bar, step, 78) for bar, step in pick(rng("snaps"), style.drums.snaps)]),
        "808": _bass(style.bass, rng("808"), kicks, roots),
    }
    return Beat(style.id, seed, bpm, tonic, style.mode, sounds, tracks)


def _at(bar: int, step: float) -> int:
    return bar * BAR + round(step * STEP)


def _hits(lane: str, places: list[tuple[int, int, int]]) -> tuple[Note, ...]:
    return tuple(
        Note(_at(bar, step), STEP // 2, velocity=velocity, lane=lane) for bar, step, velocity in places
    )


def _kicks(drums: Drums, rng: Random) -> list[tuple[int, int]]:
    cell = pick(rng, drums.kick_cells)
    turns = {3: pick(rng, drums.kick_turns), 7: pick(rng, drums.kick_turns)}
    return [(bar, step) for bar in range(BARS) for step in sorted({*cell[bar % 2], *turns.get(bar, ())})]


def _snares(drums: Drums, rng: Random) -> tuple[Note, ...]:
    places = [(bar, SNARE_STEP, 120) for bar in range(BARS)]
    for bar, probability in ((3, 0.3), (7, 0.75)):
        pickup = pick(rng, drums.snare_pickups)
        if chance(rng, probability):
            places += [(bar, step, 88) for step in pickup]
    # The clap doubles the backbeat only, pickups are the snare alone.
    return _hits("snare", sorted(places)) + _hits("clap", places[:BARS])


def _hats(drums: Drums, pulse_rng: Random, roll_rng: Random, open_rng: Random) -> tuple[Note, ...]:
    pulse = pick(pulse_rng, drums.hat_pulses)
    rolls = _rolls(drums, roll_rng)
    opened = pick(open_rng, drums.open_hats)
    busy = [(note.tick, note.tick + note.length) for note in rolls]
    busy += [(_at(bar, step), _at(bar, step + 2)) for bar, step in opened]
    plain = [
        Note(
            _at(bar, step),
            STEP,
            velocity=104 if step % 4 == 0 else 74 if step % 2 == 0 else 60,
            lane="closed_hat",
        )
        for bar in range(BARS)
        for step in pulse
        if not any(start <= _at(bar, step) < end for start, end in busy)
    ]
    # A roll gives way to an open hat.
    covered = [(_at(bar, step), _at(bar, step + 2)) for bar, step in opened]
    rolls = [note for note in rolls if not any(start <= note.tick < end for start, end in covered)]
    open_hats = _hits("open_hat", [(bar, step, 96) for bar, step in opened])
    return tuple(sorted(plain + rolls + list(open_hats)))


def _rolls(drums: Drums, rng: Random) -> list[Note]:
    """Each roll in a bar of its own, the last bar always among them, and never the same twice in a row."""
    low, high = drums.rolls_per_loop
    count = low + int(rng.random() * (high - low + 1))
    free = list(range(BARS - 1))
    bars = [BARS - 1] if count else []
    while len(bars) < count and free:
        bars.append(free.pop(int(rng.random() * len(free))))

    notes: list[Note] = []
    before: Roll | None = None
    for bar in sorted(bars):
        roll = pick(rng, [each for each in drums.rolls if each != before])
        fitting = [
            start
            for start in drums.roll_starts
            if start + roll.steps <= SNARE_STEP or (start > SNARE_STEP and start + roll.steps <= 16)
        ]
        if not fitting:
            continue
        notes += _roll(bar, pick(rng, fitting), roll)
        before = roll
    return notes


def _roll(bar: int, start: int, roll: Roll) -> list[Note]:
    count = roll.steps * STEP // roll.every
    notes = []
    for number in range(count):
        part = number / max(count - 1, 1)
        notes.append(
            Note(
                _at(bar, start) + number * roll.every,
                roll.every,
                velocity=round(roll.velocity[0] + (roll.velocity[1] - roll.velocity[0]) * part),
                lane="closed_hat",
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


def _bass(bass: Bass, rng: Random, kicks: list[tuple[int, int]], roots: list[int]) -> tuple[Note, ...]:
    """Notes start on kicks, sometimes between them, and hold until the next one."""
    notes: list[Note] = []
    for pair, root in enumerate(roots):
        starts: list[tuple[int, int]] = []  # Step within the two bars, pitch.
        for half in (0, 1):
            steps = [step for bar, step in kicks if bar == 2 * pair + half]
            chosen = {0}
            for step in steps:
                if step and chance(rng, bass.follow_chance):
                    chosen.add(step)
                between = step + 2
                if between < 16 and between not in steps and chance(rng, bass.between_chance):
                    chosen.add(between)
            for step in sorted(chosen):
                above = "root" if step == 0 else _weighted(rng, bass.pitches)
                starts.append((half * 16 + step, root + ABOVE[above]))

        slide = None
        if chance(rng, bass.slide_chance):
            target = root + ABOVE[_weighted(rng, bass.slide_to)]
            starts = [(step, pitch) for step, pitch in starts if step < 30]
            slide = (30, target if target != starts[-1][1] else root)

        first = _at(2 * pair, 0)
        end = slide[0] if slide else 32
        for number, (step, pitch) in enumerate(starts):
            until = starts[number + 1][0] if number + 1 < len(starts) else end
            velocity = 122 if step % 16 == 0 else 108
            notes.append(Note(first + step * STEP, (until - step) * STEP, pitch, velocity))
        if slide:
            notes.append(Note(first + slide[0] * STEP, (32 - slide[0]) * STEP, slide[1], 100, slide=True))
    return tuple(notes)
