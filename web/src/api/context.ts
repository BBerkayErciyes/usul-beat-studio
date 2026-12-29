import { createContext, use } from "react";
import type { BeatApi } from "./beatApi.ts";

export const ApiContext = createContext<BeatApi | null>(null);

export function useApi(): BeatApi {
  const api = use(ApiContext);
  if (!api) throw new Error("ApiContext is missing");
  return api;
}
