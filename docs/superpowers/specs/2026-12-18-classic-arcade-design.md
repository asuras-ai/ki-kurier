# Classic visuals, arcade HUD and measured optimisation

**Status:** Approved by the user on 2026-12-18. Baseline, HUD A and Classic
tuning extraction implemented on `classic-arcade`. The driving HUD skips
redundant DOM text replacements; the benchmark did not establish a frame-pacing
gain. Representative target-laptop validation remains pending.
**Visual and handling reference:** `38e07afd169f72be8e8cd631af6c4ad85bd57f0e`.

## Intent

Give KI-Kurier an energetic, readable arcade HUD inspired by the presentation of
Hotshot Racing, while retaining the current track and car as the future Classic
track and Classic car. The user is satisfied with the current driving physics.
Target ordinary office laptops with integrated graphics, without requiring a
different engine or a high-end machine.

## Approved scope

- Preserve the track geometry, route, scenery textures, car model, colours, camera
  behaviour and driving mechanics. Existing score semantics remain unchanged.
- Retain Three.js, the self-contained offline HTML and the hosted account shell.
- Improve performance only where repeatable measurements identify a useful change.
- Centralise existing vehicle tuning for future cars without changing the values
  or their application order. Do not implement unused grip or nitro parameters.
- Replace the driving HUD's presentation with the chosen bold arcade treatment.
- Maintain keyboard, touch, offline play, authentication and score-save/retry flows.

The earlier textureless low-poly direction is deferred. If revisited for a new
track/car, the accepted boundary is no scenery textures, with logos and readable
signs allowed. It does not apply to Classic in this release.

## Approaches considered

1. **Focused upgrade (selected):** preserve the current engine and game structure,
   improve the HUD, measure and optimise specific costs. Smallest regression risk
   and no unnecessary change to existing scores or the Classic appearance.
2. **Engine restructuring first (not selected):** split rendering, scene building,
   vehicles and gameplay into modules before the upgrade. Potentially useful for
   multiple tracks later, but larger scope and no automatic performance benefit.

## HUD design

```text
Destination + workflow progress       Menu       Local best + driving time

                           CLEAR DRIVING VIEW

Current city minimap                            Speed / simulated gear
                                               Collision penalty
```

Use bold italic numerals, a dark outline and carexpert lime accents. Instruments
float over the scene rather than sitting in large opaque panels. This is an
original layout, not copied commercial assets.

- Top-right: existing cumulative driving time with milliseconds; local personal
  best clearly labelled as local and including penalties, unlike raw driving time.
  Do not imply this value is the server leaderboard record.
- Bottom-right: km/h, the existing simulated N/R/1-5 gear and collision penalty.
- Bottom-left: retain the existing minimap and goal marker. The concept mockup's
  highlighted route is illustrative, not approval for a route-finding feature.
- Retain cone counts, destination distance/direction, workflow progress and arrival
  progress. Keep account controls and save/retry feedback reachable.
- No fabricated RPM, race position, lap counts, boost or checkpoint countdown.
  The mockup's segmented bar is optional speed feedback, not an engine tachometer.
- Adapt placement on narrow and short screens so touch controls, navigation,
  menu buttons and save-error states cannot obscure one another.

## Performance and engine assessment

Static code inspection found standard materials, numerous individual meshes,
procedural scenery textures, a moving 2048-square shadow map, and a pixel ratio
capped at 1.6. The render loop updates the DOM HUD and minimap each driving frame.
Physics checks scene colliders in substeps; the camera raycasts against buildings.
These are candidate costs, not demonstrated bottlenecks.

Measure a repeatable driving scenario before selecting changes. Record frame-time
distributions, draw calls and rendered triangles, alongside the browser, GPU/backend,
viewport, device pixel ratio, revision and warm-up conditions. A software-rendered
or headless run is not proof of performance on an office laptop.

Aim for 60 fps (roughly 16.7 ms per frame) on representative integrated graphics.
This is a target, not a promised minimum. Shared resources, compatible batching
and avoiding redundant DOM work are candidates only where evidence supports them.
Normal-quality appearance must remain intact. Reduced render resolution or
shadows may be offered as an explicit optional low-quality mode if warranted;
never silently degrade Classic to claim a faster default.

## Non-goals

No engine replacement, new terrain, alternate track, Classic selector, extra cars,
nitro, new grip model, airborne physics, multiplayer, database migration or automatic
deployment. No full copy of the game source solely to retain the Classic reference:
Git retains the exact baseline.

## Acceptance

The full workflow and score behaviour remain unchanged. The Classic car and scene
match baseline screenshots at equivalent camera positions and render settings.
HUD layout is readable on desktop and touch screens, including 320x568 and 667x240.
Comparative performance results are recorded honestly; any unavailable target-device
check is stated explicitly. The offline file still needs no external requests.
