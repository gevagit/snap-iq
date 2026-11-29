# SNAP IQ

A quarterback cognition training game for iPad: pre-snap routine, defensive reads (pre- and post-snap), and pocket movement, run as a short daily workout with game-style rewards.

- Spec: [`docs/PRD.md`](docs/PRD.md)
- Instructions for Claude Code: [`CLAUDE.md`](CLAUDE.md)
- Status: Phase 2, playable slice. The game runs the pre-snap routine workout from Sahar's eyes (`src/game`): play call, routine at the line, snap, freeze and decision. The Pocket workout is Rooftop Run (`src/rooftop`, plan in `docs/plans/rooftop.md`): a non-football game from his own eyes, dodging hunter drones and tossing packages to friends whose lanterns light up. Its settings are in `content/rooftop/rules.yaml`. Football Bible batches 1-4 are signed off by the owner with defaults, so every drill uses reviewed content.

## Commands

- `npm run build:game` - build the game into `dist/game` (Netlify publishes this folder) and `dist/snap-iq-game.html` (the same game as one page), and the Quest page into `dist/game/quest`
- **Rooftop Run on the Meta Quest** (`src/quest`, plan in `docs/plans/rooftop-vr.md`): open `/quest/` of any deploy (a PR's Netlify preview too) in the Quest Browser and press Enter VR. On a computer, `/quest/?emulate` adds a pretend Quest 2 and `/quest/?autoplay=1` watches the right play run itself.

- `npm run check` - lint, typecheck, unit tests and content validation (run before every push)
- `npm run validate` - football invariants on `/content`, then every play call built and checked (PRD §6.11)
- `npm run lab` - build the Play Lab (`dist/play-lab.html`): pick an offense and a defense and watch the engine's play
- `npm run bible:doc` - regenerate the owner review material in `docs/bible/`
