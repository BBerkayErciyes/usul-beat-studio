import { useSyncExternalStore } from "react";
import { useLanguage } from "../i18n/language.ts";
import type { Generator } from "./generator.ts";
import styles from "./Introduction.module.css";
import { INTRODUCTION } from "./texts.ts";

const REPOSITORY = "https://github.com/BBerkayErciyes/usul-beat-studio";

/** Says what this demo is and how far Python is. */
export function Introduction({ generator }: { generator: Generator }) {
  const { language } = useLanguage();
  const texts = INTRODUCTION[language];

  return (
    <section className={styles.introduction} aria-labelledby="introduction">
      <h2 id="introduction">{texts.title}</h2>
      <p>
        {texts.note}{" "}
        <a href={REPOSITORY} rel="noreferrer">
          {texts.source}
        </a>
        {", "}
        <a href="THIRD_PARTY_NOTICES.txt">{texts.licenses}</a>
      </p>
      <Loading generator={generator} />
    </section>
  );
}

function Loading({ generator }: { generator: Generator }) {
  const { t, language } = useLanguage();
  const texts = INTRODUCTION[language];
  const state = useSyncExternalStore(
    generator.subscribe,
    () => generator.state,
  );
  const percent =
    state.phase === "loading" ? Math.floor(state.share * 100) : 100;
  const isStarting = percent === 100;
  return (
    <div className={styles.loading}>
      {/* The number would be read aloud at every step, so only the changes of the state are announced. */}
      <p role="status">
        {state.phase === "ready"
          ? texts.ready
          : state.phase === "failed"
            ? texts.failed
            : isStarting && texts.starting}
      </p>
      {state.phase === "loading" && (
        <>
          {!isStarting && <p>{texts.loading(percent)}</p>}
          <progress
            aria-label={texts.starting}
            max={100}
            value={isStarting ? undefined : percent}
          />
        </>
      )}
      {state.phase === "failed" && (
        <button
          type="button"
          className="button"
          onClick={() => void generator.load().catch(() => {})}
        >
          {t.tryAgain}
        </button>
      )}
    </div>
  );
}
