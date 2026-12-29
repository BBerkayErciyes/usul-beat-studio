import { useEffect, useEffectEvent } from "react";

/** Whether the focused element needs the space key for itself. */
export function needsSpace(
  target: EventTarget | null,
  focusedByKeyboard: boolean,
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // In the grid, Enter changes a stroke and space plays.
  if (target.matches("[data-cell]")) return false;
  if (target.isContentEditable || target.matches("textarea, select"))
    return true;
  if (target.matches("input:not([type=range], [type=radio], [type=checkbox])"))
    return true;
  // A control that was reached with the keyboard keeps its key. After a mouse click, space means play again.
  return (
    focusedByKeyboard &&
    target.matches("button, summary, input:not([type=range])")
  );
}

export function useSpaceKey(action: () => void): void {
  const act = useEffectEvent(action);
  useEffect(() => {
    let used = false;
    // This has to be noted before the key: with the first key, a browser also calls a clicked button focus-visible.
    let byKeyboard = document.activeElement?.matches(":focus-visible") ?? false;
    const focus = (event: FocusEvent) => {
      byKeyboard =
        event.target instanceof Element &&
        event.target.matches(":focus-visible");
    };
    const pointer = () => {
      byKeyboard = false;
    };
    const down = (event: KeyboardEvent) => {
      if (
        event.code !== "Space" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (
        needsSpace(event.target, byKeyboard) ||
        document.querySelector("dialog[open]")
      )
        return;
      event.preventDefault();
      used = true;
      if (!event.repeat) act();
    };
    // A button is clicked when the key goes up.
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space" && used) event.preventDefault();
      used = false;
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    window.addEventListener("focusin", focus, { signal });
    window.addEventListener("pointerdown", pointer, { signal });
    window.addEventListener("keydown", down, { signal });
    window.addEventListener("keyup", up, { signal });
    return () => listeners.abort();
  }, []);
}
