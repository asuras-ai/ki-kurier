# KI-Kurier

## Run and check

- Hosted development requires Node.js 22+ and `npm ci`. Run `npm run build` before browser checks. `npm test` runs the Node suites, including the SQL migration against PGlite; `npm run test:db` selects SQL tests. Run one behavior with `node --test --test-name-pattern="domain" tests\policy.test.js`.
- `npm run test:browser` uses installed Edge and a temporary loopback preview server; select one with `npm run test:browser -- --grep "full workflow"`. Auth responses are fixtures, not live email verification. The game workflow test repositions the car but runs real workflow transitions.
- `npm run dev` needs the Vercel CLI and configured environment variables. The static preview (`node scripts\preview.mjs`) does not run the Auth API. README.md covers deployment and real-provider checks.

- Open `ki-kurier.html` directly in Edge or Chrome with WebGL enabled. The same file can be served over HTTP(S); it must also work offline when downloaded and opened as a `file:` URL.
- For a focused browser smoke test of photo selection, click **Bilder auswählen**, verify the send button is disabled with no photos selected, then select and deselect one photo and check that the count and button state follow.
- For a full playthrough, select damage photos, drive to Qapter, stop in the green ring until the scan starts, review the estimate, and return to the central office to import it. If a damaged part is missing, review sends you back to selection; resubmission scans in place without another outbound drive.

## Architecture

`ki-kurier.html` is both the source and the distributable. Inline CSS styles the DOM overlays and responsive touch controls, inline SVG definitions supply the damage-photo art, and an embedded Three.js r160 bundle exposes `THREE` to the final inline module. Edit the final module for game logic, not the vendored bundle. Keep assets and scripts self-contained so the file can be shared as a Teams attachment.

The hosted root wraps this file in an account shell (`src\online.js`) and a same-origin iframe. esbuild bundles only the shell, copying the original game to `dist`. Vercel `/api/login` privately resolves username to email; Supabase handles password verification and confirmation. Never put the service-role key in browser config. The database migration, not the form, enforces the carexpert domain and verified-player access.

Profiles and scores have no direct client access. Use the `get_leaderboard` and `submit_score` RPCs; scores bind to `auth.uid()`, not a client-provided account ID. The game emits `ki-kurier:started` and `ki-kurier:finished` messages; the bridge checks origin, frame, run ID, and account lifetime. Offline localStorage bests are never uploaded. Stored leaderboard times are integer milliseconds, with 3000 milliseconds per collision.

- `showStep()` switches between the DOM workflow screens (`choose`, `scan`, `review`, `import`). `drive()` enters `play`; `phase` distinguishes the outbound trip to `GOAL` from the return to `HOME`. `frame()` advances the scan or driving simulation; `update()` triggers the next workflow step after the car holds still in the destination ring. The driving timer advances only during driving.
- The city, vehicle and textures are generated in the browser. World coordinates use `x`/`z` for the ground plane. Register collidable scenery through `solid()` as well as creating its mesh: `solids` drives both collision checks and the minimap backdrop.

## Conventions

- Maintain `docs\README.md` and the relevant design, implementation and performance documents whenever behaviour, architecture or operational requirements change. Separate approved plans from shipped features and measured results; do not claim performance gains without recording the measurement conditions.

- e-Gutachten and Qapter Claims are simulated locally. `cases` indexes `photos`, and selection and damage checks use the same photo objects. Keep estimate amounts in integer cents, round the 19% tax in cents, and format displayed amounts via `money()` (`de-DE`, EUR). User-facing text is German.
- Keyboard and touch controls share `keys` via `KeyboardEvent.code` and the pad buttons' `data-key` values. Preserve input clearing on driving/workflow transitions and on window blur.
- The best time is stored under `kiKurierBest` in `localStorage`; play still works if storage is unavailable. Teams sharing uses a page link on non-loopback HTTP(S) hosts and attachment instructions for local use, with a manual-copy fallback.
