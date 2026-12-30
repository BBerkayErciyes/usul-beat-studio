package io.github.bberkayerciyes.usulbeat.job;

import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;

/**
 * The song of beat.render.requested.v4, checked before it is stored. The worker checks the same
 * with the schema and edited.py, and the examples in contracts/ hold both to the same answers.
 */
final class SongRules {

  static final int MAX_NOTES = 10_000;

  private static final int BAR = 1920;
  private static final int MAX_ENTRIES = 32;
  private static final int MAX_PARTS = 64;
  private static final int MAX_NAME = 64;
  private static final double MAX_GAIN = 1000;
  private static final double MAX_TUNE = 24;
  private static final Pattern NAME = Pattern.compile("[a-z0-9]+([-_][a-z0-9]+)*");
  private static final Set<String> DRUMS = Set.of("kick", "snare", "hats", "percussion");
  private static final String BASS = "808";
  private static final String HOOK = "hook";
  private static final List<String> KEYS = List.of(CreateJobRequest.KEYS.split("\\|"));

  private int notes;

  private SongRules() {}

  /** Throws an INVALID_SONG that names the place. */
  static void check(JsonNode song, SongSettings settings) {
    new SongRules().song(song, settings);
  }

  private void song(JsonNode song, SongSettings settings) {
    fields(song, "song", "formatVersion", "beat", "pad", "song", "loop");
    whole(song.get("formatVersion"), "formatVersion", 1, 1);
    JsonNode beat = song.get("beat");
    fields(beat, "beat", "bpm", "tonic", "mode", "groove", "sounds");
    whole(beat.get("bpm"), "bpm", 40, 240);
    whole(beat.get("tonic"), "tonic", 0, KEYS.size() - 1);
    name(beat.get("mode"), "mode");
    name(beat.get("groove"), "groove");
    entries(beat.get("sounds"), "sounds", sound -> name(sound, "sounds"));
    require(
        beat.get("bpm").intValue() == settings.bpm()
            && KEYS.get(beat.get("tonic").intValue()).equals(settings.key()),
        "beat: tempo and key belong to the song and cannot be edited");
    require(isText(song.get("pad"), true), "pad: not a name");
    parts(song.get("song"), "song");
    JsonNode loop = song.get("loop");
    boolean isLoop = settings.length() == SongLength.LOOP;
    require(loop.isNull() == isLoop, "loop: a song has one next to it, and a loop has none");
    if (!isLoop) {
      parts(loop, "loop");
    }
    require(notes <= MAX_NOTES, "more than " + MAX_NOTES + " notes");
  }

  private void parts(JsonNode of, String where) {
    fields(of, where, "gains", "parts");
    fields(of.get("gains"), where + " gains", "main", "switch");
    for (JsonNode gains : of.get("gains")) {
      entries(gains, where + " gains", gain -> number(gain, where + " gains", 0, MAX_GAIN));
    }
    JsonNode parts = of.get("parts");
    require(
        parts.isArray() && !parts.isEmpty() && parts.size() <= MAX_PARTS,
        where + ": 1 to " + MAX_PARTS + " parts");
    boolean plays = false;
    boolean hasHook = false;
    for (int number = 0; number < parts.size(); number++) {
      int before = notes;
      part(parts.get(number), where + " part " + (number + 1));
      // The first hook decides the loudness of the song.
      if (!hasHook && HOOK.equals(parts.get(number).get("name").stringValue())) {
        hasHook = true;
        plays = notes > before;
      }
    }
    require(plays, where + ": the hook has nothing to play");
  }

  private void part(JsonNode part, String where) {
    fields(
        part,
        where,
        "name",
        "bars",
        "start",
        "end",
        "voiceRoom",
        "filter",
        "breatheBars",
        "crashBars",
        "switched",
        "groove",
        "colour",
        "sounds",
        "swing",
        "late",
        "tracks");
    for (String field : List.of("name", "groove", "colour")) {
      name(part.get(field), where + " " + field);
    }
    whole(part.get("bars"), where + " bars", 1, 64);
    oneOf(part.get("start"), where + " start", Set.of("impact", "boom", "crash"));
    oneOf(
        part.get("end"),
        where + " end",
        Set.of("riser", "reverse", "swell", "drop", "roll", "fill", "sweep", "stop"));
    require(
        part.get("voiceRoom").isBoolean() && part.get("switched").isBoolean(),
        where + ": voiceRoom and switched are true or false");
    JsonNode filter = part.get("filter");
    require(
        filter.isString() && Set.of("", "opens", "closes").contains(filter.stringValue()),
        where + " filter: unknown");
    whole(part.get("breatheBars"), where + " breatheBars", 0, 64);
    JsonNode crashes = part.get("crashBars");
    require(crashes.isArray() && crashes.size() <= 64, where + " crashBars: not a list");
    crashes.forEach(bar -> whole(bar, where + " crashBars", 0, 63));
    entries(part.get("sounds"), where + " sounds", sound -> name(sound, where + " sounds"));
    number(part.get("swing"), where + " swing", 0, 1);
    entries(part.get("late"), where + " late", late -> whole(late, where + " late", -120, 120));

    int end = part.get("bars").intValue() * BAR;
    JsonNode tracks = part.get("tracks");
    entries(tracks, where + " tracks", track -> require(track.isArray(), where + ": no notes"));
    tracks.properties().forEach(track -> track(track.getKey(), track.getValue(), end, where));
  }

  private void track(String track, JsonNode of, int end, String part) {
    String where = part + ", " + track;
    long before = -1;
    for (JsonNode note : of) {
      require(note.isArray() && note.size() == 7, where + ": a note has 7 values");
      whole(note.get(0), where + " tick", 0, end - 1);
      whole(note.get(1), where + " length", 1, 64 * BAR);
      whole(note.get(2), where + " pitch", 0, 127);
      whole(note.get(3), where + " velocity", 1, 127);
      require(isText(note.get(4), true), where + ": the lane is not a name");
      require(note.get(5).isBoolean(), where + ": slide is true or false");
      number(note.get(6), where + " tune", -MAX_TUNE, MAX_TUNE);

      boolean slides = note.get(5).booleanValue();
      require(
          DRUMS.contains(track) != note.get(4).stringValue().isEmpty(),
          where + ": a drum has a lane, and nothing else has");
      require(!slides || track.equals(BASS), where + ": only the 808 can slide");
      if (track.equals(BASS)) {
        long start = note.get(0).longValue();
        require(start >= before, where + ": two notes at the same time");
        require(
            !slides || start == before, where + ": a slide needs a note that ends where it starts");
        before = start + note.get(1).longValue();
      }
      notes++;
    }
  }

  private static void fields(JsonNode of, String where, String... names) {
    require(
        of != null && of.isObject() && of.size() == names.length,
        where + ": not the fields " + String.join(", ", names));
    for (String name : names) {
      require(of.has(name), where + ": " + name + " is missing");
    }
  }

  private static void entries(JsonNode of, String where, Consumer<JsonNode> check) {
    require(of.isObject() && of.size() <= MAX_ENTRIES, where + ": not an object, or too long");
    of.properties()
        .forEach(entry -> {
          require(isName(entry.getKey()), where + ": not a name");
          check.accept(entry.getValue());
        });
  }

  private static void oneOf(JsonNode of, String where, Set<String> known) {
    require(of.isArray() && of.size() <= known.size(), where + ": not a list");
    of.forEach(each ->
        require(each.isString() && known.contains(each.stringValue()), where + ": unknown"));
  }

  private static void whole(JsonNode of, String where, int low, int high) {
    require(of.isIntegralNumber(), where + ": not a whole number");
    number(of, where, low, high);
  }

  private static void number(JsonNode of, String where, double low, double high) {
    require(
        of.isNumber() && of.doubleValue() >= low && of.doubleValue() <= high,
        where + ": outside of " + low + " to " + high);
  }

  private static void name(JsonNode of, String where) {
    require(isText(of, false), where + ": not a name");
  }

  private static boolean isText(JsonNode of, boolean canBeEmpty) {
    return of.isString()
        && (isName(of.stringValue()) || (canBeEmpty && of.stringValue().isEmpty()));
  }

  private static boolean isName(String text) {
    return text.length() <= MAX_NAME && NAME.matcher(text).matches();
  }

  private static void require(boolean fulfilled, String problem) {
    if (!fulfilled) {
      throw ApiException.invalid("INVALID_SONG", problem);
    }
  }
}
