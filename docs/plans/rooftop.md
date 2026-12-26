# Plan: Rooftop Run (replaces Pocket Instinct)

Owner decisions, 2026-10-31. Pocket Instinct is scrapped ("it looked dull, no hook") for a game with nothing to do
with football that trains the same instincts: keep your eyes up for the one who comes open while you get away from
what is coming at you. The routine game and the Football Bible are unchanged.

## The game
A courier on neon rooftops at night, seen through his own eyes (first person, owner's pick). Every **play** is a pass
rush made of drones (owner, 2026-11-01: "truly mimic the way pass rush operates"). He tosses the package to a friend
whose lantern lights; a catch sends him leaping to the next roof. **A hit or a snatched package ends the run.**

### Before the snap (a 3, 2, 1 countdown every play)
- He sees the drones (owner, 2026-11-02: just a front row and a back row, up to 8; the game says nothing about
  boxes or fronts): a set-up picked by level, 4 and 3, 3 and 3, 4 and 2 at first, then 3 and 4, 4 and 4, 5 and 3,
  5 and 2, all in front (6 or 7), 6 and 1, 6 and 2. His **5 protectors** stand in front of him, each with a
  hidden **strength 0-99** (owner, 2026-11-02: no numbers on screen, he learns who holds by feel), and his **wingman** (owner, 2026-11-02: looks exactly like a protector, no label; "rb" in code and settings).
  Protectors get weaker as the levels rise.
- **Front-row drones** nearly always come; at higher levels an inside one sometimes hangs back after the snap.
- **Back-row drones** are the threats (nothing marks them, owner 2026-11-02: he reads the rows): each may come or hang back, and at higher levels some come a beat late.
  One that creeps in (lower, closer) is a tell: honest about 90% of the time at first, about 65% at the top. From 3 to
  8 come: early from the front row, later from the back row, and whoever his 5 protectors and the wingman can't block gets
  through, each at its own moment.
- He may keep the **wingman in** on one back-row drone (tap it; on a computer, its small key number), or leave him out to
  run a short route.

### After the snap
- **Protectors hold their drones with beams** for up to 4 s (a 99), less the weaker they are; a spare protector helps
  (double team). A beam **flickers** just before it breaks: the moment to feel it.
- **Inside drones** that break free lock on (red) and dart straight: step off the red line.
- **Edge drones** that break free **go around him**, out wide and in behind him to where he stood, chasing him sideways
  and back: only **stepping up** beats them (they overrun behind him), then sideways if something else is coming. Off
  screen, he feels them: a red glow builds on that edge and their buzz is in that ear.
- **A drone nobody blocks** (more rushers than protectors, or a **protection bust**: a lineman whiffs) comes at him from
  the snap, about a second away: throw hot, or escape.
- **The wingman:** kept in on a threat that blitzes, he picks it up (a weaker block); kept in on one that drops out, he runs
  his route after all; left out, he breaks out on his own roof (a short throw), but comes open only now and then (about 3 plays in 10)
  and never before 3 s (owner, 2026-11-03): a last resort, not the first look. Wrong call: the blitzer comes free.
- No GO button (owner, 2026-11-03): a 3, 2, 1 countdown, then the snap. Nothing says how many drones there are or how
  many come: he counts them himself.
- A play where every lantern goes out while he still holds it, with nothing loose, ends ("NOBODY OPEN"): the streak
  resets and the next play starts.

### Lanterns
- Each friend runs a route by how far out he is: **quick** (lights at about 1.8-2.4 s), **intermediate** (2.4-3.2 s),
  **deep** (3.2-4.2 s). Each rusher beyond four lights them a quarter second sooner and makes more of them come open
  (fewer left in coverage); fewer rushers, later and fewer.
- A lantern stays lit **1 to 3 s** (owner); from 2026-12-26 that is its **gold**: his window also covers the ball's
  flight to him and the watcher easing off and back, so a throw at any moment of the gold is caught. **Every lit lantern that goes out while he still holds the package costs
  points**; once the ball is out, the rest do not count (owner).

### Checked on every play (npm run validate, tests)
- Whatever the wingman call (in on any threat, or out), a person who reacts 0.25 s after a drone breaks free or locks on and
  taps a short combo gets through and gets the ball out.
- Edges really need the step up: a sideways-only player gets caught (test); a stronger protector holds longer, never
  past 4 s; blitzers show the tell far more often than droppers; more rushers light lanterns sooner.

- **Feet:** one step per key press or joystick flick (a sharp flick is a longer step); righty or lefty layout.
- **Last-second dodge:** getting clear of a drone that was on him only in the last 0.3 s scores a bonus.
- **Guide:** for his first five runs, prompts say what to do now (step up, off its line, toss to 2...).
- **Hands:** numbered buttons, friends numbered left to right (the wingman too when he breaks out). Before the snap he
  taps a back-row drone to keep the wingman on it (on a computer, its number key); no buttons show then on the iPad.

## Hooks (owner: all four)
- **Near miss:** a drone that passes close without hitting scores points (times the streak).
- **Streak lights the city:** each catch in a row raises the multiplier, lights more windows and neon, and adds a
  layer to the music. A drop dims it again.
- **Rooftop jumps:** after each catch he runs and leaps the gap to the next roof.
- **Ghost and unlocks:** a bar shows him ahead of or behind his best run at the same moment; his best score unlocks
  jacket and trail colours (all drawn in code), picked in the locker on the home screen.

## A real rep (owner, 2026-12-25)
Eight changes so each play feels like a rep, with the same drones, lanterns, protectors and friends:
1. **Once the ball is out, a hit can't end the run** (owner, 2026-12-25, after playing; it first had a 0.35 s windup,
   which felt like being hit after throwing): the package leaves his hand the moment he throws (`toss.release` 0). A
   drone that gets to him after that is a **late hit**: counted (LATE HIT, a thud, a buzz on the Quest), the throw
   stands, and within `scoring.got_it_out.window` of the release **GOT IT OUT** scores. A run ends only on a hit while he
   holds the package, or an interception. A windup set in `toss.release` would make a hit inside it a strip-sack.
2. **Gold when it leaves and when it gets there:** a catch needs his lantern gold at release and still gold at arrival.
3. **The lantern tells the truth** (owner, 2026-12-26: interceptions looked exactly like gold throws): `lanternOf` says
   what a throw right now, from where he stands, would do, and both renderers draw only that. **Gold**: caught.
   **Orange with "!"**: lit but closing, the package would get there after his window shuts (his watcher is drawn coming
   back): picked off or **incomplete**. **Blue with an X**: covered, an **interception**. The tag keeps its colour while he
   points at a friend (the aim shows as a ring). Incomplete ends the play and resets the streak; the run goes on.
   Every lantern stays gold 1 to 3 s (owner, 2026-12-26): each window is lengthened by the flight to that friend.
4. **The pocket collapses:** while a protector holds his drone he gives ground toward him (`protection.give`, up to
   `give_max`): the longer he holds the ball, the less room.
5. **Rushers commit late:** a drone keeps steering at him and locks on (red) only when close, then flies straight; a
   sharp late step or step-up makes it miss (**MADE HIM MISS**, the last-moment bonus); moving early lets it re-aim.
6. **Edges keep contain:** slide toward an edge's side past `drones.edge.contain` and it squeezes straight at him.
   Stepping up still beats it.
7. **Set your feet:** moving faster than `toss.feet` when the package leaves his hand, the throw sails (incomplete).
8. **Feet on the Quest:** `vr` timings there, every play checked fair at a person's speed (docs/plans/rooftop-vr.md).
After a play the drones fly on (no hits, no scoring), so what he sees matches what happened.
The right play (`idealPolicy`, the fairness check) now throws from set feet to a lantern gold at release and arrival.

## Music
Owner, 2026-12-25: upbeat music the whole time he is in Rooftop Run, from the ready screen through every play and run
report until he goes back home (`src/game/music.js`, made in code, the same track on the Quest). The groove always
plays; the streak adds layers (an arpeggio from the first catch, the hook from three in a row, sixteenth hats from
five). A hit muffles it for a moment instead of stopping it; it is quiet while the app is in the background, sits
under the game's cues and follows the mute button.

## Scoring
Catch: 100 + 40 per second left on the hot clock, times the streak (1 + 0.25 per catch in a row, up to ×4).
Near miss: 25 times the streak. All numbers in `content/rooftop/rules.yaml`, for the owner to tune by playing.

## Run report
Score and best; deliveries and level; near misses; drones dodged and how fast he cut after a lock-on; lanterns caught
on his blind side vs his throwing side, with how fast he spotted them; what ended the run, with one tip; unlocks.

## Rules
- Not football: no glossary terms, no NFHS rules; the settings sit outside the Football Bible batches.
- Deterministic: same seed + same inputs give the same run (golden replay test). Seeded RNG only.
- Invariant (`npm run validate`, tests): every round at every level can be completed with the right play (stand, cut
  at the lock-on, toss to the first lit lantern), and standing still gets him hit (except early rounds).
- His blind side is his off-hand side (from his profile's throwing hand), never hard-coded left/right.
- 2D canvas, cached city layers and glow sprites; 2020 iPad budget (16 ms a frame, DPR ≤ 2).

## Later
Panned drone audio by side, more patterns (decoy drones, moving friends), daily challenge seed, a Breakdown replay
of the last round from above.
