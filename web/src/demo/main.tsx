import "@fontsource-variable/archivo/wdth.css";
import "../styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../App.tsx";
import { browserStore } from "./beatStore.ts";
import { demoApi, DEMO_LENGTHS } from "./demoApi.ts";
import { demoData } from "./demoData.ts";
import { Generator } from "./generator.ts";
import { Introduction } from "./Introduction.tsx";
import { STUDIO_TEXTS } from "./texts.ts";

const data = demoData();
const generator = new Generator(async () => {
  const { python, core } = await data();
  const address = (path: string) => new URL(path, document.baseURI).href;
  return {
    python: address(python.path),
    core: address(core),
    bytes: python.bytes,
  };
});
const api = demoApi({ data, generator, store: browserStore() });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App
      api={api}
      texts={STUDIO_TEXTS}
      lengths={DEMO_LENGTHS}
      introduction={<Introduction generator={generator} />}
    />
  </StrictMode>,
);

// Python loads in the background. A failure is shown in the introduction.
void generator.load().catch(() => {});
