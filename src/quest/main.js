// Rooftop Run on the Meta Quest (docs/plans/rooftop-vr.md): the iPad's Pocket workout in VR. The run, the rules and
// the scoring are src/rooftop's, unchanged and deterministic; this file runs the WebXR session, reads the Quest
// headset and controllers (he moves with his own legs and body, owner 2026-12-24; he points at a gold lantern and
// pulls the trigger to toss), buzzes the controllers,
// plays the iPad's sound, keeps the same progress as the iPad game, and puts the score and prompts in the world.
import * as THREE from 'three';
import raw from 'virtual:content';
import { parsePlayContent } from '../play/content';
import { STEP, Run, makeGame, idealPolicy, idealRb, lanternOf, friendNumber, report, unlocked, live } from '../rooftop';
import { sound } from '../game/rooftop.js';
import { aimPick, earOf } from './controls';
import { createWorld, roundRect } from './world.js';

const params = new URLSearchParams(location.search);
const autoplay = params.get('autoplay') === '1';
// `?emulate` turns a computer's browser into a pretend Quest 2 for testing (Meta's IWER); loaded only when asked
if (params.has('emulate')) {
  const { installEmulator } = await import('./emulator.js');
  await installEmulator(params.get('emulate') || 'quest2');
}

const C = parsePlayContent(raw);
// body mode: the settings' Quest timings, and every play checked as fair for someone on foot
const G = makeGame(raw.rooftop, C.quarterback.throwing_hand, 'body');
const R = G.r;
const FONT = '"Archivo", "Helvetica Neue", Arial, sans-serif';
const $ = (id) => document.getElementById(id);

// the iPad game's progress (same key and shape, PRD Phase 2: on this device only)
const KEY = 'snapiq-progress-v2';
function progress() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }
function saveRooftop(st) { try { const p = progress(); p.rooftop = st; localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked: this run is not kept */ } }

// ------------------------------------------------------------------ renderer, world, controllers
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1); // sharper in the middle of each eye, cheaper at the edges
$('stage').appendChild(renderer.domElement);
const world = createWorld(renderer, G);
const audio = sound(); // the music and the game's cues, shared with the iPad: on from stepping into VR until leaving it

const ctrls = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
  world.rig.add(ray, grip);
  const c = { ray, grip, source: null, hand: 'none', down: [] };
  ray.addEventListener('connected', (e) => { c.source = e.data; c.hand = e.data.handedness; });
  ray.addEventListener('disconnected', () => { c.source = null; c.hand = 'none'; });
  ray.addEventListener('select', () => onTrigger(c));
  return c;
});
world.attachHands(ctrls.map((c) => c.grip), ctrls.map((c) => c.ray));
const throwing = () => ctrls.find((c) => c.source && c.hand === G.hand) || null;

function pulse(c, strength, ms) {
  const gp = c && c.source && c.source.gamepad;
  if (!gp) return;
  try {
    const h = gp.hapticActuators && gp.hapticActuators[0];
    if (h && h.pulse) h.pulse(strength, ms);
    else if (gp.vibrationActuator) gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength });
  } catch { /* no rumble: fine */ }
}
const pulseAll = (strength, ms) => ctrls.forEach((c) => pulse(c, strength, ms));

const o = new THREE.Vector3(), d = new THREE.Vector3();
function rayOf(c) {
  c.ray.updateWorldMatrix(true, false);
  o.setFromMatrixPosition(c.ray.matrixWorld);
  d.set(0, 0, -1).transformDirection(c.ray.matrixWorld);
  return { o, d };
}
function headPose() {
  world.camera.updateWorldMatrix(true, false);
  const p = new THREE.Vector3().setFromMatrixPosition(world.camera.matrixWorld);
  const f = new THREE.Vector3(0, 0, -1).transformDirection(world.camera.matrixWorld);
  return { x: p.x, z: -p.z, yaw: Math.atan2(f.x, -f.z) };
}

// ------------------------------------------------------------------ the run
let run = null, started = false, reportShown = false, acc = 0, last = performance.now();
let policy = null, policySim = null, preT = 0, guided = true, ghost = null, rep = null;
const fx = { wallFade: -9, boardAt: -9, roundT: -9, popT: -9, levelT: -9, level: 0, deadT: -9, lateT: -9, dropT: -9, dropWhy: null, overT: -9, hitT: -9, catchT: -9, nearT: -9, nearSide: 0 };
/** Effect times are on the game clock, which starts again at 0 with every run: forget the last run's. */
const resetFx = () => Object.assign(fx, { roundT: -9, popT: -9, levelT: -9, level: 0, deadT: -9, lateT: -9, dropT: -9, dropWhy: null, overT: -9, hitT: -9, catchT: -9, nearT: -9, nearSide: 0 });
/** How far into an effect we are (0 to 1), or -1 when it isn't running now. */
const ago = (t, t0, length) => (t >= t0 && t - t0 < length ? (t - t0) / length : -1);
/** A board button (start, run again, leave) ignores presses this long after it appears, so a trigger pulled
 * in the last moment of a run can't skip the run report. */
const BOARD_GUARD = 0.8;
const wall = () => performance.now() / 1000;
const taps = [];

function newRun() {
  const st = progress().rooftop || {};
  const fixed = Number(params.get('seed'));
  const startLevel = Math.max(1, (st.lastLevel || 1) - R.ramp.restart_below);
  run = new Run(G, fixed || ((Date.now() / 1000) | 0), startLevel);
  ghost = st.timeline || null;
  guided = (st.runs || 0) < 5;
  const un = unlocked(G, st.best || 0);
  world.setLook((un.jackets.find((u) => u.id === st.jacket) || un.jackets[0]).color, (un.trails.find((u) => u.id === st.trail) || un.trails[0]).color);
  started = false; reportShown = false; acc = 0; taps.length = 0;
  resetFx();
  audio.streak(0);
  newRound();
  fx.roundT = -9;
}
function newRound() { world.newRound(run); preT = run.clock; fx.roundT = run.clock; }

function go() {
  if (started || !run) return;
  started = true; reportShown = false;
  preT = run.clock;
  last = performance.now(); acc = 0;
}
function again() { newRun(); fx.wallFade = wall(); go(); }
function leave() { renderer.xr.getSession()?.end(); }
/** The board in front of him: 'start' (in VR, before a run), 'report' (after one) or null while he plays. */
const boardKind = () => (!renderer.xr.isPresenting ? null : reportShown ? 'report' : !started ? 'start' : null);
let lastBoard = null;
function pressBoard(id) {
  if (!boardKind() || wall() - fx.boardAt < BOARD_GUARD) return;
  if (id === 'primary') { if (reportShown) again(); else go(); }
  if (id === 'secondary') leave();
}
function snapNow() {
  if (!run || run.phase !== 'pre' || !started) return;
  run.snap(); pulseAll(0.25, 40); audio.snap();
}

function onEvent(e, sim) {
  const head = headPose();
  const dr = 'id' in e ? sim.drones.find((x) => x.id === e.id) : null;
  if (e.kind === 'free' && dr && dr.edge) audio.edge(earOf(head, dr).side);
  if (e.kind === 'strain') audio.strain();
  if (e.kind === 'pickup') audio.pickup();
  if (e.kind === 'missed') audio.missed();
  if (e.kind === 'near') {
    audio.near();
    fx.nearT = run.clock; fx.nearSide = dr ? earOf(head, dr).side : 0;
    const side = fx.nearSide > 0 ? 'right' : 'left';
    pulse(ctrls.find((c) => c.hand === side), 0.5, 70);
  }
  if (e.kind === 'commit') { audio.lock(); pulseAll(0.15, 25); }
  if (e.kind === 'clutch') { audio.clutch(); pulseAll(0.6, 100); }
  if (e.kind === 'release') audio.toss();
  // a drone got to him after the ball was out: a late hit, felt and counted, the run goes on
  if (e.kind === 'late') { fx.lateT = run.clock; audio.late(); pulseAll(0.5, 120); }
}
function onResult(res) {
  if (res.kind === 'catch') { fx.catchT = run.clock; audio.catch(run.streak); pulse(throwing(), 0.7, 90); }
  if (res.kind === 'drop' || res.kind === 'dead') audio.drop();
  if (res.kind === 'dead') fx.deadT = run.clock;
  if (res.kind === 'drop') { fx.dropT = run.clock; fx.dropWhy = res.why; }
  if (res.kind === 'hit' || res.kind === 'snatch') { fx.hitT = run.clock; fx.overT = run.clock; audio.hit(); pulseAll(1, 300); }
}

function finish() {
  const st = { ...(progress().rooftop || {}) };
  rep = report(run);
  const before = unlocked(G, st.best || 0);
  rep.newBest = run.score > (st.best || 0);
  if (rep.newBest) { st.best = run.score; st.timeline = run.timeline; }
  st.lastLevel = run.level; st.runs = (st.runs || 0) + 1; st.deliveries = (st.deliveries || 0) + run.deliveries;
  saveRooftop(st);
  const after = unlocked(G, st.best || 0);
  rep.best = st.best || 0;
  rep.fresh = [...after.jackets.filter((u) => !before.jackets.includes(u)).map((u) => `${u.name} jacket`), ...after.trails.filter((u) => !before.trails.includes(u)).map((u) => `${u.name} trail`)];
  rep.tip = rep.endWhy === 'covered' ? 'Intercepted: his lantern was blue, his watcher on him. Throw only to gold.'
    : rep.endWhy === 'late' ? 'Intercepted: his lantern was orange, closing: his watcher got back before the package. Throw only to gold.'
    : rep.endWhy === 'strip' ? 'Strip-sack: the drone got you before the ball was out. Start the throw sooner, or move first.'
    : rep.endBy === 'edge' ? 'An edge got around you. When one breaks free on the outside, step UP: it can\'t turn up into the pocket.'
    : rep.endBy === 'free' ? 'A free drone got you. Nobody blocked it: get the ball out fast, or keep your wingman in on it.'
    : rep.end === 'hit' ? 'An inside drone got you. When it turns red, step off its line.' : '';
  reportShown = true; started = false;
  fx.boardAt = wall();
  renderStatus();
}

// ------------------------------------------------------------------ input: his body, trigger, A/B
// He moves with his legs and body (owner, 2026-12-24: the stick doesn't build a QB's instincts). The world is fixed to
// his room: where he stood when he stepped into VR is his spot at the start of every play, and his head's position
// from there is where he is on the roof. Only the toss and the board buttons use the controllers.
const SPOT = R.courier.start; // [x, z] on the roof
/** "Back to your spot" shows before the snap when he is farther than this from it (metres). */
const OFF_SPOT = 0.35;
let body = { x: 0, z: 0 }, bodyPrev = null;
/** His head in his room, from where he stood when he stepped into VR (game axes: x right, z ahead). */
function readBody(xrFrame) {
  const ref = renderer.xr.getReferenceSpace();
  const pose = xrFrame && ref ? xrFrame.getViewerPose(ref) : null;
  if (pose) return { x: pose.transform.position.x, z: -pose.transform.position.z };
  return { x: world.camera.position.x, z: -world.camera.position.z };
}
/** Body mode: in the headset, unless ?autoplay is playing the right play itself. */
const bodyMode = () => renderer.xr.isPresenting && !autoplay;
function onTrigger(c) {
  if (!renderer.xr.isPresenting) return;
  const { o: ro, d: rd } = rayOf(c);
  if (boardKind()) { const id = world.buttonAt(ro, rd); if (id) { pulse(c, 0.3, 30); pressBoard(id); } return; }
  if (!started) return;
  if (run.phase === 'pre') {
    // before the snap: point at a back-row drone to keep his wingman in on it (again to send him out)
    const id = aimPick(ro, rd, world.threatTargets(run, preT), 14);
    if (id) { run.callRb(run.rb === id ? null : id); pulse(c, 0.2, 30); }
    return;
  }
  if (run.phase === 'live' && run.sim.holding) {
    const id = aimPick(ro, rd, world.friendTargets(run), 12);
    if (id) { run.act({ kind: 'toss', target: id }); pulse(c, 0.35, 40); }
  }
}
function pollControllers() {
  for (const c of ctrls) {
    const gp = c.source && c.source.gamepad;
    if (!gp) continue;
    const now = gp.buttons.map((b) => b.pressed);
    // on the board: A or X is start / run again, B or Y leaves VR
    if (now[4] && !c.down[4]) pressBoard('primary');
    if (now[5] && !c.down[5]) pressBoard('secondary');
    c.down = now;
  }
}

// ------------------------------------------------------------------ the loop
renderer.setAnimationLoop((time, xrFrame) => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (renderer.xr.isPresenting) pollControllers();
  const moving = bodyMode();
  if (moving) body = readBody(xrFrame);
  const from = bodyPrev || body;
  if (started && run.phase !== 'over') {
    acc += dt;
    // the game steps at 120 Hz, the headset at 72-90: spread this frame's move over its steps
    const n = Math.max(1, Math.floor(acc / STEP));
    let k = 0;
    while (acc >= STEP && run.phase !== 'over') {
      acc -= STEP; k++;
      const before = run.sim, phase = run.phase, level = run.level, streak = run.streak, pop = run.pop;
      let u = taps.length ? { tap: taps.shift() } : {};
      if (moving && run.phase === 'live') {
        const f = Math.min(1, k / n);
        u = { at: { x: SPOT[0] + from.x + (body.x - from.x) * f, z: SPOT[1] + from.z + (body.z - from.z) * f } };
      }
      if (run.phase === 'pre' && autoplay && run.clock - preT > 0.8) { run.callRb(idealRb(run.round)); snapNow(); }
      // no GO button (owner, 2026-11-03): 3, 2, 1 and the snap
      if (run.phase === 'pre' && run.clock - preT >= R.beats.countdown) snapNow();
      if (run.phase === 'live' && autoplay) {
        if (policySim !== run.sim) { policySim = run.sim; policy = idealPolicy(G); }
        const a = policy(run.sim); if (a.action) run.act(a.action); u = a;
      }
      run.step(u);
      for (const e of before.events) onEvent(e, before);
      if (phase === 'live' && run.phase !== 'live') onResult(before.result);
      if (run.sim !== before && run.phase === 'pre') { newRound(); if (run.level > level) { fx.level = run.level; fx.levelT = run.clock; audio.level(); } }
      if (run.pop !== pop) fx.popT = run.clock;
      if (run.streak !== streak) audio.streak(run.streak);
    }
  } else if (started && run.phase === 'over') {
    run.clock += dt; // keep the hit beat moving, then the run report
    if (run.clock - fx.overT >= R.beats.over) finish();
  }
  bodyPrev = moving ? body : null;
  frame(dt);
  renderer.render(world.scene, world.camera);
});

/** Everything drawn this frame that isn't the game state itself: aim, flashes, sound by ear, panels. */
function frame(dt) {
  const t = run.clock;
  // what each controller points at (the friend he'd toss to, or the drone his wingman would take)
  let aimFriend = null, aimThreat = null, hoverButton = null;
  const board = boardKind();
  if (board !== lastBoard) { lastBoard = board; if (board) fx.boardAt = Math.max(fx.boardAt, wall() - (board === 'start' ? BOARD_GUARD : 0)); }
  if (board) for (const c of ctrls) { if (!c.source || hoverButton) continue; const { o: ro, d: rd } = rayOf(c); hoverButton = world.buttonAt(ro, rd); }
  if (renderer.xr.isPresenting && started) {
    const order = [throwing(), ...ctrls].filter((c, i, a) => c && c.source && a.indexOf(c) === i);
    for (const c of order) {
      const { o: ro, d: rd } = rayOf(c);
      if (run.phase === 'live' && run.sim.holding && !aimFriend) aimFriend = aimPick(ro, rd, world.friendTargets(run), 12);
      if (run.phase === 'pre' && !aimThreat) aimThreat = aimPick(ro, rd, world.threatTargets(run, preT), 14);
    }
  }
  // full-view flashes: dark for the leap to the next roof (and while the next play is dealt), red on a hit, warm on a catch
  let fade = 0;
  if (run.phase === 'jump') fade = Math.min(1, Math.max(0, (run.phaseT - (R.beats.jump - 0.55)) / 0.4));
  const roundIn = ago(t, fx.roundT, 0.45);
  if (roundIn >= 0) fade = Math.max(fade, 1 - roundIn);
  // stepping into VR or starting again: fade in on the real clock (the game clock waits for the trigger)
  const wallIn = ago(wall(), fx.wallFade, 0.6);
  if (wallIn >= 0) fade = Math.max(fade, 1 - wallIn);
  const hitU = ago(t, fx.hitT, 0.6), catchU = ago(t, fx.catchT, 0.4);
  const hitA = hitU >= 0 && (started || run.phase === 'over') ? 0.55 * (1 - hitU) : 0;
  const catchA = catchU >= 0 ? 0.12 * (1 - catchU) : 0;
  const flash = fade > 0.001 ? { color: 0x000000, opacity: fade } : hitA > 0 ? { color: 0xff1e3c, opacity: hitA } : { color: 0xffbe78, opacity: catchA };
  const nm = t - fx.nearT;
  const nearMiss = nm >= 0 && nm < 0.3 ? { side: fx.nearSide, a: 0.6 * (1 - nm / 0.3) } : null;
  const tc = throwing();
  let handPos = null;
  if (tc) { tc.grip.updateWorldMatrix(true, false); handPos = new THREE.Vector3().setFromMatrixPosition(tc.grip.matrixWorld); }
  // on a flat screen (before VR, or ?autoplay on a computer) the view sways a little so the city reads as 3D
  if (!renderer.xr.isPresenting) world.camera.rotation.set(-0.05, started ? 0 : Math.sin(performance.now() / 4000) * 0.25, 0);
  const moving = bodyMode(), offSpot = moving && Math.hypot(body.x, body.z) > OFF_SPOT;
  const unseen = world.update(run, {
    t, dt, preT, started, aimFriend, aimThreat, holdHand: tc ? tc.grip : null, handPos, flash, nearMiss, presenting: renderer.xr.isPresenting, board: !!board,
    // body mode: the rig is his room, anchored at his spot; the ring at his feet marks it
    rig: moving ? { x: SPOT[0], z: SPOT[1] } : null, spot: moving ? { warn: offSpot && run.phase === 'pre' } : null,
  });
  for (const u of unseen) audio.buzz(u.side, u.near);
  panels();
  // the buttons wake up once the guard has passed, so he sees when a press will count
  const armed = board && wall() - fx.boardAt >= BOARD_GUARD;
  world.setButtons(board ? { primary: board === 'report' ? 'RUN AGAIN' : 'START', secondary: 'LEAVE VR' } : null, armed ? hoverButton : null);
}

// ------------------------------------------------------------------ panels in the world
function panels() {
  const P = world.panels, inPlay = started && (renderer.xr.isPresenting || autoplay);
  // the score bug
  if (inPlay) {
    let ghostTxt = '';
    if (ghost && ghost.length > 1) {
      const sec = Math.min(ghost.length - 1, Math.floor(run.clock)), u = Math.min(1, run.clock - Math.floor(run.clock));
      const atBest = sec + 1 < ghost.length ? ghost[sec] + (ghost[sec + 1] - ghost[sec]) * u : ghost[ghost.length - 1];
      const diff = Math.round(run.score - atBest);
      ghostTxt = diff >= 0 ? `+${diff.toLocaleString()} vs best` : `${diff.toLocaleString()} vs best`;
    }
    const mult = `×${run.multiplier.toFixed(2).replace(/\.?0+$/, '')}`;
    P.score.draw(`${run.score}|${mult}|${run.level}|${ghostTxt}`, (x, w, h) => {
      x.fillStyle = 'rgba(10,8,22,0.82)'; roundRect(x, 2, 2, w - 4, h - 4, h / 2.4); x.fill();
      x.textBaseline = 'middle'; x.textAlign = 'left';
      let cx = h * 0.45;
      const put = (text, font, color, gap) => { x.font = font; x.fillStyle = color; x.fillText(text, cx, h / 2 + 2); cx += x.measureText(text).width + gap; };
      put(run.score.toLocaleString(), `800 ${h * 0.55}px ${FONT}`, '#FFFFFF', h * 0.4);
      put(mult, `800 ${h * 0.42}px ${FONT}`, run.streak >= 2 ? '#FFD84D' : 'rgba(255,255,255,0.8)', h * 0.35);
      put(`Level ${run.level}`, `700 ${h * 0.38}px ${FONT}`, 'rgba(255,255,255,0.75)', 0);
      if (ghostTxt) { x.textAlign = 'right'; x.fillStyle = ghostTxt.startsWith('+') ? '#7EE2A8' : '#FF8FA8'; x.font = `700 ${h * 0.36}px ${FONT}`; x.fillText(ghostTxt, w - h * 0.45, h / 2 + 2); }
    });
  } else P.score.draw('off', null);

  // the call-outs: countdown, score pops, level up, nobody open, and the guide for his first runs
  let big = '', small = '', kind = '';
  if (inPlay) {
    const s = run.sim, holding = run.phase === 'live' && s.holding;
    if (run.phase === 'pre') {
      big = String(Math.max(1, Math.ceil(R.beats.countdown - (run.clock - preT))));
      const t = run.round.threats.find((x) => x.id === run.rb);
      small = bodyMode() && Math.hypot(body.x, body.z) > OFF_SPOT ? 'Step back to your spot: the ring at your feet.'
        : t ? 'Your wingman stays in on that drone. Point and pull the trigger again to send him out.'
        : run.round.threats.length ? 'Wingman breaks out. Point at a back-row drone and pull the trigger to keep him in on it.' : '';
    } else if (run.pop && ago(run.clock, fx.popT, 0.9) >= 0) {
      big = `${run.pop.points >= 0 ? '+' : ''}${run.pop.points}  ${run.pop.label}`; kind = run.pop.points < 0 ? 'lock' : 'gold';
    } else if (ago(run.clock, fx.levelT, 1.2) >= 0) {
      big = `LEVEL ${fx.level}`; kind = 'gold';
    } else if (run.phase !== 'pre' && ago(run.clock, fx.dropT, 1.2) >= 0) {
      big = 'INCOMPLETE'; kind = 'warn';
      small = fx.dropWhy === 'feet' ? 'it sailed: set your feet before you throw' : fx.dropWhy === 'late' ? 'his window shut before it got there' : "his lantern wasn't fully gold yet";
    } else if (run.phase !== 'pre' && ago(run.clock, fx.lateT, 1.0) >= 0) {
      big = 'LATE HIT'; small = 'the ball was already out: the run goes on'; kind = 'warn';
    } else if (run.phase !== 'pre' && ago(run.clock, fx.deadT, 1.2) >= 0) {
      big = 'NOBODY OPEN'; small = 'every lantern went out: toss sooner'; kind = 'warn';
    } else if (guided && run.phase === 'live') {
      const loose = live(s), lit = holding && s.friends.find((f) => lanternOf(G, f, s.t, s).state === 'open');
      const closingOnly = holding && !lit && s.friends.some((f) => lanternOf(G, f, s.t, s).state === 'closing');
      if (loose.some((dd) => dd.edge)) { big = 'EDGE COMING AROUND! STEP UP'; kind = 'lock'; }
      else if (loose.some((dd) => dd.committed)) { big = 'RED! STEP OFF ITS LINE'; kind = 'lock'; }
      else if (lit) { big = `GOLD! POINT AT ${friendNumber(s.friends, lit.id)}, PULL THE TRIGGER`; kind = 'gold'; }
      else if (closingOnly) { big = 'ORANGE IS CLOSING · TOO LATE FOR HIM'; kind = 'warn'; }
      else if (s.drones.some((dd) => dd.phase === 'held' && s.t >= dd.freeT - R.protection.strain)) { big = 'A BEAM IS BREAKING · FEEL IT'; kind = 'warn'; }
      else if (holding) { big = 'EYES UP · GOLD IS OPEN, BLUE IS COVERED'; kind = 'warn'; }
    }
  }
  const pre = run.phase === 'pre' && inPlay;
  P.call.draw(big || small ? `${big}|${small}|${kind}` : 'off', big || small ? (x, w, h) => {
    const col = kind === 'gold' ? '#FFD84D' : kind === 'lock' ? '#FF3B6B' : kind === 'warn' ? '#FFFFFF' : '#FFFFFF';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = 'rgba(10,8,22,0.7)'; roundRect(x, 4, pre ? 4 : h * 0.12, w - 8, pre ? h - 8 : h * 0.62, 40); x.fill();
    if (pre) {
      x.fillStyle = '#FFFFFF'; fit(x, big, w * 0.9, h * 0.5, 900); x.fillText(big, w / 2, h * 0.36);
      // off his spot: the loudest thing on the panel (gold, bigger)
      const offSpot = small.startsWith('Step back');
      if (small) { x.fillStyle = offSpot ? '#FFD84D' : 'rgba(214,226,255,0.92)'; fit(x, offSpot ? small.toUpperCase() : small, w * 0.94, h * (offSpot ? 0.17 : 0.12), offSpot ? 900 : 600); x.fillText(offSpot ? small.toUpperCase() : small, w / 2, h * 0.8); }
    } else {
      x.fillStyle = col; fit(x, big, w * 0.92, h * 0.24, 900); x.fillText(big, w / 2, h * (small ? 0.34 : 0.43));
      if (small) { x.fillStyle = 'rgba(255,255,255,0.85)'; fit(x, small, w * 0.92, h * 0.12, 600); x.fillText(small, w / 2, h * 0.58); }
    }
  } : null);

  // the board: before the first run in VR, and the run report
  const showStart = renderer.xr.isPresenting && !started && !reportShown;
  if (showStart) {
    const best = (progress().rooftop || {}).best || 0;
    P.board.draw(`start|${best}`, (x, w, h) => {
      board(x, w, h);
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = '#FF4FB8'; x.font = `900 ${h * 0.11}px ${FONT}`; x.fillText('ROOFTOP RUN', w / 2, h * 0.11);
      x.fillStyle = 'rgba(255,255,255,0.8)'; x.font = `700 ${h * 0.045}px ${FONT}`; x.fillText(best ? `Best ${best.toLocaleString()}` : 'First run', w / 2, h * 0.21);
      const rows = [['Your feet', 'step and slide: you move with your body'], ['Point + trigger', 'throw: it takes a moment to leave your hand'], ['Gold lantern', 'throw. Orange: closing, too late. Blue: covered'], ['Before the snap', 'point at a back drone: wingman stays in'], ['Red drone', 'step off its line'], ['Edge coming around', 'step UP']];
      rows.forEach(([a, b], i) => {
        const y = h * (0.31 + i * 0.068);
        x.textAlign = 'right'; x.fillStyle = '#FFD84D'; fit(x, a, w * 0.36, h * 0.052, 800); x.fillText(a, w * 0.42, y);
        x.textAlign = 'left'; x.fillStyle = '#FFFFFF'; fit(x, b, w * 0.5, h * 0.05, 600); x.fillText(b, w * 0.45, y);
      });
      x.textAlign = 'center'; x.fillStyle = '#3FE0FF'; x.font = `700 ${h * 0.04}px ${FONT}`; x.fillText('Start every play standing on the ring at your feet', w / 2, h * 0.7);
      x.fillStyle = 'rgba(214,226,255,0.85)'; x.font = `600 ${h * 0.036}px ${FONT}`; x.fillText('Point at a button and pull the trigger', w / 2, h * 0.76);
    });
  } else if (reportShown && rep) {
    P.board.draw(`report|${run.score}`, (x, w, h) => {
      board(x, w, h);
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = rep.newBest ? '#FFD84D' : '#FFFFFF'; x.font = `800 ${h * 0.055}px ${FONT}`; x.fillText(rep.newBest ? 'New best run!' : rep.end === 'snatch' ? 'Intercepted' : rep.endWhy === 'strip' ? 'Strip-sack' : 'Run over', w / 2, h * 0.075);
      x.fillStyle = '#FFFFFF'; x.font = `900 ${h * 0.11}px ${FONT}`; x.fillText(run.score.toLocaleString(), w / 2, h * 0.165);
      x.fillStyle = 'rgba(255,255,255,0.7)'; x.font = `600 ${h * 0.036}px ${FONT}`; x.fillText(rep.newBest ? `Your best is now ${run.score.toLocaleString()}` : `Best ${rep.best.toLocaleString()}`, w / 2, h * 0.24);
      const rows = [
        ['Deliveries', `${rep.deliveries} · level ${rep.level}`], ['Near misses · made him miss', `${rep.nearMisses} · ${rep.clutches}`],
        ['Drones dodged', `${rep.dodged} · edges beaten ${rep.edges}`], ['Missed lanterns · incomplete', `${rep.missed} · ${rep.incompletions}`],
        ...(rep.lateHits ? [['Hits after the throw', `${rep.lateHits} · ${rep.gotItOut} just as it left`]] : []),
        ...(rep.reads ? [['Wingman calls', `${rep.readsRight} of ${rep.reads} right · ${rep.pickups} pickups`]] : []),
        ['Blind side', `${rep.bySide.off.caught} of ${rep.bySide.off.lit} lanterns`], ['Throwing side', `${rep.bySide.throwing.caught} of ${rep.bySide.throwing.lit} lanterns`],
      ];
      rows.forEach(([a, b], i) => {
        const y = h * (0.31 + i * 0.047);
        x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = `600 ${h * 0.037}px ${FONT}`; x.fillText(a, w * 0.12, y);
        x.textAlign = 'right'; x.fillStyle = '#FFFFFF'; x.font = `800 ${h * 0.037}px ${FONT}`; x.fillText(b, w * 0.88, y);
      });
      let y = h * (0.31 + rows.length * 0.047) + h * 0.015;
      x.textAlign = 'center';
      if (rep.tip) { x.fillStyle = '#FFD84D'; x.font = `600 ${h * 0.031}px ${FONT}`; wrap(x, rep.tip, w / 2, y, w * 0.8, h * 0.038); y += h * 0.08; }
      if (rep.fresh.length) { x.fillStyle = '#7EE2A8'; x.font = `800 ${h * 0.032}px ${FONT}`; x.fillText(`Unlocked: ${rep.fresh.join(', ')}`, w / 2, y); }
    });
  } else P.board.draw('off', null);
}
/** Set the font, shrinking it until the text fits `maxW`. */
function fit(x, text, maxW, size, weight) {
  let px = size;
  x.font = `${weight} ${px}px ${FONT}`;
  while (px > 8 && x.measureText(text).width > maxW) { px *= 0.92; x.font = `${weight} ${px}px ${FONT}`; }
}
function board(x, w, h) {
  x.fillStyle = 'rgba(12,8,28,0.9)'; roundRect(x, 4, 4, w - 8, h - 8, 36); x.fill();
  x.strokeStyle = 'rgba(255,79,184,0.8)'; x.lineWidth = 5; x.stroke();
}
function wrap(x, text, cx, y, maxW, lh) {
  const words = text.split(' '); let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (x.measureText(test).width > maxW && line) { x.fillText(line, cx, y); line = word; y += lh; } else line = test;
  }
  if (line) x.fillText(line, cx, y);
}

// ------------------------------------------------------------------ the page around it (before and after VR)
async function vrSupported() {
  try { return !!navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr')); } catch { return false; }
}
async function enterVR() {
  // unlock sound inside the click (browsers start audio muted until a tap)
  audio.unlock();
  const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
  await renderer.xr.setSession(session);
}
renderer.xr.addEventListener('sessionstart', () => {
  document.body.classList.add('in-vr');
  audio.start();
  // quiet while the Quest's own menu is open
  const session = renderer.xr.getSession();
  session?.addEventListener('visibilitychange', () => audio.pause(session.visibilityState !== 'visible'));
  if (reportShown || started) newRun();
  fx.wallFade = performance.now() / 1000; // fade in
  for (const p of Object.values(world.panels)) p.reset();
  if (autoplay) go();
});
renderer.xr.addEventListener('sessionend', () => {
  document.body.classList.remove('in-vr');
  audio.stop();
  if (started || reportShown) newRun();
  onResize();
  renderStatus();
});
function onResize() {
  if (renderer.xr.isPresenting) return;
  world.resize();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', onResize);

async function renderStatus() {
  const st = progress().rooftop || {};
  $('best').textContent = st.best ? `Best run: ${st.best.toLocaleString()}` : 'No runs yet';
  const ok = await vrSupported();
  $('enter').hidden = !ok;
  $('status').textContent = !window.isSecureContext ? 'VR needs a secure page: open the https:// address.'
    : ok ? 'Headset ready. Press Enter VR, then pull the trigger to start.'
      : 'Open this page in the Meta Quest Browser to play in VR.';
}
$('enter').addEventListener('click', () => enterVR().catch((e) => { $('status').textContent = `Couldn't start VR: ${e.message}`; }));

newRun();
renderStatus();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const p of Object.values(world.panels)) p.reset(); });
// ?autoplay=1 on a computer: watch the right play run itself (for testing the Quest page without a headset)
if (autoplay && !params.has('emulate')) { document.body.classList.add('in-vr'); go(); }
// handy in the browser console
window.rooftopVR = { get run() { return run; }, world, renderer, go, again, get music() { return audio.music; } };
