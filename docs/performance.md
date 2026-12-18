# Classic baseline and benchmark

Task 1 recorded the reference for later HUD, tuning and performance changes.
No game code, quality setting or performance optimization changed. The Classic
game comes from `38e07afd169f72be8e8cd631af6c4ad85bd57f0e`; its HTML blob
(`d7960e2570340fa507b4144c85698fb3a4a22c6c`) also matches Task 1's base `bb9b366`.

## Repeat the checks

Run from the worktree with Node.js, project dependencies and installed Edge:

```powershell
npm run build
npm test
npm run test:browser -- --grep 'Classic|full workflow|offline file'
```

The Classic parity test loads the pinned Git blob and the current standalone HTML
into fresh browser pages in the same Edge session. It compares exact simulation
checkpoints and four renderer-only PNG hashes. If working in a shallow clone,
make the reference commit available locally first.

To save comparison artifacts, set `$artifacts` to an existing session artifact
directory **outside the checkout**. Use `cmd.exe` for byte-preserving redirection
when exporting the reference from Windows PowerShell:

```powershell
$reference = Join-Path $artifacts 'classic-38e07af.html'
cmd.exe /d /s /c "git cat-file blob 38e07afd169f72be8e8cd631af6c4ad85bd57f0e:ki-kurier.html > `"$reference`""
git hash-object $reference
$baseline = Join-Path $artifacts 'baseline.json'
$candidate = Join-Path $artifacts 'candidate.json'
node scripts\benchmark-game.mjs --source $reference --output $baseline --capture-only
node scripts\benchmark-game.mjs --source .\ki-kurier.html --output $candidate --capture-only
```

Use the parity test after tuning extraction and inspect the side-by-side
`launch`, `acceleration`, `turn` and `return` images
(`baseline.json.<name>.png` and `candidate.json.<name>.png`). The JSON carries
camera positions, quaternions and hashes. Compare images only with matching
browser, backend, fonts, viewport and render settings. The PNGs come directly
from the WebGL drawing buffer: the DOM HUD is not in them and requires its own
layout tests. The deterministic scenario feeds 10 ms ticks to the production
frame loop with a fixed clock and the scene's seeded PRNG. Physics substeps,
wheel roll, chase-camera updates and scan progression run through that loop.
It stages a collision and positions the car at each ring to exercise real
arrival, review, return, finish and restart transitions; it is not a complete
navigated lap. Captures read the last fully rendered checkpoint without an
extra render or camera reset.

For performance comparisons, omit `--capture-only`: the CLI launches **headed
Edge** by default, with a 1280×720 viewport and DPR 1. Keep the window in the
foreground and run baseline and candidate sequentially, on the same plugged-in
machine and power settings, without another graphics-heavy workload. Each run
warms up for 5 seconds, resets to the same seeded state, and measures 30 seconds
of an acceleration/reverse shuttle on the `x=-60` street. Three runs use fresh
pages. `--headless` is available for diagnostics, not target-device sign-off.
The source is loaded through Playwright interception; the benchmark starts no
server and blocks external requests.

Use `rafCallbackPacingMs.median` and `p95` to compare intervals between observer
RAF callback timestamps (`rafIntervalsMs`), including callbacks without a
fresh game render. This is not render or display pacing, CPU cost or GPU
execution time. `skippedCallbacks` counts intervals with no new Three.js render;
it is not an estimate of dropped display frames. `renderCalls` and `triangles`
summarize only fresh `renderSamples` and are null when none occur. Three.js
r160's default `renderer.info` reset excludes shadow-pass counts. Live runs
keep real RAF deltas and may traverse slightly different positions between
samples; use the separate deterministic captures to check trajectory parity.
There is no FPS pass/fail gate. Check each run's unmasked `webgl` renderer,
not just the OS adapter name.

## Reference measurement — 2026-12-18

Headed Edge 159.0.4402.55 on Windows 11 build 26200, Core Ultra 7 355,
32 GB RAM, Intel integrated graphics (driver 32.0.101.8826). WebGL 2 reported
ANGLE / Intel Graphics `0x0000B090` / Direct3D 11 in all runs. The active
display reported 200 Hz; the game drew 1280×720 at DPR 1, with antialiasing
and its normal 2048×2048 shadow map.

| Run | Fresh render samples | Skipped callbacks | Observer RAF median / p95 (ms) | Calls median / p95 | Triangles median / p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 6001 | 0 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |
| 2 | 6001 | 0 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |
| 3 | 6000 | 0 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |

This is a hardware-accelerated baseline on the available recent Intel system,
not evidence that the game meets 60 fps on the intended ordinary office
laptop. Data from a representative lower-end integrated-graphics laptop at
its normal display settings is still missing. There is no optimization result
to report. The reference and unchanged candidate matched all 14 simulation
checkpoints and four scene hashes in both the headless parity test and a
separate headed CLI comparison.

## HUD and tuning extraction — Task 2

The unchanged Classic parity test matched all 14 simulation checkpoints and
four renderer-only scene hashes after the HUD and tuning extraction. The
separate headed Edge capture also produced byte-identical `launch`,
`acceleration`, `turn` and `return` PNGs. Edge layout tests cover five requested
viewports and hosted touch viewports at 560×240 and 667×240 with a failed score
save. These are parity and layout checks, not a performance result. Task 3 and the
representative office-laptop check remain pending.
