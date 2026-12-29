# Publishing the static demo

Prepared, not done. Nothing is published before the [release checklist](validation/release-checklist.md) is answered.

**Host: Cloudflare Pages, free plan.** It is the only common free host considered here that both applies our `_headers` file,
which the content security policy needs, and documents that it compresses `application/wasm`, without which the first beat would
cost 15 MB instead of 9 MB. GitHub Pages cannot set headers and needs a paid plan for a private repository.

Limits of the plan that matter: 25 MiB for one file (our largest is 9.6 MB), 20,000 files (we have about 30), 100 header
rules (we have 5). Read in Cloudflare's documentation on 2026-12-28.

## Steps

These steps need an account and publish the demo. They are for the owner of the project.

1. Answer the release checklist.
2. Build and test: `cd web; npm ci; npm run build:demo; npm run test:demo`
3. `npx wrangler@4.177.0 login`, then
   `npx wrangler@4.177.0 pages deploy dist-demo --project-name <name>`. The demo is then at
   `https://<name>.pages.dev`. Anybody with the address can open it.
4. Check the live page:
   - `curl.exe -sI https://<name>.pages.dev/` shows `Content-Security-Policy` with `wasm-unsafe-eval`
   - `curl.exe -sI -H "Accept-Encoding: gzip, br" https://<name>.pages.dev/pyodide/314.0.8/pyodide.asm.wasm` shows
     `Content-Encoding` and `Content-Type: application/wasm`
   - Make, play and download a loop and a 2 minute song. The console of the browser shows no error
5. Turn off Web Analytics and every other script that the host could add. The page says nothing about tracking because there is
   none, and the security policy would block such a script.
6. Replace the line "Live demo: TODO" in the [README](../README.md).

The page links to the repository. While that is private, visitors get a 404 there.

## Other hosts

`dist-demo` is a folder of files with relative addresses, so any static host works, also under a sub path. It must

- send the headers in `_headers`. Netlify reads the same format,
- serve `.mjs` as JavaScript and `.wasm` as `application/wasm`, and compress both.

`node scripts/serve-demo.mjs --port 15175 --path /some/path/` does the same locally.
