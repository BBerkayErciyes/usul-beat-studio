import type { PlayerState } from "../audio/player.ts";
import { useTexts } from "../i18n/language.ts";
import styles from "./PlayButton.module.css";

type Props = { state: PlayerState; ready: boolean; onClick: () => void };

export function PlayButton({ state, ready, onClick }: Props) {
  const t = useTexts();
  const isPlaying = state !== "stopped";
  return (
    <button
      type="button"
      className={styles.play}
      aria-keyshortcuts="Space"
      disabled={!ready}
      onClick={onClick}
    >
      <svg viewBox="-12 -12 24 24" aria-hidden="true">
        <path d={isPlaying ? "M-7-7H7V7H-7Z" : "M-5-9L10 0L-5 9Z"} />
      </svg>
      {isPlaying ? t.stop : ready ? t.play : t.loadingSound}
    </button>
  );
}
