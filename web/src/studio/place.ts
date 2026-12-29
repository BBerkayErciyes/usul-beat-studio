import { useSyncExternalStore } from "react";

const BEAT = "beat";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const listeners = new Set<() => void>();

const here = () => window.location.pathname + window.location.search;

function goTo(address: string) {
  if (address !== here()) window.history.pushState(null, "", address);
  listeners.forEach((listener) => listener());
}

const onPopState = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("popstate", onPopState);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0)
      window.removeEventListener("popstate", onPopState);
  };
}

export function openBeat(beat: string): void {
  const query = new URLSearchParams(window.location.search);
  query.set(BEAT, beat);
  goTo(`${window.location.pathname}?${query}`);
}

/** The open song lives in the address, so it survives a reload and the back button works. */
export function usePlace(): { beatId: string | null } {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  const beat = new URLSearchParams(search).get(BEAT);
  return { beatId: beat && UUID.test(beat) ? beat : null };
}
