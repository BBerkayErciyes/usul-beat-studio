export type Section = {
  /** hook, verse_b, and so on. */
  name: string;
  /** Seconds from the start of the song. */
  start: number;
  bars: number;
};

export type SongInfo = {
  bpm: number;
  key: string;
  mode: string;
  seconds: number;
  sections: readonly Section[];
};

/** beat.json of a song. Null for a beat of the earlier usul studio, which has no sections. */
export function parseSongFile(data: ArrayBuffer): SongInfo | null {
  const file = JSON.parse(new TextDecoder().decode(data)) as {
    format_version?: number;
    bpm: number;
    key: string;
    mode: string;
    seconds: number;
    sections: { name: string; start_seconds: number; bars: number }[];
  };
  if (file.format_version !== 5 && file.format_version !== 6) return null;
  const { bpm, key, mode, seconds, sections } = file;
  return {
    bpm,
    key,
    mode,
    seconds,
    sections: sections.map(({ name, start_seconds, bars }) => ({
      name,
      start: start_seconds,
      bars,
    })),
  };
}

/** verse_b is a verse to a listener. */
export const sectionKind = (name: string) => name.split("_")[0];

/** 1:05 */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
