# Plan: Rooftop Run in VR (Meta Quest 2)

Owner decisions, 2026-11-29. VR was a v1 non-goal (PRD §2.3); the owner brings it in early, Rooftop Run first, so
Sahar can play it on his Meta Quest 2. The routine game in VR comes later, after the owner has played this.

## What it is
The same Rooftop Run as the iPad (docs/plans/rooftop.md), standing on the roof: true 3D and stereo, life-size, his
head turns the view. It is a separate page of the same site, **`/quest/`** (`src/quest`, built to `dist/game/quest`),
so every PR's Netlify deploy preview opens straight in the Quest Browser. No app store, no sideloading.

- **Same game, nothing invented:** the run, the rules, every number and every drone's path come from `src/rooftop` and
  `content/rooftop/rules.yaml`, unchanged and deterministic (same seed + same inputs = same run). `src/quest` only
  draws, reads the controllers and keeps score on screen. Its own seeded random source draws the city.
- **Same progress:** the iPad game's progress key and shape (best, ghost timeline, last level, runs, unlocked looks).
  It lives on each device (PRD Phase 2), so the Quest keeps its own until the backend syncs them.
- **The iPad is untouched:** its bundle is byte-identical; the Quest page is its own bundle. The service worker leaves
  `/quest/` alone, so the Quest page is always fresh (it is online-only for now).

## Controls (Quest Touch controllers)
| Do | How |
|---|---|
| Step | Flick either thumbstick: one flick, one step (stronger axis wins); the stick comes back before the next. Same as the game controller on the iPad. |
| Toss | Point at a friend and pull the trigger (aim is generous: 12 degrees). The friend he points at gets a white ring and tag. |
| Wingman call | Before the snap: point at a back-row drone and pull the trigger; again to send the wingman out. |
| Start / again / leave | The start card and the run report have buttons: point at START (or RUN AGAIN) or LEAVE VR and pull the trigger, or press A/X (start, run again) or B/Y (leave). A trigger pulled anywhere else does nothing, and the run report ignores presses for 0.8 s, so a trigger pulled in the last moment of a run can't skip it. |

He moves with the stick, not his feet: walking around a living room chasing drones isn't safe, and the game decides
where he is. His real head turns and leans; his feet stay put. Hand tracking isn't used (the stick is needed).

## What carries over from the iPad, and what VR changes
- Cues keep their colours and shapes: gold lantern + gold tag, red lock-on eye + thick ring + a dashed red line on the
  roof, cyan hunting, flickering red beams before they break, see-through blue protectors and wingman.
- **His eyes are his head.** No auto head-turn: he looks for himself. A drone he can't see (more than 55 degrees off
  his gaze) builds a red glow at that edge of his view and buzzes in that ear, as on the iPad.
- **Comfort first (STYLE.md):** no camera shake, no bob, no flying camera. A hit flashes red and rumbles both
  controllers; a near miss flashes the side it passed and buzzes that hand; a catch buzzes the throwing hand. The leap
  to the next roof is a quick fade to dark, which also hides the moment the next play is dealt (up to ~0.15 s on a
  laptop, more on the headset).
- Score, multiplier, level and ghost sit on a panel ahead and above the drones; the countdown, the guide prompts
  (first five runs), score pops, LEVEL and NOBODY OPEN on a second panel below it. The start card and the run report
  float in front of him.
- Drones (x1.2) and friends (x1.35) are drawn a little larger than life so they read at a distance; a ring never grows
  past 20% of the drone's distance, so a close drone never fills his view.

## Performance budget (Quest 2: 72 fps or more)
- The whole skyline is one instanced draw call; one shader paints every facade's windows (brighter with the streak).
- Unlit or Lambert materials only, no shadows, no post-processing; glows are additive sprites.
- About 100 draw calls in a busy play (8 drones, 6 protectors, beams, 5 friends with buildings, panels).
- Fixed foveation on; panels redraw only when what they show changes.

## Testing without the headset
- `/quest/?emulate` (or `?emulate=quest3`) loads Meta's IWER emulator: a pretend Quest with a control panel for the
  head and controllers. It is a separate chunk, so players never download it.
- `/quest/?autoplay=1` (with or without `?emulate`) plays the right play by itself; `&seed=N` fixes the run.
- Unit tests (`tests/quest.test.ts`): the flick, the aim pick, the ear a drone is in.

## Later
- The pre-snap routine in VR (life-size field, the scan as a real head turn), after the owner has played this.
- Positional (HRTF) sound for drones; hand tracking for menus; an offline install for the Quest page.
