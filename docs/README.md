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

## Approved next release

- [Classic visuals and arcade HUD design](superpowers/specs/2026-12-18-classic-arcade-design.md)
- [Implementation plan](superpowers/plans/2026-12-18-classic-arcade-plan.md)
- [Classic baseline and benchmark](performance.md)

The next release preserves the existing car and track appearance and handling.
It does not introduce the previously discussed textureless scenery makeover.
See the benchmark for measured conditions and target-device limitations.

## Documentation conventions

- Record significant approved decisions in `superpowers/specs`.
- Record executable plans in `superpowers/plans`, with their implementation status.
- Keep performance measurements with their hardware, browser, rendering backend,
  viewport, quality settings, scenario and exact revision.
- Do not store credentials, confirmation links, private player data or machine-local
  session URLs in repository documentation.
- Preserve historical designs; annotate superseded decisions instead of silently
  rewriting what was approved. Keep this index pointed at the current decision.
