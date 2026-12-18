# KI-Kurier documentation

Keep this directory current when changing the game's architecture, behaviour,
performance characteristics, deployment requirements or accepted design decisions.
Update the relevant document in the same change; distinguish shipped behaviour,
approved designs, proposed implementation steps and measured results.

## Current game

The standalone game uses embedded Three.js r160 and works offline. The hosted
shell provides verified accounts, a private leaderboard, a main menu and
full-viewport Time Trial. Scores count driving time plus collision penalties.
See the root README for setup, commands and deployment requirements.

On `classic-arcade`, the driving HUD shows raw driving time and a separate
browser-local best including collision penalties. That local best is not an
entry on the hosted leaderboard. Speed and simulated gear sit at bottom right,
and the minimap sits at bottom left above the touch controls when shown.

## Classic arcade work

- [Classic visuals and arcade HUD design](superpowers/specs/2026-12-18-classic-arcade-design.md)
- [Implementation plan](superpowers/plans/2026-12-18-classic-arcade-plan.md)
- [Classic baseline and benchmark](performance.md)

The HUD and Classic tuning extraction are implemented on the branch. The car
and track retain their appearance and handling, without the previously discussed
textureless scenery makeover. The driving HUD also skips redundant text
replacements. The [benchmark](performance.md) measured less HUD DOM work but
no RAF pacing gain; representative office-laptop validation is still pending.

## Documentation conventions

- Record significant approved decisions in `superpowers/specs`.
- Record executable plans in `superpowers/plans`, with their implementation status.
- Keep performance measurements with their hardware, browser, rendering backend,
  viewport, quality settings, scenario and exact revision.
- Do not store credentials, confirmation links, private player data or machine-local
  session URLs in repository documentation.
- Preserve historical designs; annotate superseded decisions instead of silently
  rewriting what was approved. Keep this index pointed at the current decision.
