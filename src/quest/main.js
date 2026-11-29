// Rooftop Run on the Meta Quest (docs/plans/rooftop-vr.md): the iPad's Pocket workout in VR. The run, the rules and
// the scoring are src/rooftop's, unchanged and deterministic; this file runs the WebXR session, reads the Quest
// controllers (one flick, one step; point at a gold lantern and pull the trigger to toss), buzzes the controllers,
// plays the iPad's sound, keeps the same progress as the iPad game, and puts the score and prompts in the world.
import * as THREE from 'three';
import raw from 'virtual:content';
import { parsePlayContent } from '../play/content';
import { STEP, Run, makeGame, idealPolicy, idealRb, isLit, friendNumber, report, unlocked, live } from '../rooftop';
import { sound } from '../game/rooftop.js';
import { aimPick, createFlick, earOf } from './controls';
import { createWorld, roundRect } from './world.js';

const params = new URLSearchParams(location.search);
const autoplay = params.get('autoplay') === '1';
// `?emulate` turns a computer's browser into a pretend Quest 2 for testing (Meta's IWER); loaded only when asked
if (params.has('emulate')) {
  const { installEmulator } = await import('./emulator.js');
  await installEmulator(params.get('emulate') || 'quest2');
}

const C = parsePlayContent(raw);
const G = makeGame(raw.rooftop, C.quarterback.throwing_hand);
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
const audio = sound();

const ctrls = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
  world.rig.add(ray, grip);
  const c = { ray, grip, source: null, hand: 'none', flick: createFlick(), down: [] };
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
const fx = { wallFade: -9, roundT: -9, popT: -9, levelT: -9, level: 0, deadT: -9, overT: -9, hitT: -9, catchT: -9, nearT: -9, nearSide: 0 };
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
  newRound();
  fx.roundT = -9;
}
function newRound() { world.newRound(run); preT = run.clock; fx.roundT = run.clock; }

function go() {
  if (started || !run) return;
  started = true; reportShown = false;
  audio.start();
  preT = run.clock;
  last = performance.now(); acc = 0;
}
function again() { newRun(); go(); }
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
}
function onResult(res) {
  if (res.kind === 'catch') { fx.catchT = run.clock; audio.catch(run.streak); pulse(throwing(), 0.7, 90); }
  if (res.kind === 'drop' || res.kind === 'dead') audio.drop();
  if (res.kind === 'dead') fx.deadT = run.clock;
  if (res.kind === 'hit' || res.kind === 'snatch') { fx.hitT = run.clock; fx.overT = run.clock; audio.hit(); pulseAll(1, 300); }
}

function finish() {
  audio.stop();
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
  rep.tip = rep.end === 'snatch' ? 'A watcher was still on him: toss only when his lantern glows gold.'
    : rep.endBy === 'edge' ? 'An edge got around you. When one breaks free on the outside, step UP: it can\'t turn up into the pocket.'
    : rep.endBy === 'free' ? 'A free drone got you. Nobody blocked it: get the ball out fast, or keep your wingman in on it.'
    : rep.end === 'hit' ? 'An inside drone got you. When it turns red, step off its line.' : '';
  reportShown = true; started = false;
  renderStatus();
}

// ------------------------------------------------------------------ input: thumbstick flicks, trigger, A/B
function onTrigger(c) {
  if (!renderer.xr.isPresenting) return;
  if (reportShown) { again(); return; }
  if (!started) { go(); return; }
  const { o: ro, d: rd } = rayOf(c);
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
    // either thumbstick steps: one flick, one step (xr-standard: axes 2 and 3)
    const step = c.flick(gp.axes[2] || 0, gp.axes[3] || 0);
    if (step && started && run.phase === 'live' && taps.length < 6) taps.push(step);
    const now = gp.buttons.map((b) => b.pressed);
    // A or X: start / run again; B or Y on the run report: leave VR
    if (now[4] && !c.down[4]) { if (reportShown) again(); else if (!started) go(); }
    if (now[5] && !c.down[5] && reportShown) renderer.xr.getSession()?.end();
    c.down = now;
  }
}

// ------------------------------------------------------------------ the loop
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (renderer.xr.isPresenting) pollControllers();
  if (started && run.phase !== 'over') {
    acc += dt;
    while (acc >= STEP && run.phase !== 'over') {
      acc -= STEP;
      const before = run.sim, phase = run.phase, level = run.level, streak = run.streak, pop = run.pop;
      let u = taps.length ? { tap: taps.shift() } : {};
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
  frame(dt);
  renderer.render(world.scene, world.camera);
});

/** Everything drawn this frame that isn't the game state itself: aim, flashes, sound by ear, panels. */
function frame(dt) {
  const t = run.clock;
  // what each controller points at (the friend he'd toss to, or the drone his wingman would take)
  let aimFriend = null, aimThreat = null;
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
  fade = Math.max(fade, 1 - Math.min(1, (t - fx.roundT) / 0.45));
  // stepping into VR: fade in on the real clock (the game clock waits for the trigger)
  fade = Math.max(fade, 1 - Math.min(1, (performance.now() / 1000 - fx.wallFade) / 0.6));
  const hitA = started || run.phase === 'over' ? Math.max(0, 0.55 * (1 - (t - fx.hitT) / 0.6)) : 0;
  const catchA = Math.max(0, 0.12 * (1 - (t - fx.catchT) / 0.4));
  const flash = fade > 0.001 ? { color: 0x000000, opacity: fade } : hitA > 0 ? { color: 0xff1e3c, opacity: hitA } : { color: 0xffbe78, opacity: catchA };
  const nm = t - fx.nearT;
  const nearMiss = nm >= 0 && nm < 0.3 ? { side: fx.nearSide, a: 0.6 * (1 - nm / 0.3) } : null;
  const tc = throwing();
  let handPos = null;
  if (tc) { tc.grip.updateWorldMatrix(true, false); handPos = new THREE.Vector3().setFromMatrixPosition(tc.grip.matrixWorld); }
  // on a flat screen (before VR, or ?autoplay on a computer) the view sways a little so the city reads as 3D
  if (!renderer.xr.isPresenting) world.camera.rotation.set(-0.05, started ? 0 : Math.sin(performance.now() / 4000) * 0.25, 0);
  const unseen = world.update(run, { t, dt, preT, started, aimFriend, aimThreat, holdHand: tc ? tc.grip : null, handPos, flash, nearMiss, presenting: renderer.xr.isPresenting });
  for (const u of unseen) audio.buzz(u.side, u.near);
  panels();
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
      small = t ? 'Your wingman stays in on that drone. Point and pull the trigger again to send him out.'
        : run.round.threats.length ? 'Wingman breaks out. Point at a back-row drone and pull the trigger to keep him in on it.' : '';
    } else if (run.pop && run.clock - fx.popT < 0.9) {
      big = `${run.pop.points >= 0 ? '+' : ''}${run.pop.points}  ${run.pop.label}`; kind = run.pop.points < 0 ? 'lock' : 'gold';
    } else if (run.clock - fx.levelT < 1.2) {
      big = `LEVEL ${fx.level}`; kind = 'gold';
    } else if (run.phase !== 'pre' && run.clock - fx.deadT < 1.2) {
      big = 'NOBODY OPEN'; small = 'every lantern went out: toss sooner'; kind = 'warn';
    } else if (guided && run.phase === 'live') {
      const loose = live(s), lit = holding && s.friends.find((f) => isLit(G, f, s.t));
      if (loose.some((dd) => dd.edge)) { big = 'EDGE COMING AROUND! FLICK UP'; kind = 'lock'; }
      else if (loose.some((dd) => dd.committed)) { big = 'RED! FLICK OFF ITS LINE'; kind = 'lock'; }
      else if (lit) { big = `GOLD! POINT AT ${friendNumber(s.friends, lit.id)}, PULL THE TRIGGER`; kind = 'gold'; }
      else if (s.drones.some((dd) => dd.phase === 'held' && s.t >= dd.freeT - R.protection.strain)) { big = 'A BEAM IS BREAKING · FEEL IT'; kind = 'warn'; }
      else if (holding) { big = 'EYES UP · WATCH FOR A GOLD LANTERN'; kind = 'warn'; }
    }
  }
  const pre = run.phase === 'pre' && inPlay;
  P.call.draw(big || small ? `${big}|${small}|${kind}` : 'off', big || small ? (x, w, h) => {
    const col = kind === 'gold' ? '#FFD84D' : kind === 'lock' ? '#FF3B6B' : kind === 'warn' ? '#FFFFFF' : '#FFFFFF';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = 'rgba(10,8,22,0.7)'; roundRect(x, 4, pre ? 4 : h * 0.12, w - 8, pre ? h - 8 : h * 0.62, 40); x.fill();
    if (pre) {
      x.fillStyle = '#FFFFFF'; fit(x, big, w * 0.9, h * 0.5, 900); x.fillText(big, w / 2, h * 0.36);
      if (small) { x.fillStyle = 'rgba(214,226,255,0.92)'; fit(x, small, w * 0.92, h * 0.12, 600); x.fillText(small, w / 2, h * 0.8); }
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
      x.fillStyle = '#FF4FB8'; x.font = `900 ${h * 0.12}px ${FONT}`; x.fillText('ROOFTOP RUN', w / 2, h * 0.13);
      x.fillStyle = 'rgba(255,255,255,0.8)'; x.font = `700 ${h * 0.05}px ${FONT}`; x.fillText(best ? `Best ${best.toLocaleString()}` : 'First run', w / 2, h * 0.24);
      const rows = [['Flick a stick', 'one step'], ['Point + trigger', 'toss to a gold lantern'], ['Before the snap', 'point at a back drone: wingman stays in'], ['Red drone', 'step off its line'], ['Edge coming around', 'step UP']];
      rows.forEach(([a, b], i) => {
        const y = h * (0.36 + i * 0.09);
        x.textAlign = 'right'; x.fillStyle = '#FFD84D'; fit(x, a, w * 0.36, h * 0.058, 800); x.fillText(a, w * 0.42, y);
        x.textAlign = 'left'; x.fillStyle = '#FFFFFF'; fit(x, b, w * 0.5, h * 0.056, 600); x.fillText(b, w * 0.45, y);
      });
      x.textAlign = 'center'; x.fillStyle = '#3FE0FF'; x.font = `800 ${h * 0.07}px ${FONT}`; x.fillText('Pull the trigger to start', w / 2, h * 0.87);
    });
  } else if (reportShown && rep) {
    P.board.draw(`report|${run.score}`, (x, w, h) => {
      board(x, w, h);
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = rep.newBest ? '#FFD84D' : '#FFFFFF'; x.font = `800 ${h * 0.06}px ${FONT}`; x.fillText(rep.newBest ? 'New best run!' : 'Run over', w / 2, h * 0.09);
      x.fillStyle = '#FFFFFF'; x.font = `900 ${h * 0.13}px ${FONT}`; x.fillText(run.score.toLocaleString(), w / 2, h * 0.2);
      x.fillStyle = 'rgba(255,255,255,0.7)'; x.font = `600 ${h * 0.04}px ${FONT}`; x.fillText(rep.newBest ? `Your best is now ${run.score.toLocaleString()}` : `Best ${rep.best.toLocaleString()}`, w / 2, h * 0.29);
      const rows = [
        ['Deliveries', `${rep.deliveries} · level ${rep.level}`], ['Near misses', String(rep.nearMisses)], ['Last-second dodges', String(rep.clutches)],
        ['Drones dodged', `${rep.dodged} · edges beaten ${rep.edges}`], ['Missed lanterns', String(rep.missed)],
        ...(rep.reads ? [['Wingman calls', `${rep.readsRight} of ${rep.reads} right · ${rep.pickups} pickups`]] : []),
        ['Blind side', `${rep.bySide.off.caught} of ${rep.bySide.off.lit} lanterns`], ['Throwing side', `${rep.bySide.throwing.caught} of ${rep.bySide.throwing.lit} lanterns`],
      ];
      rows.forEach(([a, b], i) => {
        const y = h * (0.36 + i * 0.056);
        x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = `600 ${h * 0.042}px ${FONT}`; x.fillText(a, w * 0.12, y);
        x.textAlign = 'right'; x.fillStyle = '#FFFFFF'; x.font = `800 ${h * 0.042}px ${FONT}`; x.fillText(b, w * 0.88, y);
      });
      let y = h * (0.36 + rows.length * 0.056) + h * 0.02;
      x.textAlign = 'center';
      if (rep.tip) { x.fillStyle = '#FFD84D'; x.font = `600 ${h * 0.034}px ${FONT}`; wrap(x, rep.tip, w / 2, y, w * 0.76, h * 0.042); y += h * 0.09; }
      if (rep.fresh.length) { x.fillStyle = '#7EE2A8'; x.font = `800 ${h * 0.036}px ${FONT}`; x.fillText(`Unlocked: ${rep.fresh.join(', ')}`, w / 2, y); }
      x.fillStyle = '#3FE0FF'; x.font = `800 ${h * 0.045}px ${FONT}`; x.fillText('Trigger or A: run again   ·   B: leave VR', w / 2, h * 0.93);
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
  audio.start(); audio.stop();
  const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
  await renderer.xr.setSession(session);
}
renderer.xr.addEventListener('sessionstart', () => {
  document.body.classList.add('in-vr');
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
window.rooftopVR = { get run() { return run; }, world, renderer, go, again };
