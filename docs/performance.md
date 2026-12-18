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

Task 2 should run the parity test after tuning extraction and inspect the
side-by-side `launch`, `acceleration`, `turn` and `return` images
(`baseline.json.<name>.png` and `candidate.json.<name>.png`). The JSON carries
camera positions, quaternions and hashes. Compare images only with matching
browser, backend, fonts, viewport and render settings. The PNGs come directly
from the WebGL drawing buffer: the DOM HUD is not in them and requires its own
layout tests. The deterministic scenario advances the real game in 10 ms
steps using the scene's seeded PRNG. It stages a collision and positions the
car at each ring to exercise real arrival, review, return, finish and restart
transitions; it is not a complete navigated lap. Camera captures use a snapped
chase camera at each checkpoint, not an assertion about chase smoothing.

For performance comparisons, omit `--capture-only`: the CLI launches **headed
Edge** by default, with a 1280×720 viewport and DPR 1. Keep the window in the
foreground and run baseline and candidate sequentially, on the same plugged-in
machine and power settings, without another graphics-heavy workload. Each run
warms up for 5 seconds, resets to the same seeded state, and measures 30 seconds
of an acceleration/reverse shuttle on the `x=-60` street. Three runs use fresh
pages. `--headless` is available for diagnostics, not target-device sign-off.
The source is loaded through Playwright interception; the benchmark starts no
server and blocks external requests.

Use each run's `framePacingMs.median` and `p95`, `renderCalls`, `triangles`,
and `webgl` metadata. RAF intervals measure **browser frame pacing**, not CPU
cost, GPU execution time or hardware display presentation. Three.js r160's
default `renderer.info` reset excludes shadow-pass counts. Live runs keep real
RAF deltas and may traverse slightly different positions between samples; use
the separate deterministic captures to check trajectory parity. There is no
FPS pass/fail gate. Check the unmasked renderer, not just the OS adapter name.

## Reference measurement — 2026-12-18

Headed Edge 159.0.4402.55 on Windows 11 build 26200, Core Ultra 7 355,
32 GB RAM, Intel integrated graphics (driver 32.0.101.8826). WebGL 2 reported
ANGLE / Intel Graphics `0x0000B090` / Direct3D 11 in all runs. The active
display reported 200 Hz; the game drew 1280×720 at DPR 1, with antialiasing
and its normal 2048×2048 shadow map.

| Run | RAF intervals | RAF median / p95 (ms) | Calls median / p95 | Triangles median / p95 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 6001 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |
| 2 | 6001 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |
| 3 | 6000 | 5.0 / 5.1 | 143 / 184 | 2186 / 3696 |

This is a hardware-accelerated baseline on the available recent Intel system,
not evidence that the game meets 60 fps on the intended ordinary office
laptop. Data from a representative lower-end integrated-graphics laptop at
its normal display settings is still missing. There is no optimization result
to report. The reference and unchanged candidate matched all 13 simulation
checkpoints and four scene hashes in both the headless parity test and a
separate headed CLI comparison.
