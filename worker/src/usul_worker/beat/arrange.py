"""A full song from a style and a seed: sections, their notes, and what happens between them.

Standard library only. The notes of a song already hold the drop-outs, the fills and the thinning of intro and
outro, so the MIDI file has them too. Risers, impacts, sweeps and tape stops are sound and belong to the
renderer.
"""

from collections.abc import Mapping
from dataclasses import dataclass, replace

from usul_worker.beat.rap import BARS, DRUMS, RHYTHM, Beat, generate, groove_of, played, roll_notes, stream
from usul_worker.beat.song import BAR, STEP, Loop, Note, cut
from usul_worker.beat.style import Entry, Gap, Roll, Section, Style
from usul_worker.beat.writing import written_for

# The lengths a song can have: a loop of the hook, or a full song of about this many minutes.
LENGTHS = ("loop", "2min", "3min", "4min")

# The roll that leads out of a section.
FILL = Roll(every=40, steps=4, velocity=(60, 116), tune=(-3, 4))
# The snare that builds up to a hook: 16th notes, then 32nds, louder and higher.
BUILD = (
    (8, Roll(every=120, steps=4, velocity=(46, 76), tune=(0, 1))),
    (12, Roll(every=60, steps=4, velocity=(78, 118), tune=(1, 4))),
)
# Soft percussion that joins in the second half of a verse: steps of an even and of an odd bar.
VERSE_PERCUSSION = ((6,), (6, 14))
ANSWER_VELOCITY = 64
BACKBEAT_VELOCITY = 120


@dataclass(frozen=True)
class Part:
    """One entry of the arrangement."""

    name: str
    section: Section
    entry: Entry
    start_bar: int
    beat: Beat  # The sounds and the groove that play here.
    tracks: Mapping[str, tuple[Note, ...]]  # Ticks from the start of the part.


@dataclass(frozen=True)
class Song:
    beat: Beat  # The hook.
    pad: str
    motif: int
    parts: tuple[Part, ...]
    # Of an edited song: the gain of each track, by other_groove. What is missing is measured, as always.
    gains: Mapping[bool, Mapping[str, float]] | None = None

    @property
    def bars(self) -> int:
        return sum(part.section.bars for part in self.parts)

    def flat(self) -> Loop:
        """All parts after each other, for the MIDI file."""
        tracks: dict[str, list[Note]] = {}
        for part in self.parts:
            for name, notes in part.tracks.items():
                moved = [replace(note, tick=note.tick + part.start_bar * BAR) for note in notes]
                tracks.setdefault(name, []).extend(moved)
        return Loop(
            f"{self.beat.style_id}-{self.beat.seed}",
            f"seed {self.beat.seed}",
            self.beat.bpm,
            self.bars,
            {name: tuple(notes) for name, notes in tracks.items()},
        )


def shift_of(style: Style, tonic: int) -> int:
    """The shorter way from the key of the music, at most 6 half steps, so that the registers stay."""
    return (tonic - style.reference_tonic + 6) % 12 - 6


def motif_of(style: Style, seed: int, colour: str, switched: bool = False) -> int:
    of = style.music[colour]
    count = len(of.motifs)
    first = int(stream(style, seed, "motif").random() * count) if of.opening is None else of.opening
    return (first + 1) % count if switched else first


def music(
    style: Style, colour: str, tonic: int, motif: int, bars: int, *, turn_from: int = 0, lifted: bool = False
) -> dict[str, tuple[Note, ...]]:
    """Every harmony track over this many bars: the eight written bars again and again. From bar `turn_from`
    on the next motif plays, over the same chords. `lifted` adds the layers that only such sections have.
    """
    of = style.music[colour]
    shift = shift_of(style, tonic)
    written: dict[str, list[tuple]] = {}
    for name, chords in of.beds.items():
        if len(chords) == 1:  # One chord under everything, as a drone.
            written[name] = [(0, 0, 16 * BARS, pitch) for pitch in chords[0]]
        else:
            each = BARS // len(chords)  # Bars of a chord.
            written[name] = [
                (each * number, 0, 16 * each, pitch) for number, chord in enumerate(chords) for pitch in chord
            ]
    written[of.motif_track] = list(of.motifs[motif])
    for name, notes in (*of.accents.items(), *(of.lift.items() if lifted else ())):
        written[name] = [*written.get(name, []), *notes]
    turned = of.motifs[(motif + 1) % len(of.motifs)]

    if turn_from:
        written[of.motif_track] = [note for note in written[of.motif_track] if note[0] < turn_from]
        written[of.motif_track] += [note for note in turned if note[0] >= turn_from]

    result = {}
    for name, notes in written.items():
        result[name] = tuple(
            Note(
                (repeat * BARS + bar) * BAR + round(step * STEP),
                round(steps * STEP),
                pitch + shift,
                velocity[0] if velocity else 100,
            )
            for repeat in range((bars + BARS - 1) // BARS)
            for bar, step, steps, pitch, *velocity in notes
            if repeat * BARS + bar < bars
        )
    return result


def swung(notes: tuple[Note, ...], swing: float) -> tuple[Note, ...]:
    """Every second 16th note comes later, and what lies between moves with it. Eighths stay."""

    def moved(tick: int) -> int:
        pair, at = divmod(tick, 2 * STEP)
        late = swing * STEP
        if at <= STEP:
            return pair * 2 * STEP + round(at * (STEP + late) / STEP)
        return pair * 2 * STEP + round(STEP + late + (at - STEP) * (STEP - late) / STEP)

    result = []
    for note in notes:
        tick = moved(note.tick)
        result.append(replace(note, tick=tick, length=max(moved(note.tick + note.length) - tick, 1)))
    return tuple(result)


def gaps_of(section: Section, entry: Entry) -> tuple[Gap, ...]:
    gaps = section.gaps
    if "drop" in entry.end:  # The last beat without drums and 808.
        gaps += (Gap(section.bars - 1, 12, 4, RHYTHM),)
    if section.drums_until_bar:
        steps = 16 * (section.bars - section.drums_until_bar)
        gaps += (Gap(section.drums_until_bar, 0, steps, RHYTHM),)
    if section.hats_from_bar:
        gaps += (Gap(0, 0, 16 * section.hats_from_bar, ("hats",)),)
    return gaps


def _part(
    style: Style,
    seed: int,
    entry: Entry,
    start: int,
    take: int,
    bpm: int | None,
    tonic: int | None,
    rhythm: str,
) -> Part:
    """`take` counts how often this section has been played: a verse gets other rolls every time."""
    section = style.sections[entry.section]
    switched = section.other_groove
    is_verse = entry.section.startswith("verse")
    groove = style.grooves[played(style, seed, switched, rhythm, is_verse)]
    as_hook = entry.section == "hook" or section.like_hook
    first = section.beats_from + 2 * take + 1
    if groove.form and entry.section != "hook" and section.like_hook:
        # The kick stays, the 808, the fills and the stops are others.
        as_hook, first = False, 100 + start
    blocks = [
        generate(
            style,
            seed,
            switched=switched,
            block=0 if as_hook else first + number,
            bpm=bpm,
            tonic=tonic,
            rhythm=rhythm,
            verse=is_verse,
        )
        for number in range((section.bars + BARS - 1) // BARS)
    ]
    tracks: dict[str, list[Note]] = {}
    for number, block in enumerate(blocks):
        for name, notes in block.tracks.items():
            moved = [replace(note, tick=note.tick + number * BARS * BAR) for note in notes]
            tracks.setdefault(name, []).extend(moved)
    total = section.bars * BAR
    colour = blocks[0].colour
    motif = motif_of(style, seed, colour, switched) + section.motif_turn
    motif %= len(style.music[colour].motifs)
    tracks |= music(
        style,
        colour,
        blocks[0].tonic,
        motif,
        section.bars,
        turn_from=section.turn_from_bar,
        lifted=section.lifted,
    )
    if section.voice_room:
        track = style.music[colour].motif_track
        tracks[track] = list(_answers(tracks.get(track, []), section.answer_bars))
    if section.percussion_from_bar and groove.form:
        quiet_until = section.percussion_from_bar * BAR
        tracks["percussion"] = [note for note in tracks["percussion"] if note.tick >= quiet_until]
    elif section.percussion_from_bar:
        tracks["percussion"] = [
            Note(bar * BAR + step * STEP, STEP // 2, velocity=60, lane=groove.percussion_lane)
            for bar in range(section.percussion_from_bar, section.bars)
            for step in VERSE_PERCUSSION[bar % 2]
        ]
    kept = {
        name: tuple(note for note in sorted(tracks[name]) if note.tick < total)
        for name in section.tracks
        if name in tracks
    }

    if "fill" in entry.end and "hats" in kept:
        last = section.bars - 1
        kept["hats"] = cut(kept["hats"], last * BAR + 12 * STEP, total)
        kept["hats"] += tuple(roll_notes(last, 12, FILL))
        if "snare" in kept:
            pickups = roll_notes(last, 14, replace(FILL, every=60, steps=2, tune=(0, 0)), "snare")
            kept["snare"] = tuple(sorted(cut(kept["snare"], last * BAR + 14 * STEP, total) + tuple(pickups)))
    if section.drums_until_bar:
        _end_cleanly(kept, section.drums_until_bar)
    for gap in gaps_of(section, entry):
        start_tick = gap.bar * BAR + gap.step * STEP
        for name in gap.tracks:
            if name in kept:
                kept[name] = cut(kept[name], start_tick, start_tick + gap.steps * STEP)
    if "roll" in entry.end:  # After the drop: the snare alone carries into the hook.
        last = section.bars - 1
        rolled = [note for step, roll in BUILD for note in roll_notes(last, step, roll, "snare")]
        before = cut(kept.get("snare", ()), last * BAR + 8 * STEP, total)
        kept["snare"] = tuple(sorted(before + tuple(rolled)))
    if groove.swing:
        kept = {name: swung(notes, groove.swing) for name, notes in kept.items()}
    for name, ticks in groove.late.items():
        kept[name] = tuple(replace(note, tick=note.tick + ticks) for note in kept.get(name, ()))
    return Part(
        entry.section,
        section,
        entry,
        start,
        blocks[0],
        {name: notes for name, notes in kept.items() if notes},
    )


def _end_cleanly(kept: dict[str, tuple[Note, ...]], bar: int) -> None:
    """Pickups lead into a next bar. When the drums stop there, the last of them is heard as a lone click. So
    the bar before has no roll, and after its third beat only the backbeat.
    """
    start = (bar - 1) * BAR
    last_beat = start + 12 * STEP
    for name in RHYTHM:
        notes = kept.get(name, ())
        kept[name] = tuple(
            note
            for note in notes
            if (
                note.tick < last_beat
                and not (
                    name == "hats" and note.tick >= start and note.length < STEP and note.lane != "open_hat"
                )
            )
            or (name == "snare" and note.velocity >= BACKBEAT_VELOCITY)
        )


def _answers(notes: list[Note], bars: tuple[int, ...]) -> tuple[Note, ...]:
    """The first bar of the motif that has notes, quietly, in the given bars and nowhere else."""
    if not notes or not bars:
        return ()
    first = min(note.tick for note in notes) // BAR
    phrase = [note for note in notes if note.tick // BAR == first]
    return tuple(
        replace(
            note,
            tick=note.tick + (bar - first) * BAR,
            length=min(note.length, BAR - note.tick % BAR),
            velocity=ANSWER_VELOCITY,
        )
        for bar in bars
        for note in phrase
    )


def compose(
    style: Style,
    seed: int,
    length: str = "2min",
    *,
    bpm: int | None = None,
    tonic: int | None = None,
    rhythm: str = "",
) -> Song:
    """A loop is the hook alone, without what leads into or out of it. `bpm` and `tonic` replace what the
    seed would give and leave the rhythm as it is. `rhythm` names a groove for drums and 808. Music, sounds,
    tempo and key stay those of the seed.
    """
    style = written_for(style, seed)
    if length == "loop":
        arrangement: tuple[Entry, ...] = (Entry("hook"),)
    else:
        arrangement = style.arrangement_of(style.grooves[groove_of(style, seed)].colour, length)
    parts, start, takes = [], 0, {}
    for entry in arrangement:
        take = takes.get(entry.section, 0)
        takes[entry.section] = take + 1
        parts.append(_part(style, seed, entry, start, take, bpm, tonic, rhythm))
        start += style.sections[entry.section].bars
    hook = generate(style, seed, bpm=bpm, tonic=tonic, rhythm=rhythm)
    pad = style.pads[int(stream(style, seed, "pad").random() * len(style.pads))] if style.pads else ""
    motif = motif_of(style, seed, hook.colour)
    return Song(hook, pad, motif, tuple(parts))


def drums_of(beat: Beat) -> dict[str, tuple[Note, ...]]:
    return {name: beat.tracks[name] for name in DRUMS}
