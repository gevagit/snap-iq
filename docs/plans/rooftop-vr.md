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
| Move | His own legs and body (owner, 2026-12-24: the stick doesn't build a QB's instincts). The headset's position is where he is on the roof: slide off a red drone's line, step up from an edge. Leaning counts. The thumbsticks do nothing. |
| Toss | Point at a friend and pull the trigger (aim is generous: 12 degrees). The friend he points at gets a white ring and tag. |
| Wingman call | Before the snap: point at a back-row drone and pull the trigger; again to send the wingman out. |
| Start / again / leave | The start card and the run report have buttons: point at START (or RUN AGAIN) or LEAVE VR and pull the trigger, or press A/X (start, run again) or B/Y (leave). A trigger pulled anywhere else does nothing, and the run report ignores presses for 0.8 s, so a trigger pulled in the last moment of a run can't skip it. |

**His room is the pocket.** The world is fixed to his room: where he stood when he stepped into VR is his spot, the
start of every play (`courier.start`), marked by a ring at his feet, with a faint ring 1.1 m out around it (the room he
has to move in). His head's position from his spot is where he is on the roof (`Input.at` in `src/rooftop`, which
replaces taps; the game only keeps him on his roof). Before a snap, if he is more than 0.35 m off his spot, the
countdown panel says STEP BACK TO YOUR SPOT in gold and a gold arrow in front of him points back to it. He needs a
clear space of about 2 x 2 m with the Quest boundary set up, and stands in the middle before Enter VR (the Quest's own
recentre moves his spot). Hand tracking isn't used: the controllers toss.

**To tune after he plays (open):** the drone timings in `content/rooftop/rules.yaml` were set for thumb taps, where a
step of 0.9 m takes about 0.15 s; real feet are slower. The fairness check (every play can be completed by the right
play, `npm run validate`) still assumes taps. Level 1 leaves about 0.6 s to get 0.6 m off a locked-on drone's line,
which a person can do; the top levels leave about 0.35 s, which feet may not. The owner notes which levels feel
impossible and we tune: a VR-only timing block in `rules.yaml`, and a fairness check with a body-speed mover.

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

## Music (owner, 2026-12-25: upbeat, the whole time he is in the game)
An upbeat synth track made in code (`src/game/music.js`, no files, the same on the iPad): 124 BPM, A minor, F, C, G. It starts when he steps
into VR and plays until he leaves: start card, countdowns, plays, run reports. The groove (kick, claps, offbeat hats,
pumping bass, chord pads) always plays; his streak adds layers like the iPad's beat (an arpeggio from the first catch,
the hook from three in a row, sixteenth hats from five). A hit muffles it for a moment instead of stopping it, and it
goes quiet while the Quest's own menu is open. It sits under the game's cues (the buzz of a drone he can't see must
stay clear) and follows the iPad's mute setting. The iPad plays the same track (owner, 2026-12-25) from its Rooftop
Run ready screen until he goes back home.

## Performance budget (Quest 2: 72 fps or more)
- The whole skyline is one instanced draw call; one shader paints every facade's windows (brighter with the streak).
- Unlit or Lambert materials only, no shadows, no post-processing; glows are additive sprites.
- About 100 draw calls in a busy play (8 drones, 6 protectors, beams, 5 friends with buildings, panels).
- Fixed foveation on; panels redraw only when what they show changes.

## Testing without the headset
- `/quest/?emulate` (or `?emulate=quest3`) loads Meta's IWER emulator: a pretend Quest with a control panel for the
  head and controllers. It is a separate chunk, so players never download it.
- `/quest/?autoplay=1` (with or without `?emulate`) plays the right play by itself with taps; `&seed=N` fixes the run.
- In the emulator, move the pretend head with `xrDevice.remote.dispatch('set_transform', { device: 'headset', position })`.
- Unit tests: `tests/quest.test.ts` (the aim pick, the ear a drone is in) and `tests/rooftop.test.ts` (his body
  moves him; a body that moves like the right play gets through plays where standing still gets him hit).

## Later
- The pre-snap routine in VR (life-size field, the scan as a real head turn), after the owner has played this.
- Positional (HRTF) sound for drones; hand tracking for menus; an offline install for the Quest page.
