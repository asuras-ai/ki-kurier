# Classic arcade presentation implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task.

**Status:** Tasks 1–3 implemented on `classic-arcade`. Task 3 reduced redundant
HUD text replacements; representative office-laptop validation is still pending.
**Goal:** Improve HUD readability and measured performance without changing Classic.
**Architecture:** Keep the final inline game module, vendored renderer and hosted
shell. Use test-side instrumentation for baselines, followed by focused changes.
**Tech stack:** Three.js r160, plain HTML/CSS/JavaScript, Playwright/Edge, Node.js.
**Spec:** `docs\superpowers\specs\2026-12-18-classic-arcade-design.md`.

## Global constraints

- Preserve the Classic visuals, camera, handling and scoring from `38e07af`.
- Preserve offline `file:` play and the hosted account/score lifecycle.
- No edits to the vendored Three.js bundle; no new runtime dependency.
- German user-facing labels; existing speed, timer and gear semantics.
- Normal rendering quality remains unchanged; no unmeasured performance claims.
- No new vehicles, tracks, physics mechanics, authentication changes or deployment.
- Update docs with implementation status and evidence in the same change.

## Review focus

- Timer resets and pauses across the workflow; the best includes penalties.
- Same input sequence must produce the same physics result after tuning extraction.
- Menu/save-error overlays must not steal touch-control input on short screens.
- Resource sharing must not couple mutable textures/materials or break camera collision.
- Headless measurements must not be presented as real integrated-GPU benchmarks.

## Task 1: Record the Classic baseline and a repeatable measurement harness

**Files:** Create `scripts\benchmark-game.mjs` and `docs\performance.md`;
modify `tests\online.spec.js` for focused Classic behavioural comparisons.

**Interfaces:** The benchmark accepts `--source <HTML path>` and
`--output <JSON path>`. It runs the supplied standalone source with test-only
instrumentation, not production debug globals. Both baseline and candidate
use the same scripted inputs, seed, timestep and camera checkpoints.

- [ ] Read the existing browser test instrumentation and use its final-script
  injection approach. Record baseline source from the exact reference commit in
  session artifacts, never overwrite the working game to measure an older version.
- [ ] Capture deterministic car position, speed, heading, driving time, collisions
  and workflow state for acceleration, coast, brake, reverse and turning sequences.
  Compare candidate outputs against reference outputs, not duplicated physics code.
- [ ] Build a headed Edge benchmark: fixed 1280x720 viewport, DPR 1, 5-second warm-up,
  30-second fixed route; repeat three times. Record actual rendering backend,
  RAF frame intervals (median/p95), render calls and triangles. Distinguish frame
  pacing from CPU/GPU execution time. Do not impose environment-dependent FPS gates.
- [ ] Capture scene screenshots at fixed states and camera positions. Compare the
  scene separately from HUD pixels, whose appearance is intentionally changing.
- [ ] Run `npm run build` and the focused Classic browser tests; record the baseline
  and environment in `docs\performance.md`. Clearly mark target-device data absent
  if no representative laptop is available.

This is a measurement task, not a claim that the engine needs speculative fixes.
Do not introduce production changes to make the baseline look faster.

## Task 2: Implement HUD A and extract current vehicle tuning

**Files:** Modify `ki-kurier.html`, `tests\online.spec.js`; touch
`src\online.css` only if shell layout must be coordinated. Update the spec status.

**Interfaces:** Keep `hud()`, `lapTime()`, `update(dt)` and game bridge events.
Introduce one immutable `classicVehicle` object in the inline module, consumed by
`update(dt)` in place of existing tuning literals. Use descriptive fields:
forwardAcceleration=16, reverseAcceleration=12, directionChangeDeceleration=30,
coastDeceleration=5, brakeDeceleration=40, maxForwardSpeed=30, maxReverseSpeed=10,
maxSteer=0.6, steeringSpeedScale=14, steeringResponse=8, wheelbase=2.7.
Units remain the simulation's existing metres/seconds/radians.

- [ ] Add failing assertions for the new HUD layout and labelled local best.
  Retain assertions for km/h, reverse/neutral/forward gears, timer pause/reset,
  workflow completion, penalties and offline operation.
- [ ] Cover 1920x1080, 1280x720, 390x844, 320x568 and 667x240 layouts. Hit-test
  interactive controls through the parent iframe overlay during save failure.
  Assert instrument bounds and that major groups do not overlap.
- [ ] Run the new selectors and observe failures caused by missing presentation.
- [ ] Implement the outlined italic HUD with existing values. Keep local best
  formatting honest about penalties and local-only storage. Preserve all existing
  gameplay feedback, including arrival progress and cone count.
- [ ] Extract the tuning literals without changing arithmetic order, substeps,
  collision response, camera or current simulated gear thresholds. No placeholders
  for grip/nitro. Run Task 1's trajectory comparisons.
- [ ] Run `npm run build`, `npm test` and `npm run test:browser`; inspect baseline
  scene screenshots with the new HUD excluded. Update documentation.

## Task 3: Apply only measured, visually equivalent optimisations

**Files:** `ki-kurier.html`, `tests\online.spec.js`, `docs\performance.md`,
and the documentation index/status.

**Interfaces:** Use Task 1's benchmark and screenshot checkpoints unchanged.
Preserve `classicVehicle`, game bridge messages and the normal-quality renderer.

- [ ] Compare the candidate with baseline and identify the leading measured cost.
  Record the evidence and selected optimisation before changing production code.
- [ ] Add a focused failing regression for the chosen change. Examples: unchanged
  HUD values cause no redundant text mutations; a shared geometry reduces geometry
  allocations without altering per-object appearance. Do not test speed via flaky
  wall-clock assertions.
- [ ] Implement one evidence-supported change at a time. Do not merge scene meshes
  in a way that changes camera-raycast targets, culling, shadows or material state.
  If no useful improvement can be demonstrated, document that result and stop
  optimising rather than inventing complexity.
- [ ] Rerun the identical benchmark, trajectory comparisons and scene screenshots.
  Record before/after results and any trade-off. An optional reduced-quality mode
  requires a concrete measurement-driven proposal first; it is not mandatory scope.
- [ ] Run `npm run build`, `npm test`, `npm run test:browser` and `git diff --check`.
  Review the whole change for Classic preservation, mobile overlays and score flow.
- [ ] Update docs to distinguish implemented work, measured gains and outstanding
  target-hardware checks. Commit only relevant files; preserve unrelated MCP edits.
  Merge/push/deploy only on the user's explicit instruction.
