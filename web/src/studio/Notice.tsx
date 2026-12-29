import type { ReactNode } from "react";
import { useTexts } from "../i18n/language.ts";
import type { Message } from "../i18n/messages.ts";
import styles from "./Notice.module.css";

/** What went wrong and what to do next. `children` are the buttons for it. */
export function Notice({
  message,
  children,
}: {
  message: Message;
  children?: ReactNode;
}) {
  const t = useTexts();
  return (
    <div className={styles.notice} role="alert">
      <h2>{message.title}</h2>
      <p>{message.text}</p>
      {message.code && <p className={styles.code}>{t.code(message.code)}</p>}
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  );
}
