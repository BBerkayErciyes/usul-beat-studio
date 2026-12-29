"""The data of a style file as objects. Standard library only: the browser reads the same data as JSON."""

from usul_worker.beat.style import (
    Bass,
    Comp,
    Entry,
    Fill,
    Gap,
    Groove,
    Heard,
    Music,
    Palette,
    Progression,
    Roll,
    Section,
    Style,
    Writing,
)
from usul_worker.beat.writing import CHORDS, SCALES


def _tuples(value):
    return tuple(_tuples(each) for each in value) if isinstance(value, list) else value


def _bass(data: dict) -> Bass:
    if "figures" in data:
        figures = tuple(
            tuple((step, steps, degree, "slide" in rest) for step, steps, degree, *rest in figure)
            for figure in data["figures"]
        )
        return Bass((), 0, 0, 0, 1, {}, (), 0, {}, figures)
    return Bass(
        cells=_tuples(data.get("cells", [])),
        follow_chance=data["follow_chance"],
        between_chance=data["between_chance"],
        max_steps=data.get("max_steps", 0),
        min_steps=data.get("min_steps", 1),
        pitches=data["pitches"],
        slide_at=tuple(data["slide_at"]),
        slide_chance=data["slide_chance"],
        slide_to=data["slide_to"],
    )


def _gaps(data: list) -> tuple[Gap, ...]:
    return tuple(Gap(gap["bar"], gap["step"], gap["steps"], tuple(gap["tracks"])) for gap in data)


def _groove(data: dict) -> Groove:
    low, high = data["rolls_per_loop"]["min"], data["rolls_per_loop"]["max"]
    if low > high:
        raise ValueError("a range with its minimum above its maximum")
    return Groove(
        kick_cells=_tuples(data["kick_cells"]),
        kick_turns=_tuples(data["kick_turns"]),
        backbeat=_tuples(data["backbeat"]["cell"]),
        backbeat_lanes=tuple(data["backbeat"]["lanes"]),
        ghosts=_tuples(data["ghosts"]),
        hat_pulses=_tuples(data["hat_pulses"]),
        rolls=tuple(
            Roll(each["every"], each["steps"], tuple(each["velocity"]), tuple(each["tune"]))
            for each in data["rolls"]
        ),
        roll_starts=tuple(data["roll_starts"]),
        rolls_per_loop=(low, high),
        open_hats=_tuples(data["open_hats"]),
        percussion_lane=data["percussion"]["lane"],
        percussion=_tuples(data["percussion"]["cells"]),
        bass=_bass(data["bass"]),
        sounds={kind: tuple(ids) for kind, ids in data["sounds"].items()},
        colour=data.get("colour", "main"),
        kick_min_steps=data.get("kick_min_steps", 1),
        levels=data.get("levels", {}),
        swing=data.get("swing", 0),
        form=data.get("form", ""),
        answer=_tuples(data["backbeat"]["answer"]) if "answer" in data["backbeat"] else None,
        quiet=_tuples(data["backbeat"].get("quiet", [])),
        fills=tuple(
            Fill(each["start"], *(tuple(each.get(lane, [])) for lane in ("kick", "snare", "hats", "open")))
            for each in data.get("fills", [])
        ),
        drops=tuple(_gaps(each) for each in data.get("drops", [])),
        verse=data.get("verse", ""),
        late=data.get("late", {}),
    )


def _writing(data: dict) -> Writing:
    progressions = []
    for each in data["progressions"]:
        chords = tuple((root, kind) for root, kind in each["chords"])
        if each["mode"] not in SCALES or any(kind not in CHORDS for _, kind in chords):
            raise ValueError(f"a scale or a chord that does not exist: {each}")
        progressions.append(Progression(each["mode"], chords))
    palettes = tuple(
        Palette(**{key: tuple(value) if isinstance(value, list) else value for key, value in each.items()})
        for each in data["palettes"]
    )
    rhythms = {name: _tuples(notes) for name, notes in data["rhythms"].items()}
    comps = {
        name: tuple(Comp(s, n, v, str(w)) for s, n, v, w in hits) for name, hits in data["comps"].items()
    }
    for palette in palettes:
        if missing := set(palette.rhythms) - set(rhythms) | set(palette.comps) - set(comps):
            raise ValueError(f"a palette names patterns that do not exist: {sorted(missing)}")
        if bool(palette.keys) != bool(palette.comps):
            raise ValueError(f"keys and comps belong together: {palette}")
    return Writing(tuple(progressions), rhythms, comps, palettes, tuple(data["beds"]))


def _music(data: dict) -> Music:
    return Music(
        beds={name: _tuples(chords) for name, chords in data["beds"].items()},
        motif_track=data["motif_track"],
        motifs=_tuples(data["motifs"]),
        accents={name: _tuples(notes) for name, notes in data["accents"].items()},
        lift={name: _tuples(notes) for name, notes in data.get("lift", {}).items()},
        form=data.get("form", ""),
        hall_seconds=data.get("hall_seconds", 0),
        levels=data.get("levels", {}),
    )


def _entries(data: list) -> tuple[Entry, ...]:
    return tuple(
        Entry(each["section"], tuple(each.get("start", [])), tuple(each.get("end", []))) for each in data
    )


def parse_style(data: dict, style_id: str) -> Style:
    """From a validated file. Checks what a schema cannot."""
    if data["id"] != style_id:
        raise ValueError(f"the file of {style_id} says it is {data['id']}")
    if data["tempo"]["min"] > data["tempo"]["max"]:
        raise ValueError("a range with its minimum above its maximum")
    patches = data["patches"]["808"]
    grooves = {name: _groove(each) for name, each in data["grooves"].items()}
    unknown = {patch for groove in grooves.values() for patch in groove.sounds["808"]} - set(patches)
    if unknown:
        raise ValueError(f"808 patches that are not described: {sorted(unknown)}")
    heard = data.get("heard")
    named = {*data.get("auto", ()), *(heard["grooves"] if heard else ())}
    named |= {groove.verse for groove in grooves.values() if groove.verse}
    if missing := named - set(grooves):
        raise ValueError(f"grooves that do not exist: {sorted(missing)}")
    if tuple(data["choices"]["rhythm"]) != tuple(grooves):
        raise ValueError("the rhythms to choose from are not the grooves of the style")
    forms = data.get("forms", {})
    arrangements = [
        data["arrangement"],
        *data.get("longer", {}).values(),
        *(entries for form in forms.values() for entries in form.values()),
    ]
    unnamed = {entry["section"] for each in arrangements for entry in each} - set(data["sections"])
    if unnamed:
        raise ValueError(f"the arrangement names sections that do not exist: {sorted(unnamed)}")
    writing = _writing(data["writing"]) if "writing" in data else None
    if (writing is None) != ("music" in data):
        raise ValueError("a style has either finished music or the material to write it")
    music = {name: _music(each) for name, each in data.get("music", {}).items()}
    unformed = {each.form for each in music.values() if each.form} - set(forms)
    if unformed:
        raise ValueError(f"music names forms that do not exist: {sorted(unformed)}")
    given = data.get("auto", grooves)  # A chosen groove takes the music of the one that it replaces.
    uncoloured = {grooves[name].colour for name in given} - set(music)
    if uncoloured and writing is None:
        raise ValueError(f"grooves name music that does not exist: {sorted(uncoloured)}")
    return Style(
        id=data["id"],
        name=data["name"],
        streams=data.get("streams", data["id"]),
        tempo=(data["tempo"]["min"], data["tempo"]["max"]),
        mode=data["harmony"]["mode"],
        reference_tonic=data["harmony"].get("reference_tonic", 0),
        chord_roots=tuple(data["harmony"].get("chord_roots", ())),
        bass_range=tuple(data["bass_range"]),
        grooves=grooves,
        bass_patches=patches,
        pads=tuple(data.get("pads", [])),
        music=music,
        sections={
            name: Section(
                bars=each["bars"],
                tracks=tuple(each["tracks"]),
                voice_room=each.get("voice_room", False),
                filter=each.get("filter", ""),
                hats_from_bar=each.get("hats_from_bar", 0),
                drums_until_bar=each.get("drums_until_bar", 0),
                other_groove=each.get("other_groove", False),
                like_hook=each.get("like_hook", False),
                beats_from=each.get("beats_from", 0),
                answer_bars=tuple(each.get("answer_bars", [])),
                percussion_from_bar=each.get("percussion_from_bar", 0),
                breathe_bars=each.get("breathe_bars", 0),
                motif_turn=each.get("motif_turn", 0),
                turn_from_bar=each.get("turn_from_bar", 0),
                lifted=each.get("lifted", False),
                crash_bars=tuple(each.get("crash_bars", [])),
                gaps=_gaps(each.get("gaps", [])),
            )
            for name, each in data["sections"].items()
        },
        arrangement=_entries(data["arrangement"]),
        longer={length: _entries(each) for length, each in data.get("longer", {}).items()},
        hall_seconds=data["mix"]["hall_seconds"],
        lufs=data["mix"]["lufs"],
        writing=writing,
        auto=tuple(data.get("auto", ())),
        heard=Heard(tuple(heard["seeds"]), tuple(heard["grooves"]), heard["palettes"]) if heard else None,
        choices={layer: tuple(ids) for layer, ids in data.get("choices", {}).items()},
        forms={
            name: {length: _entries(entries) for length, entries in form.items()}
            for name, form in forms.items()
        },
    )
