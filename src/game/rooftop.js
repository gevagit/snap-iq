// Rooftop Run (docs/plans/rooftop.md): the Pocket workout. A courier on neon rooftops at night, seen through his own
// eyes. Before each play he sees the rush, his protectors and his wingman, keeps the wingman in on a threat (or not) and hits GO;
// then he feels the rush break through, steps up from the edges, slides off inside drones' lines, and tosses to a
// friend the moment his lantern lights. The rules and every number live in src/rooftop and
// content/rooftop/rules.yaml; this file draws the city, plays the sound, takes input (touch, keyboard, mouse, game
// controller) and keeps score. Drawn in 2D canvas, no bought art.
import { STEP, Run, idealPolicy, idealRb, lanternOf, separation, tossKeys, friendNumber, report, unlocked, offSign, live, RB_ID } from '../rooftop';
import { createMusic } from './music.js';

// Two layouts (owner, 2026-11-01), keys by where they sit on the keyboard (e.code), not what they type, so they work
// with any layout (Hebrew too). Righty: move with the right hand (arrows; the joystick on the right of the iPad), toss
// with the left (Q W E R T; the buttons bottom left). Lefty, flipped: W A S D and the joystick on the left, Y U I O P
// and the buttons bottom right. One press, one step; the number keys toss in both.
const LAYOUTS = {
  righty: {
    move: { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }, moveName: 'the arrow keys', moveShort: 'ARROWS',
    toss: { KeyQ: '1', KeyW: '2', KeyE: '3', KeyR: '4', KeyT: '5' }, letters: 'QWERT',
  },
  lefty: {
    move: { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] }, moveName: 'W A S D', moveShort: 'W A S D',
    toss: { KeyY: '1', KeyU: '2', KeyI: '3', KeyO: '4', KeyP: '5' }, letters: 'YUIOP',
  },
};
// friends are numbered left to right; the number keys toss too (top row or keypad)
const TOSS_DIGITS = { Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4', Digit5: '5', Numpad1: '1', Numpad2: '2', Numpad3: '3', Numpad4: '4', Numpad5: '5' };
// game controller (standard mapping): X Y A B RB toss to friends 1 to 5, left to right
const PAD_TOSS = { 2: '1', 3: '2', 0: '3', 1: '4', 5: '5' };
// the d-pad steps: up, down, left, right
const PAD_STEP = { 12: [0, 1], 13: [0, -1], 14: [-1, 0], 15: [1, 0] };
const GOLD = '#FFD84D', GOLD_CORE = '#FFF4C2', HUNT = '#3FE0FF', LOCK = '#FF3B6B', WATCH = '#FF9A3C';
// a covered friend (his watcher on him): blue lantern, blue tag with an X (owner, 2026-12-25: throwing at blue is picked off)
const COVER = '#3F6BFF', COVER_TAG = 'rgba(28,52,150,0.9)';
// closing (owner, 2026-12-26): lit, but a throw now would get there after his window shuts: orange, with a "!"
const CLOSING = '#FF8A1E';
const NEON = ['#FF4FB8', '#3FE0FF', '#A8FF3E', '#B26BFF', '#FF9A3C'];
const FONT = '"Archivo", "Helvetica Neue", Arial, sans-serif';
const FOV = (100 * Math.PI) / 180;
const HORIZON = 0.43;

/** A small seeded random source for the city's look (the game itself uses src/rooftop's seeded rounds). */
function looks(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function initRooftop(ctx) {
  const { G, $, show, progress, save, renderHome } = ctx;
  const R = G.r;
  const canvas = $('roofView');
  const g = canvas.getContext('2d');
  const autoplay = new URLSearchParams(location.search).get('autoplay') === '1';
  const fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  let run = null, raf = 0, last = 0, acc = 0, policy = null, policySim = null, on = false, started = false;
  let W = 0, H = 0, DPR = 1, F = 1, layers = null;
  let gpPrev = [];
  const fx = { lateT: -9, dropT: -9, dropWhy: null, snapT: -9, edgeT: -9, missT: -9, tapT: -9, tapX: 0, tapZ: 0, shakeT: -9, nearT: -9, nearSide: 0, catchT: -9, catchAt: null, popT: -9, commitT: -9, overT: -9, deadT: -9, level: 0, levelT: -9 };
  let ghost = null, look = { jacket: null, trail: null }, guided = true, layout = 'righty';
  const trails = new Map();
  const audio = sound();
  document.addEventListener('visibilitychange', () => audio.pause(document.hidden));

  // ------------------------------------------------------------ sizes and the cached city
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    F = W / 2 / Math.tan(FOV / 2);
    layers = city(W, H);
  }
  window.addEventListener('resize', () => { if (on) { resize(); draw(); } });

  /** The sky, the far skyline in three layers (with a lit-window copy that brightens with the streak), the street glow. */
  function city(w, h) {
    const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = Math.round(cw * DPR); c.height = Math.round(ch * DPR); const x = c.getContext('2d'); x.scale(DPR, DPR); return [c, x]; };
    // wider than the view, so the city slides when his head turns
    const hy = h * HORIZON, VW = w * 1.6;
    const [sky, s] = mk(VW, h);
    let gr = s.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#05030F'); gr.addColorStop(0.32, '#1A0B33'); gr.addColorStop(HORIZON, '#3B1458'); gr.addColorStop(HORIZON + 0.02, '#160A26'); gr.addColorStop(1, '#030208');
    s.fillStyle = gr; s.fillRect(0, 0, VW, h);
    const rnd = looks(7);
    s.fillStyle = '#FFFFFF';
    for (let i = 0; i < 140; i++) { s.globalAlpha = 0.2 + rnd() * 0.6; const r = rnd() * 1.2 + 0.3; s.fillRect(rnd() * VW, rnd() * hy * 0.8, r, r); }
    s.globalAlpha = 1;
    // the moon, haloed
    const mx = VW * 0.68, my = h * 0.12, mr = Math.max(14, h * 0.035);
    gr = s.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 5); gr.addColorStop(0, 'rgba(255,214,240,0.25)'); gr.addColorStop(1, 'rgba(255,214,240,0)');
    s.fillStyle = gr; s.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    s.fillStyle = '#FBE9F7'; s.beginPath(); s.arc(mx, my, mr, 0, Math.PI * 2); s.fill();
    // a magenta haze along the horizon
    gr = s.createLinearGradient(0, hy - h * 0.18, 0, hy + h * 0.06); gr.addColorStop(0, 'rgba(255,79,184,0)'); gr.addColorStop(0.75, 'rgba(255,79,184,0.32)'); gr.addColorStop(1, 'rgba(255,79,184,0)');
    s.fillStyle = gr; s.fillRect(0, hy - h * 0.18, VW, h * 0.24);
    // skyline layers
    const sky3 = [];
    for (let L = 0; L < 3; L++) {
      const lw = VW, top = hy - h * (0.2 - L * 0.045), base = hy + h * (0.05 + L * 0.06);
      const [dark, d] = mk(lw, h), [lit, l] = mk(lw, h);
      const r2 = looks(31 + L * 17);
      const shade = ['#120A22', '#0D0719', '#080512'][L];
      let x = -10;
      while (x < lw) {
        const bw = (0.035 + r2() * 0.06) * w * (1 + L * 0.35), bh = (0.04 + r2() * (0.16 - L * 0.03)) * h * (1 + L * 0.2);
        const y = top + (hy - top) * r2() * 0.8 - bh * 0.4 + L * h * 0.02;
        d.fillStyle = shade; d.fillRect(x, y, bw, base - y + h);
        if (r2() < 0.3) { d.fillRect(x + bw * 0.45, y - bh * 0.25, Math.max(1, bw * 0.06), bh * 0.25); }
        // windows
        const cw = Math.max(2, bw / 9), ch = Math.max(2, cw * 1.3);
        for (let wy = y + ch; wy < base; wy += ch * 2) for (let wx = x + cw; wx < x + bw - cw; wx += cw * 2) {
          if (r2() < 0.42) { l.fillStyle = NEON[Math.floor(r2() * 5)]; l.globalAlpha = 0.35 + r2() * 0.5; l.fillRect(wx, wy, cw, ch); }
          else if (r2() < 0.25) { d.fillStyle = 'rgba(255,220,170,0.18)'; d.fillRect(wx, wy, cw, ch); d.fillStyle = shade; }
        }
        // a neon sign now and then
        if (r2() < 0.35) { l.globalAlpha = 0.9; l.fillStyle = NEON[Math.floor(r2() * 5)]; const sh = Math.max(3, h * 0.012); l.fillRect(x + bw * 0.15, y + bh * 0.25, bw * 0.7, sh); }
        x += bw + r2() * w * 0.012;
      }
      sky3.push({ dark, lit, lw });
    }
    // bake the skyline into the sky (one image), and its lit windows plus the horizon glow into a second one whose
    // brightness follows the streak: two full-screen copies a frame on the iPad instead of nine
    const [litAll, la] = mk(VW, h);
    for (const L of sky3) { s.drawImage(L.dark, 0, 0, L.lw, h); la.drawImage(L.lit, 0, 0, L.lw, h); }
    // glow sprites (soft round light), drawn with 'lighter'
    const sprite = (col) => { const [c, x] = mk(64, 64); const gg = x.createRadialGradient(32, 32, 0, 32, 32, 32); gg.addColorStop(0, col); gg.addColorStop(0.35, col.replace(/[\d.]+\)$/, '0.35)')); gg.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); x.fillStyle = gg; x.fillRect(0, 0, 64, 64); return c; };
    gr = la.createLinearGradient(0, hy - h * 0.16, 0, hy + h * 0.1); gr.addColorStop(0, 'rgba(255,79,184,0)'); gr.addColorStop(0.7, 'rgba(255,79,184,0.4)'); gr.addColorStop(1, 'rgba(255,79,184,0)');
    la.globalCompositeOperation = 'lighter'; la.fillStyle = gr; la.fillRect(0, hy - h * 0.16, VW, h * 0.26); la.globalCompositeOperation = 'source-over';
    const rain = []; const r3 = looks(99);
    for (let i = 0; i < 110; i++) rain.push([r3(), r3(), 0.5 + r3() * 0.8]);
    return {
      sky, litAll, VW, rain,
      glow: { gold: sprite('rgba(255,216,77,1)'), white: sprite('rgba(255,250,235,1)'), hunt: sprite('rgba(63,224,255,1)'), lock: sprite('rgba(255,59,107,1)'), watch: sprite('rgba(255,154,60,1)'), pink: sprite('rgba(255,79,184,1)'), cover: sprite('rgba(63,107,255,1)') },
    };
  }

  /** Each round's buildings: one under each friend, with its own window texture and neon trim. */
  function buildings(round) {
    const rnd = looks(round.seed);
    return round.friends.map((f, k) => {
      const c = document.createElement('canvas'); c.width = 48; c.height = 160; const x = c.getContext('2d');
      x.fillStyle = '#100A1E'; x.fillRect(0, 0, 48, 160);
      const col = NEON[(k + Math.floor(rnd() * 5)) % 5];
      for (let wy = 6; wy < 160; wy += 9) for (let wx = 4; wx < 44; wx += 8) if (rnd() < 0.45) { x.fillStyle = rnd() < 0.7 ? 'rgba(255,214,160,0.55)' : col; x.globalAlpha = 0.4 + rnd() * 0.5; x.fillRect(wx, wy, 4, 5); }
      x.globalAlpha = 1;
      return { f, tex: c, trim: col, half: 2.4 + rnd() * 0.8, deep: 6 + rnd() * 4 };
    });
  }

  // ------------------------------------------------------------ start, loop, end
  function start() {
    const p = progress();
    const st = p.rooftop || {};
    const fixed = Number(new URLSearchParams(location.search).get('seed'));
    const startLevel = Math.max(1, (st.lastLevel || 1) - R.ramp.restart_below);
    run = new Run(G, fixed || ((Date.now() / 1000) | 0), startLevel);
    ghost = st.timeline || null;
    for (const k of Object.keys(fx)) if (k.endsWith('T')) fx[k] = -9; // a new run's clock starts at 0: forget the last run's moments
    const un = unlocked(G, st.best || 0);
    look.jacket = (un.jackets.find((u) => u.id === st.jacket) || un.jackets[0]).color;
    look.trail = (un.trails.find((u) => u.id === st.trail) || un.trails[0]).color;
    on = true; started = false;
    // the music (owner, 2026-12-25): on from here until he leaves Rooftop Run, through ready screens and run reports
    audio.start(); audio.streak(0);
    guided = (st.runs || 0) < 5;
    setLayout(st.layout || 'righty');
    show('roof');
    $('rReport').hidden = true;
    $('rReady').hidden = false;
    $('rBest').textContent = st.best ? `Best ${st.best.toLocaleString()}` : 'First run';
    requestAnimationFrame(() => { resize(); newRound(); draw(); hud(); });
  }
  function go() {
    if (!on || started || $('rReady').hidden) return;
    $('rGo').blur();
    $('rReady').hidden = true;
    started = true;
    audio.start();
    last = performance.now(); acc = 0;
    raf = requestAnimationFrame(loop);
  }
  $('rGo').addEventListener('click', go);

  let blds = [], frameDt = 1 / 60, preT = 0;
  function newRound() {
    blds = buildings(run.round); trails.clear(); preT = run.clock;
    renderToss();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt; frameDt = dt;
    pollPad();
    while (acc >= STEP && run.phase !== 'over') {
      acc -= STEP;
      const before = run.sim, phase = run.phase, level = run.level, streak = run.streak, pop = run.pop;
      let u = input();
      if (run.phase === 'pre' && autoplay && run.clock - preT > 0.8) { run.callRb(idealRb(run.round)); snapNow(); }
      // no GO button (owner, 2026-11-03): 3, 2, 1 and the snap
      if (run.phase === 'pre' && run.clock - preT >= R.beats.countdown) snapNow();
      if (run.phase === 'live' && autoplay) { if (policySim !== run.sim) { policySim = run.sim; policy = idealPolicy(G); } const a = policy(run.sim); if (a.action) run.act(a.action); u = a; }
      run.step(u);
      for (const e of before.events) onEvent(e, before);
      if (phase === 'live' && run.phase !== 'live') onResult(before.result);
      if (run.sim !== before && run.phase === 'pre') { newRound(); if (run.level > level) { fx.level = run.level; fx.levelT = run.clock; audio.level(); } }
      if (run.pop !== pop) fx.popT = run.clock;
      if (run.streak !== streak) audio.streak(run.streak);
    }
    draw();
    hud();
    if (run.phase === 'over') {
      if (run.clock - fx.overT >= R.beats.over) { finish(); return; }
      run.clock += dt; // keep the hit beat moving
    }
    raf = requestAnimationFrame(loop);
  }
  /** The snap, at the end of the countdown. */
  function snapNow() {
    if (!run || run.phase !== 'pre' || !started) return;
    run.snap(); renderToss(); trails.clear(); fx.snapT = run.clock; audio.snap();
  }
  /** Before the snap: keep his wingman in on threat k (1 = the leftmost), or take him off it. */
  function pickThreat(k) {
    if (!run || run.phase !== 'pre') return;
    const t = [...run.round.threats].sort((a, b) => a.x - b.x)[k - 1];
    if (t) run.callRb(run.rb === t.id ? null : t.id);
  }
  function onEvent(e, sim) {
    if (e.kind === 'free') { const d = sim.drones.find((x) => x.id === e.id); if (d && d.edge) { fx.edgeT = run.clock; audio.edge(d.side); } }
    if (e.kind === 'strain') audio.strain();
    if (e.kind === 'pickup') audio.pickup();
    if (e.kind === 'missed') { fx.missT = run.clock; audio.missed(); }
    if (e.kind === 'near') { fx.nearT = run.clock; const d = sim.drones.find((x) => x.id === e.id); fx.nearSide = d ? Math.sign(d.x - sim.x) : 0; audio.near(); }
    if (e.kind === 'commit') { fx.commitT = run.clock; audio.lock(); }
    if (e.kind === 'clutch') { fx.nearT = run.clock; audio.clutch(); }
    if (e.kind === 'release') audio.toss();
    // a drone got to him after the ball was out: a late hit, counted, the run goes on
    if (e.kind === 'late') { fx.lateT = run.clock; audio.late(); }
  }
  function onResult(res) {
    if (res.kind === 'catch') { fx.catchT = run.clock; audio.catch(run.streak); }
    if (res.kind === 'drop' || res.kind === 'dead') audio.drop();
    if (res.kind === 'dead') fx.deadT = run.clock;
    if (res.kind === 'drop') { fx.dropT = run.clock; fx.dropWhy = res.why; }
    if (res.kind === 'hit' || res.kind === 'snatch') { fx.shakeT = run.clock; fx.overT = run.clock; audio.hit(); canvas.classList.add('over'); }
  }

  function end() {
    cancelAnimationFrame(raf);
    on = false; started = false; audio.stop();
    canvas.classList.remove('over');
    renderHome(); show('home');
  }
  $('rQuit').addEventListener('click', () => (run && run.phase !== 'over' && started ? finish() : end()));

  function finish() {
    cancelAnimationFrame(raf);
    const p = progress();
    const st = { ...(p.rooftop || {}) };
    const rep = report(run);
    const before = unlocked(G, st.best || 0);
    const newBest = run.score > (st.best || 0);
    if (newBest) { st.best = run.score; st.timeline = run.timeline; }
    st.lastLevel = run.level; st.runs = (st.runs || 0) + 1; st.deliveries = (st.deliveries || 0) + run.deliveries;
    p.rooftop = st; save();
    const after = unlocked(G, st.best || 0);
    const fresh = [...after.jackets.filter((u) => !before.jackets.includes(u)).map((u) => `${u.name} jacket`), ...after.trails.filter((u) => !before.trails.includes(u)).map((u) => `${u.name} trail`)];
    const f1 = (v) => (v == null ? '–' : `${v.toFixed(2)} s`);
    const cause = rep.endWhy === 'covered' ? 'Intercepted: his lantern was blue, his watcher on him. Throw only to gold.'
      : rep.endWhy === 'late' ? 'Intercepted: his lantern was orange, closing: his watcher got back before the package. Throw only to gold.'
      : rep.endWhy === 'strip' ? 'Strip-sack: the drone got you before the ball was out. Start the throw sooner, or move first.'
      : rep.endBy === 'edge' ? 'An edge got around you. When a drone breaks free on the outside, step UP: it can\'t turn up into the pocket.'
      : rep.endBy === 'free' ? 'A free drone got you. Nobody was blocking it: get the ball out fast, or keep your wingman in on it.'
      : rep.end === 'hit' ? 'An inside drone got you. When it turns red, step off its line.' : '';
    const side = (b, name) => `<li><b>${name}</b><span>${b.caught} of ${b.lit} lanterns</span></li>`;
    void f1;
    $('rRepTitle').textContent = newBest ? 'New best run!' : rep.end === 'snatch' ? 'Intercepted' : rep.endWhy === 'strip' ? 'Strip-sack' : 'Run over';
    $('rRepBig').textContent = run.score.toLocaleString();
    $('rRepSub').textContent = newBest ? `Your best is now ${run.score.toLocaleString()}` : `Best ${(st.best || 0).toLocaleString()}`;
    $('rRepList').innerHTML = [
      `<li><b>Deliveries</b><span>${rep.deliveries} · level ${rep.level}</span></li>`,
      `<li><b>Near misses</b><span>${rep.nearMisses}</span></li>`,
      `<li><b>Last-second dodges</b><span>${rep.clutches}</span></li>`,
      `<li><b>Drones dodged</b><span>${rep.dodged} · edges beaten ${rep.edges}</span></li>`,
      `<li><b>Missed lanterns</b><span>${rep.missed}</span></li>`,
      `<li><b>Incomplete</b><span>${rep.incompletions}</span></li>`,
      rep.lateHits ? `<li><b>Hits after the throw</b><span>${rep.lateHits} · ${rep.gotItOut} just as it left</span></li>` : '',
      rep.reads ? `<li><b>Wingman calls</b><span>${rep.readsRight} of ${rep.reads} right · ${rep.pickups} pickups</span></li>` : '',
      side(rep.bySide.off, 'Blind side'), side(rep.bySide.throwing, 'Throwing side'),
      cause ? `<li class="tip"><span>${cause}</span></li>` : '',
      fresh.length ? `<li class="unlock"><b>Unlocked</b><span>${fresh.join(', ')}</span></li>` : '',
    ].join('');
    $('rReport').hidden = false;
    started = false;
  }
  $('rAgain').addEventListener('click', () => { canvas.classList.remove('over'); start(); });
  $('rDone').addEventListener('click', end);

  // ------------------------------------------------------------ input: taps (keys, swipes, game controller), mouse
  // Every tap is one step; holding does nothing more, so he taps fast to go further (owner, 2026-10-31).
  const taps = [];
  function tap(x, z, power = 1) { if (on && started && run && run.phase === 'live' && taps.length < 6) { taps.push({ x, z, power }); fx.tapT = run.clock; fx.tapX = x; fx.tapZ = z; } }
  function input() { const t = taps.shift(); return t ? { tap: t } : {}; }
  function toss(id) { if (on && started && run.phase === 'live' && run.sim.holding) run.act({ kind: 'toss', target: id }); }
  function tossKey(k) { if (!run) return; if (run.phase === 'pre') { pickThreat(Number(k)); return; } const id = tossKeys(run.sim.friends).get(k); if (id) toss(id); }
  window.addEventListener('keydown', (e) => {
    if (!on) return;
    const k = e.code;
    if (k === 'Space' || k === 'Enter' || k === 'NumpadEnter') { e.preventDefault(); if (!started && !$('rReady').hidden) go(); else if (!$('rReport').hidden && k === 'Space') $('rAgain').click(); return; }
    const L = LAYOUTS[layout], toss = L.toss[k] || TOSS_DIGITS[k];
    if (toss) { tossKey(toss); return; }
    if (k === 'Escape') { $('rQuit').click(); return; }
    const v = L.move[k];
    if (v) { e.preventDefault(); if (!e.repeat) tap(v[0], v[1]); }
  });
  function gamepad() { const list = navigator.getGamepads ? navigator.getGamepads() : []; for (const p of list) if (p) return p; return null; }
  let stick = { x: 0, z: 0 };
  function pollPad() {
    const gp = gamepad(); if (!gp) return;
    const now = gp.buttons.map((b) => b.pressed);
    now.forEach((p, i) => {
      if (!p || gpPrev[i]) return;
      if (PAD_TOSS[i]) tossKey(PAD_TOSS[i]);
      if (i === 9) go();
      if (PAD_STEP[i]) tap(...PAD_STEP[i]);
    });
    gpPrev = now;
    // the stick: a flick past the middle is one step, it has to come back before the next
    const ax = gp.axes[0] || 0, az = -(gp.axes[1] || 0);
    for (const [v, key, step] of [[ax, 'x', [Math.sign(ax), 0]], [az, 'z', [0, Math.sign(az)]]]) {
      if (Math.abs(v) > 0.6 && Math.sign(v) !== stick[key]) { stick[key] = Math.sign(v); tap(...step); }
      else if (Math.abs(v) < 0.3) stick[key] = 0;
    }
  }
  // the joystick (one finger, the half of the screen under his off-hand thumb): it appears where the finger lands, so
  // he never has to look for it; each flick is a step that way, a sharper (faster) flick a longer, faster step.
  // Turning back mid-stroke is another step (owner's son, 2026-10-31).
  const stickEl = $('rStick'), baseEl = $('rStickBase'), knobEl = $('rStickKnob');
  const strokes = new Map();
  stickEl.addEventListener('pointerdown', (e) => {
    e.preventDefault(); stickEl.setPointerCapture(e.pointerId);
    strokes.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), dir: null, ox: e.clientX, oy: e.clientY });
    const r = stickEl.getBoundingClientRect();
    baseEl.style.left = `${e.clientX - r.left}px`; baseEl.style.top = `${e.clientY - r.top}px`;
    stickEl.classList.add('held'); knobEl.style.transform = '';
  });
  stickEl.addEventListener('pointermove', (e) => {
    const st = strokes.get(e.pointerId); if (!st) return;
    // the knob follows the finger, held inside the ring
    const kx = e.clientX - st.ox, ky = e.clientY - st.oy, km = Math.hypot(kx, ky), lim = 46, f = km > lim ? lim / km : 1;
    knobEl.style.transform = `translate(${kx * f}px, ${ky * f}px)`;
    const dx = e.clientX - st.x, dy = e.clientY - st.y, dist = Math.hypot(dx, dy);
    if (dist < 14) return;
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : dy > 0 ? 'd' : 'u';
    const now = performance.now(), speed = dist / Math.max(8, now - st.t); // px per ms
    st.x = e.clientX; st.y = e.clientY; st.t = now;
    if (dir === st.dir) return;
    st.dir = dir;
    const power = Math.min(R.courier.power_max, Math.max(1, 1 + (speed - 0.5) * 0.9));
    tap(dir === 'r' ? 1 : dir === 'l' ? -1 : 0, dir === 'u' ? 1 : dir === 'd' ? -1 : 0, power);
    stickEl.dataset.flash = dir; stickEl.classList.toggle('sharp', power > 1.3); stickEl.classList.remove('flash'); void stickEl.offsetWidth; stickEl.classList.add('flash');
  });
  const strokeEnd = (e) => { strokes.delete(e.pointerId); if (!strokes.size) { stickEl.classList.remove('held'); knobEl.style.transform = ''; } };
  stickEl.addEventListener('pointerup', strokeEnd); stickEl.addEventListener('pointercancel', strokeEnd);
  // a click (or tap) on a friend tosses to him
  canvas.addEventListener('pointerdown', (e) => {
    if (run && run.phase === 'pre') {
      // before the snap: a tap on a threat keeps his wingman in on it
      const r0 = canvas.getBoundingClientRect(), x0 = e.clientX - r0.left, y0 = e.clientY - r0.top;
      const order = [...run.round.threats].sort((a, b) => a.x - b.x);
      let k = 0, bd0 = 70;
      order.forEach((t, i) => { const p = project(t.x, R.drones.height, t.z); if (p && Math.hypot(p.x - x0, p.y - y0) < bd0) { bd0 = Math.hypot(p.x - x0, p.y - y0); k = i + 1; } });
      if (k) pickThreat(k);
      return;
    }
    if (!run || run.phase !== 'live') return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 60;
    for (const f of run.sim.friends) { const p = project(f.x, f.rise + 1.2, f.z); if (!p) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = f.id; } }
    if (best) toss(best);
  });

  // the toss buttons: 1 to 5 side by side, friends numbered left to right across his view, under his throwing thumb
  const tossEl = $('rToss');
  tossEl.innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-label="Toss to friend ${n}">${n}<small></small></button>`).join('');
  tossEl.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) { e.preventDefault(); tossKey(b.dataset.n); } });
  /** Righty or lefty: which side the joystick and the toss buttons are on, and which keys move and toss. */
  function setLayout(l) {
    layout = LAYOUTS[l] ? l : 'righty';
    document.body.classList.toggle('roof-lefty', layout === 'lefty');
    for (const b of document.querySelectorAll('#rLayout button')) b.setAttribute('aria-pressed', String(b.dataset.layout === layout));
    const L = LAYOUTS[layout];
    for (const b of tossEl.querySelectorAll('button')) b.querySelector('small').textContent = fine ? L.letters[Number(b.dataset.n) - 1] : '';
    $('rKeys').textContent = fine
      ? `Move: ${L.moveName}, one press, one step. Toss: ${L.letters.split('').join(' ')} (friends 1 to 5, left to right), or the number keys.`
      : `Joystick on the ${layout === 'lefty' ? 'left' : 'right'}, toss buttons on the ${layout === 'lefty' ? 'right' : 'left'}.`;
    if (run && layers) draw(); // the friends' tags show the new keys
  }
  $('rLayout').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-layout]'); if (!b) return;
    setLayout(b.dataset.layout);
    const p = progress(); p.rooftop = { ...(p.rooftop || {}), layout }; save();
  });
  function renderToss() {
    const n = run.phase === 'pre' ? (fine ? run.round.threats.length : 0) : run.sim.friends.length;
    for (const b of tossEl.querySelectorAll('button')) b.hidden = Number(b.dataset.n) > n;
  }

  // ------------------------------------------------------------ HUD
  let shown = {};
  function setText(id, v) { if (shown[id] !== v) { shown[id] = v; $(id).textContent = v; } }
  function hud() {
    setText('rScore', run.score.toLocaleString());
    setText('rMult', `×${run.multiplier.toFixed(2).replace(/\.?0+$/, '')}`);
    $('rMult').classList.toggle('hot', run.streak >= 2);
    setText('rLevel', `Level ${run.level}`);
    // the ghost: where his best run was at this point
    if (ghost && ghost.length > 1) {
      const sec = Math.min(ghost.length - 1, Math.floor(run.clock)), u = Math.min(1, run.clock - Math.floor(run.clock));
      const at = sec + 1 < ghost.length ? ghost[sec] + (ghost[sec + 1] - ghost[sec]) * u : ghost[ghost.length - 1];
      const diff = Math.round(run.score - at);
      setText('rGhost', diff >= 0 ? `+${diff.toLocaleString()} vs best` : `${diff.toLocaleString()} vs best`);
      $('rGhostWrap').classList.toggle('ahead', diff >= 0);
      $('rGhostBar').style.width = `${Math.min(100, (run.score / Math.max(1, ghost[ghost.length - 1])) * 100)}%`;
      $('rGhostWrap').hidden = false;
    } else $('rGhostWrap').hidden = true;
    // the hot clock while he holds it
    const s = run.sim, holding = run.phase === 'live' && s.holding;
    const left = Math.max(0, R.scoring.hot_clock - s.t);
    $('rClock').hidden = !holding || !started;
    if (holding) {
      $('rClockArc').style.strokeDashoffset = String(100 - (left / R.scoring.hot_clock) * 100);
      $('rClock').classList.toggle('late', left < 1);
      setText('rClockNum', left > 0 ? left.toFixed(1) : '!');
    }
    // score pops
    const pop = $('rPop');
    if (run.pop && run.clock - fx.popT < 0.9) { setText('rPop', `${run.pop.points >= 0 ? '+' : ''}${run.pop.points}  ${run.pop.label}`); pop.classList.toggle('neg', run.pop.points < 0); pop.style.opacity = String(1 - Math.max(0, run.clock - fx.popT - 0.5) / 0.4); pop.classList.add('on'); }
    else pop.classList.remove('on');
    const lv = $('rLevelUp');
    lv.classList.toggle('on', run.clock - fx.levelT < 1.2);
    if (run.clock - fx.levelT < 1.2) setText('rLevelUp', `LEVEL ${fx.level}`);
    const keys = tossKeys(s.friends), pre = run.phase === 'pre' && started;
    if (pre !== shown.pre) { shown.pre = pre; renderToss(); }
    for (const b of tossEl.querySelectorAll('button')) {
      b.classList.toggle('dim', !holding && !pre);
      const f = holding && s.friends.find((x) => x.id === keys.get(b.dataset.n));
      b.classList.toggle('lit', !!f && lanternOf(G, f, s.t, s).state === 'open');
      // before the snap the buttons pick the threat his wingman stays in on
      const t = pre && [...run.round.threats].sort((a, c) => a.x - c.x)[Number(b.dataset.n) - 1];
      b.classList.toggle('pick', !!t && run.rb === t.id);
    }
    // before the snap: the countdown and his wingman call; no count of drones or protectors (owner, 2026-11-03: he
    // reads the rush himself)
    $('rPre').hidden = !pre;
    if (pre) {
      setText('rPreCount', String(Math.max(1, Math.ceil(R.beats.countdown - (run.clock - preT)))));
      const t = run.round.threats.find((x) => x.id === run.rb);
      setText('rPreRb', t ? 'Your wingman stays in on that drone. Tap it again to send him out.' : fine ? 'Your wingman breaks out for a short catch. Press a back-row drone\'s number to keep him in on it.' : 'Your wingman breaks out for a short catch. Tap a back-row drone to keep him in on it.');
    }
    // no banner saying how many come (owner, 2026-11-03): he sees it. A dead play (nobody left to throw to) says so.
    const sinceDrop = run.clock - fx.dropT, inc = run.phase !== 'pre' && sinceDrop >= 0 && sinceDrop < 1.2;
    const dead = !inc && run.phase !== 'pre' && run.clock - fx.deadT >= 0 && run.clock - fx.deadT < 1.2;
    const sinceLate = run.clock - fx.lateT, lateHit = !inc && !dead && run.phase !== 'pre' && sinceLate >= 0 && sinceLate < 1;
    $('rWave').classList.toggle('on', dead || inc || lateHit);
    if (lateHit) { setText('rWaveName', 'LATE HIT'); setText('rWaveHint', 'the ball was already out: the run goes on'); }
    if (dead) { setText('rWaveName', 'NOBODY OPEN'); setText('rWaveHint', 'every lantern went out: toss sooner'); }
    if (inc) { setText('rWaveName', 'INCOMPLETE'); setText('rWaveHint', fx.dropWhy === 'feet' ? 'it sailed: set your feet before you throw' : fx.dropWhy === 'late' ? 'his window shut before it got there' : 'his lantern wasn\'t fully gold yet'); }
    // first runs: say what to do right now
    guideText(s, holding);
  }

  /** Prompts for his first runs: what to do right now. */
  function guideText(s, holding) {
    const el = $('rGuide');
    let text = '', kind = '';
    if (guided && started && run.phase === 'live') {
      const loose = live(s);
      const lit = holding && s.friends.find((f) => lanternOf(G, f, s.t, s).state === 'open');
      const closingOnly = holding && !lit && s.friends.some((f) => lanternOf(G, f, s.t, s).state === 'closing');
      const L = LAYOUTS[layout];
      if (loose.some((d) => d.edge)) { text = fine ? `EDGE COMING AROUND! STEP UP (${layout === 'lefty' ? 'W' : '↑'})` : 'EDGE COMING AROUND! FLICK UP'; kind = 'lock'; }
      else if (loose.some((d) => d.committed)) { text = fine ? `RED! OFF ITS LINE (${L.moveShort})` : 'RED! FLICK OFF ITS LINE'; kind = 'lock'; }
      else if (lit) { const n = friendNumber(s.friends, lit.id); text = `GOLD! TOSS TO ${n}${fine ? ` (${L.letters[n - 1]})` : ''}`; kind = 'gold'; }
      else if (closingOnly) { text = 'ORANGE IS CLOSING · TOO LATE FOR HIM'; kind = 'warn'; }
      else if (s.drones.some((d) => d.phase === 'held' && s.t >= d.freeT - R.protection.strain)) { text = 'A BEAM IS BREAKING · FEEL IT'; kind = 'warn'; }
      else if (holding) { text = 'EYES UP · GOLD IS OPEN, BLUE IS COVERED'; kind = 'warn'; }
    }
    if (shown.rGuide !== text) { shown.rGuide = text; el.textContent = text; el.className = 'rguide' + (text ? ' on ' + kind : ''); }
  }

  // ------------------------------------------------------------ the camera and drawing
  let cam = { x: 0, y: 0, z: 0, bob: 0, yaw: 0 };
  function project(x, y, z, clampNear = false) {
    // his head may be turned (yaw, + to the right) toward a drone near the edge of his view
    const ox = x - cam.x, oz = z - cam.z, c = Math.cos(cam.yaw), sn = Math.sin(cam.yaw);
    const rx = ox * c - oz * sn;
    let dz = ox * sn + oz * c;
    if (dz < 0.25) { if (!clampNear) return null; dz = 0.25; } // the roof under his feet: pinned to the near edge of the view
    const s = F / dz;
    return { x: W / 2 + rx * s, y: H * HORIZON - (y - cam.y) * s, s };
  }
  function camera() {
    const s = run.sim, eye = R.courier.eye;
    const speed = Math.hypot(s.vx, s.vz);
    cam.bob = run.phase === 'live' ? Math.sin(run.clock * 22) * 0.03 * Math.min(1, speed / 4) : 0;
    cam.x = s.x; cam.y = eye + cam.bob; cam.z = s.z;
    // his head turns a little toward a drone that can still get him when it nears the edge of his view
    let want = 0;
    if (run.phase === 'live') for (const d of live(s).filter((x) => !x.edge)) {
      const b = Math.atan2(d.x - s.x, Math.max(0.2, d.z - s.z)), edge = (36 * Math.PI) / 180;
      if (Math.abs(b) > edge && Math.abs(Math.abs(b) - edge) > Math.abs(want)) want = Math.sign(b) * Math.min((25 * Math.PI) / 180, Math.abs(b) - edge);
    }
    cam.yaw += (want - cam.yaw) * Math.min(1, frameDt * 8);
    if (run.phase === 'jump') {
      const u = Math.min(1, run.phaseT / R.beats.jump), D = -2 * R.roof.back + R.roof.gap, [sx, sz] = R.courier.start;
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      cam.x = s.x + (sx - s.x) * e; cam.z = s.z + (sz + D - s.z) * e;
      cam.y = eye + Math.sin(u * Math.PI) * 1.6 + Math.sin(u * Math.PI * 2) * 0.1;
    }
  }
  function streakGlow() { return Math.min(1, run.streak / 6); }

  function draw() {
    if (!run || !layers) return;
    camera();
    const t = run.clock;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    // a hit: a short shake (the package is gone, nothing left to read)
    const sk = t - fx.shakeT;
    if (sk >= 0 && sk < 0.35) { const a = 9 * (1 - sk / 0.35) ** 2; g.translate(a * Math.sin(t * 83), a * Math.cos(t * 71)); }
    const glow = streakGlow();
    const bx = -(layers.VW - W) / 2 - Math.tan(cam.yaw) * F;
    g.drawImage(layers.sky, bx, 0, layers.VW, H);
    // the city's windows, neon and horizon glow brighten as the streak builds
    g.globalAlpha = 0.35 + 0.65 * glow; g.drawImage(layers.litAll, bx, 0, layers.VW, H); g.globalAlpha = 1;
    const s = run.sim, fade = run.phase === 'jump' ? Math.max(0, 1 - run.phaseT / (R.beats.jump * 0.5)) : run.phase === 'live' && started ? Math.min(1, s.t / 0.4) : 1;
    // far to near: friends' buildings (with friends and watchers), the next roof once the round is done, his roof,
    // then the drones (always nearer than the buildings' fronts while they hunt him)
    for (const b of [...blds].sort((a, c) => c.f.z - a.f.z)) if (fade > 0) building(b, s, fade);
    const D = -2 * R.roof.back + R.roof.gap;
    if (run.phase !== 'live') roof(D);
    roof(0);
    // a locked-on inside drone's line on the roof (red), an edge's depth (a red band: get in front of it)
    if (run.phase === 'live') for (const d of live(s)) if (d.committed) floorMark(d, s);
    // his wingman breaking out (a friend on his own roof)
    const rbF = s.friends.find((f) => f.id === RB_ID);
    // far to near: the drones, his protectors with their beams, his wingman
    const items = s.drones.filter((d) => !d.gone).map((d) => ({ z: d.z, draw: () => drone(d, s) }));
    for (const p of s.round.protectors) items.push({ z: p.z, draw: () => protector(p, s) });
    if (!rbF || run.phase === 'pre') items.push({ z: s.round.rb.z, draw: () => protector(s.round.rb, s) });
    else items.push({ z: rbF.z, draw: () => rbRunner(rbF, s, fade) });
    beams(s);
    for (const it of items.sort((a, c) => c.z - a.z)) it.draw();
    pkg(s);
    rain(t);
    hands(s);
    edges(s, t);
    // a near miss: a white rush along the side it went by
    const nm = t - fx.nearT;
    if (nm >= 0 && nm < 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5 * (1 - nm / 0.3); const x = fx.nearSide >= 0 ? W * 0.75 : -W * 0.25; g.drawImage(layers.glow.white, x, H * 0.1, W * 0.5, H * 0.8); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    // a catch: a warm lift for a moment
    const ct = t - fx.catchT;
    if (ct >= 0 && ct < 0.4) { g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,190,120,${0.08 * (1 - ct / 0.4)})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
  }

  function quad(pts, fill) { g.fillStyle = fill; g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); g.closePath(); g.fill(); }
  /** His roof (dz = 0) or the next one (dz = D): tar tiles, puddles that catch the neon, a lit parapet. */
  function roof(oz) {
    const pc = (x, y, z) => project(x, y, z, true);
    const hw = R.roof.half_width, z0 = R.roof.back + oz, z1 = -R.roof.back + oz;
    const near = Math.max(z0, cam.z + 0.3); if (near >= z1) return;
    const a = pc(-hw, 0, near), b = pc(hw, 0, near), c = pc(hw, 0, z1), d = pc(-hw, 0, z1);
    if (!a || !c) return;
    // the wall below the front edge, into the dark
    const fl = pc(-hw, -12, z1), fr = pc(hw, -12, z1);
    if (fl && fr) { const gr = g.createLinearGradient(0, d.y, 0, fl.y); gr.addColorStop(0, '#1A1030'); gr.addColorStop(1, 'rgba(10,6,20,0)'); quad([d, c, fr, fl], gr); }
    quad([a, b, c, d], '#140E22');
    // tiles
    g.strokeStyle = 'rgba(160,120,255,0.13)'; g.lineWidth = 1; g.beginPath();
    for (let x = -hw + 1; x < hw; x += 1) { const p = pc(x, 0, near), q = pc(x, 0, z1); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); }
    for (let z = Math.ceil(near); z < z1; z += 1) { const p = pc(-hw, 0, z), q = pc(hw, 0, z); if (p && q) { g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); } }
    g.stroke();
    // puddles with the city in them
    g.globalCompositeOperation = 'lighter';
    for (const [px, pz, col] of [[-2.6, -1.6, layers.glow.pink], [2.2, 0.8, layers.glow.hunt], [-0.4, 2.1, layers.glow.pink]]) {
      const p = pc(px, 0, pz + oz); if (!p) continue;
      g.globalAlpha = 0.14 + 0.25 * streakGlow(); g.drawImage(col, p.x - p.s * 1.4, p.y - p.s * 0.25, p.s * 2.8, p.s * 0.5);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    // the parapet: a low wall with a neon strip on the front and the sides
    const h = 0.45, col = '#FF4FB8';
    const tl = pc(-hw, h, z1), tr = pc(hw, h, z1);
    if (tl && tr) { quad([d, c, tr, tl], '#22163A'); line(tl, tr, col, 2.5); }
    for (const sx of [-hw, hw]) {
      const p = pc(sx, h, near), q = pc(sx, h, z1), p0 = pc(sx, 0, near), q0 = pc(sx, 0, z1);
      if (p && q) { quad([p0, q0, q, p], '#1C1230'); line(p, q, col, 2); }
    }
  }
  function line(a, b, col, w) {
    g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = 0.95; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.globalAlpha = 0.25; g.lineWidth = w * 4; g.stroke(); g.globalAlpha = 1;
  }

  /** A friend's building, the friend on its edge with his lantern, and his watcher drone. */
  function building(b, s, fade) {
    const f = b.f, top = f.rise, z0 = f.z, z1 = f.z + b.deep, x0 = f.x - b.half, x1 = f.x + b.half;
    const A = project(x0, top, z0), B = project(x1, top, z0), Ab = project(x0, top - 40, z0);
    if (!A || !B) return;
    g.globalAlpha = fade;
    // sides (the one facing him), top, front with windows
    if (cam.x < x0) { const p = project(x0, top, z1), q = project(x0, top - 40, z1); if (p && q) quad([A, p, q, Ab], '#0B0716'); }
    if (cam.x > x1) { const Bb = project(x1, top - 40, z0), p = project(x1, top, z1), q = project(x1, top - 40, z1); if (p && q && Bb) quad([B, p, q, Bb], '#0B0716'); }
    if (cam.y > top) { const p = project(x1, top, z1), q = project(x0, top, z1); if (p && q) quad([A, B, p, q], '#1A1230'); }
    g.drawImage(b.tex, A.x, A.y, B.x - A.x, Math.min(H * 2, Ab.y - A.y));
    line(A, B, b.trim, 2);
    // the friend: a figure on the edge, lantern up
    // gold only when a throw now is caught; orange when it would arrive after his window shuts; blue when covered
    const lan = s.result ? { state: 'covered', closing: 0 } : lanternOf(G, f, s.t, s);
    const lit = lan.state === 'open', closing = lan.state === 'closing', covered = lan.state === 'covered';
    const feet = project(f.x, top, z0 + 0.5); if (!feet) { g.globalAlpha = 1; return; }
    const k = feet.s * 1.35, wave = lit ? Math.sin(run.clock * 9) * 0.12 : 0;
    const hx = feet.x + f.drift * -k * (lit ? 0.32 : 0.3), hy = feet.y - k * (lit ? 2.0 + wave : 1.05);
    const figure = (w, col) => {
      g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round';
      g.lineWidth = Math.max(2, k * 0.26) + w; g.beginPath(); g.moveTo(feet.x - k * 0.15, feet.y); g.lineTo(feet.x - k * 0.08, feet.y - k * 0.85); g.moveTo(feet.x + k * 0.15, feet.y); g.lineTo(feet.x + k * 0.08, feet.y - k * 0.85); g.stroke();
      g.lineWidth = Math.max(3, k * 0.44) + w; g.beginPath(); g.moveTo(feet.x, feet.y - k * 0.85); g.lineTo(feet.x, feet.y - k * 1.42); g.stroke();
      g.lineWidth = Math.max(2, k * 0.14) + w; g.beginPath(); g.moveTo(feet.x, feet.y - k * 1.36); g.lineTo(hx, hy); g.moveTo(feet.x, feet.y - k * 1.36); g.lineTo(feet.x - f.drift * -k * 0.22, feet.y - k * 0.9); g.stroke();
      g.beginPath(); g.arc(feet.x, feet.y - k * 1.64, Math.max(2, k * 0.17) + w / 2, 0, Math.PI * 2); g.fill();
    };
    // a rim of light, then the figure in his jacket
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = (lit ? 0.75 : 0.45) * fade;
    figure(Math.max(3, k * 0.12), lit ? GOLD : b.trim);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = fade;
    figure(0, '#0A0716');
    g.lineWidth = Math.max(1.5, k * 0.2); g.strokeStyle = b.trim; g.globalAlpha = 0.55 * fade; g.beginPath(); g.moveTo(feet.x, feet.y - k * 0.95); g.lineTo(feet.x, feet.y - k * 1.32); g.stroke(); g.globalAlpha = fade;
    g.globalCompositeOperation = 'lighter';
    if (lit) {
      const pulse = 1 + Math.sin(run.clock * 8) * 0.08, r = Math.max(26, k * 2.2) * pulse;
      g.globalAlpha = 0.9 * fade; g.drawImage(layers.glow.gold, hx - r, hy - r, r * 2, r * 2);
      g.globalAlpha = fade; g.fillStyle = GOLD_CORE; g.beginPath(); g.arc(hx, hy, Math.max(3, k * 0.13), 0, Math.PI * 2); g.fill();
    } else if (closing) {
      // flickering orange, and fading as it closes
      const r = Math.max(18, k * 1.5) * (0.8 + 0.2 * Math.sin(run.clock * 24));
      g.globalAlpha = (0.9 - 0.4 * lan.closing) * fade; g.drawImage(layers.glow.watch, hx - r, hy - r, r * 2, r * 2);
    } else { const r = Math.max(12, k * 0.9); g.globalAlpha = 0.85 * fade; g.drawImage(layers.glow.cover, hx - r, hy - r, r * 2, r * 2); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = fade;
    // his tag: his shape (and his key on a computer), gold when his lantern is lit
    const num = friendNumber(s.friends, f.id), label = (fine ? `${num} · ${LAYOUTS[layout].letters[num - 1]}` : String(num)) + (covered ? ' ✕' : closing ? ' !' : '');
    const ty = feet.y - k * 2.5 - 16;
    g.font = `800 ${Math.round(Math.max(13, Math.min(20, k * 0.5)))}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(label).width + 14;
    g.fillStyle = lit ? GOLD : closing ? CLOSING : COVER_TAG; roundRect(feet.x - tw / 2, ty - 11, tw, 22, 6); g.fill();
    g.strokeStyle = lit ? GOLD : closing ? CLOSING : COVER; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = lit || closing ? '#1A1206' : '#FFFFFF'; g.fillText(label, feet.x, ty + 1);
    // his watcher: tight on him, drifting off when the lantern lights, coming back as it closes
    const tight = R.friends.watcher.tight, sep = separation(G, f, s.t) * (1 - 0.7 * lan.closing) + tight * 0.7 * lan.closing;
    const w = project(f.x + f.drift * sep, top + 1.7 + Math.sin(run.clock * 3 + f.x) * 0.12, z0 + 0.2);
    if (w) mini(w, WATCH, 0.8);
    g.globalAlpha = 1;
  }
  function roundRect(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function mini(p, eye, size) {
    const k = p.s * size;
    g.fillStyle = '#0A0812'; g.beginPath(); g.ellipse(p.x, p.y, k * 0.35, k * 0.14, 0, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'lighter'; g.globalAlpha *= 0.9;
    g.drawImage(layers.glow.watch, p.x - k * 0.3, p.y - k * 0.3, k * 0.6, k * 0.6);
    g.globalCompositeOperation = 'source-over';
  }

  function floorMark(d, s) {
    const blink = 0.55 + 0.45 * Math.sin(run.clock * 18);
    g.save(); g.strokeStyle = LOCK; g.globalAlpha = 0.85 * blink;
    if (d.edge) {
      // the depth it is coming around to: a red band across the roof at his spot; in front of it he is safe
      const a = project(s.x - 1.6, 0.02, d.z0, true), b = project(s.x + 1.6, 0.02, d.z0, true);
      if (a && b) { g.lineWidth = 5; g.setLineDash([12, 8]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); }
    } else {
      // its straight line along the roof, from under it on past him
      g.lineWidth = 2.5; g.setLineDash([10, 8]); g.beginPath();
      let first = true;
      for (let k = 0; k <= 16; k++) {
        const p = project(d.x + d.dx * k * 0.6, 0.02, d.z + d.dz * k * 0.6);
        if (!p) { first = true; continue; }
        if (first) { g.moveTo(p.x, p.y); first = false; } else g.lineTo(p.x, p.y);
      }
      g.stroke(); g.setLineDash([]);
    }
    g.restore();
  }

  /** One of his protectors (his team, see-through): a low hovering shield unit, so the view stays clear. His wingman
   * looks exactly the same, with no label (owner, 2026-11-02); no rating shows: he learns who holds by feel. */
  function protector(p, s) {
    const at = s.protectorAt(p), c = project(at.x, 0.45, at.z); if (!c) return;
    const k = c.s;
    g.save();
    g.globalAlpha = 0.35; g.fillStyle = '#5B8DEF';
    g.beginPath(); g.ellipse(c.x, c.y, k * 0.32, k * 0.1, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.9; g.strokeStyle = '#9CC1FF'; g.lineWidth = Math.max(1.5, k * 0.025);
    g.beginPath(); g.ellipse(c.x, c.y, k * 0.32, k * 0.1, 0, 0, Math.PI * 2); g.stroke();
    // the emitter its beam comes from
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.8;
    g.drawImage(layers.glow.hunt, c.x - k * 0.12, c.y - k * 0.28, k * 0.24, k * 0.24);
    g.restore();
  }

  /** The beams: each protector's beam on the drone he holds, flickering red as it is about to break. */
  function beams(s) {
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const d of s.drones) {
      if (d.gone || !d.blocker || (d.phase !== 'engage' && d.phase !== 'held')) continue;
      const p = s.blockerAt(d.blocker), a = project(p.x, 0.6, p.z), b = project(d.x, d.h, d.z);
      if (!a || !b) continue;
      const breaking = d.phase === 'held' && s.t >= d.freeT - R.protection.strain;
      const flick = breaking ? (Math.sin(run.clock * 45) > 0 ? 1 : 0.25) : 0.75 + 0.25 * Math.sin(run.clock * 9 + d.x);
      g.strokeStyle = breaking ? LOCK : HUNT; g.globalAlpha = 0.25 * flick; g.lineWidth = 10; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      g.globalAlpha = 0.9 * flick; g.lineWidth = 2.5; g.stroke();
    }
    g.restore();
  }

  /** His wingman breaking out: a see-through teammate on his own roof with a lantern (a short throw). */
  function rbRunner(f, s, fade) {
    const u = Math.min(1, s.t / 1.2), rb = s.round.rb;
    const x = rb.x + (f.x - rb.x) * u, z = rb.z + (f.z - rb.z) * u;
    const feet = project(x, 0, z); if (!feet) return;
    const k = feet.s, lit = !s.result && lanternOf(G, f, s.t, s).state === 'open';
    g.save(); g.globalAlpha = 0.5 * fade; g.fillStyle = '#5B8DEF';
    g.beginPath(); g.ellipse(feet.x, feet.y - k * 0.7, k * 0.26, k * 0.55, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(feet.x, feet.y - k * 1.35, k * 0.18, 0, Math.PI * 2); g.fill();
    g.restore();
    const hx = feet.x, hy = feet.y - k * 1.8;
    if (lit) { g.globalCompositeOperation = 'lighter'; const r0 = Math.max(24, k * 1.4); g.drawImage(layers.glow.gold, hx - r0, hy - r0, r0 * 2, r0 * 2); g.globalCompositeOperation = 'source-over'; }
    const lan = s.result ? { state: 'covered' } : lanternOf(G, f, s.t, s), closing = lan.state === 'closing', covered = lan.state === 'covered';
    const num = friendNumber(s.friends, f.id), label = (fine ? `${num} · ${LAYOUTS[layout].letters[num - 1]}` : String(num)) + ' Wingman' + (covered ? ' ✕' : closing ? ' !' : '');
    g.font = `800 15px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(label).width + 14, ty = hy - 16;
    g.fillStyle = lit ? GOLD : closing ? CLOSING : covered ? COVER_TAG : 'rgba(10,8,24,0.8)'; roundRect(hx - tw / 2, ty - 11, tw, 22, 6); g.fill();
    g.strokeStyle = lit ? GOLD : closing ? CLOSING : covered ? COVER : 'rgba(156,193,255,0.6)'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = lit || closing ? '#1A1206' : '#FFFFFF'; g.fillText(label, hx, ty + 1);
  }

  /** A hunter drone: four rotors, a body, an eye that turns from cyan (hunting) to red (locked on), a light trail.
   * Before it launches it hovers where it will come from, blinking inside a shrinking ring, so he sees it coming. */
  function drone(d, s) {
    // before the snap a threat showing a tell creeps in, lower and closer
    const pre = run.phase === 'pre', rt = pre && d.threat ? s.round.threats.find((t) => t.id === d.id) : null;
    const creep = rt && rt.tell ? Math.min(1, (run.clock - preT) / 1.2) : 0;
    const shake = d.phase === 'held' ? Math.sin(run.clock * 31 + d.x * 7) * (s.t >= d.freeT - R.protection.strain ? 0.08 : 0.03) : 0;
    const y = d.h - creep * 0.35 + Math.sin(run.clock * 6 + d.x) * 0.05;
    const p = project(d.x + shake, y, d.z - creep * 1.2); if (!p) return;
    // trail
    let tr = trails.get(d); if (!tr) { tr = []; trails.set(d, tr); }
    tr.push([d.x, y, d.z]); if (tr.length > 14) tr.shift();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = d.committed ? LOCK : HUNT; g.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) { const a = project(...tr[i - 1]), b = project(...tr[i]); if (!a || !b || tr[i][2] - cam.z < 1.2) continue; g.globalAlpha = (i / tr.length) * 0.5; g.lineWidth = Math.min(10, Math.max(1, b.s * 0.12)); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    // drawn larger than life so it reads at a distance; a ring marks it until it passes
    const k = Math.min(p.s * 1.7, H * 1.2);
    const bw = k * 0.55, bh = k * 0.16;
    const ring = Math.min(120, Math.max(18, k * 0.75));
    if (pre && rt) {
      // a back-row drone: nothing marks it as a threat (owner, 2026-11-02: he reads the rows himself). On a computer it
      // carries a small key number (the key that keeps his wingman on it); the one his wingman is on gets a ring
      const n = [...s.round.threats].sort((a, b) => a.x - b.x).findIndex((t) => t.id === d.id) + 1;
      const picked = run.rb === d.id;
      if (picked) {
        g.strokeStyle = '#9CC1FF'; g.lineWidth = 4; g.globalAlpha = 0.9;
        g.beginPath(); g.arc(p.x, p.y, ring, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
      }
      if (picked || fine) {
        const label = picked ? (fine ? `Wingman · ${n}` : 'Wingman') : String(n);
        g.font = `800 ${picked ? 15 : 12}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const tw = g.measureText(label).width + 12, ty = p.y - ring - 12;
        g.globalAlpha = picked ? 1 : 0.7;
        g.fillStyle = picked ? '#9CC1FF' : 'rgba(10,8,24,0.75)'; roundRect(p.x - tw / 2, ty - 10, tw, 20, 6); g.fill();
        g.fillStyle = picked ? '#0A1430' : 'rgba(255,255,255,0.8)'; g.fillText(label, p.x, ty + 1); g.globalAlpha = 1;
      }
    } else if (d.phase === 'free' && !d.passed) {
      g.strokeStyle = d.committed ? LOCK : HUNT; g.lineWidth = d.committed ? 3.5 : 1.5; g.globalAlpha = d.committed ? 0.95 : 0.55;
      g.beginPath(); g.arc(p.x, p.y, ring, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
    }
    // rotors
    g.fillStyle = 'rgba(200,220,255,0.18)';
    for (const [rx, ry] of [[-0.55, -0.12], [0.55, -0.12], [-0.42, 0.06], [0.42, 0.06]]) { g.beginPath(); g.ellipse(p.x + rx * k, p.y + ry * k, k * 0.24, k * 0.05, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#1D1830'; g.lineWidth = Math.max(1, k * 0.04); g.beginPath(); g.moveTo(p.x - k * 0.55, p.y - k * 0.12); g.lineTo(p.x + k * 0.55, p.y - k * 0.12); g.stroke();
    // body
    g.fillStyle = '#0E0B18'; g.beginPath(); g.ellipse(p.x, p.y, bw / 2, bh, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2A2440'; g.beginPath(); g.ellipse(p.x, p.y - bh * 0.35, bw * 0.35, bh * 0.45, 0, 0, Math.PI * 2); g.fill();
    // the eye
    const eye = d.committed ? layers.glow.lock : layers.glow.hunt, er = k * (d.committed ? 0.5 : 0.36);
    g.globalCompositeOperation = 'lighter'; g.drawImage(eye, p.x - er, p.y - er * 0.7, er * 2, er * 2); g.globalCompositeOperation = 'source-over';
    g.fillStyle = d.committed ? '#FFD1DC' : '#D8FBFF'; g.beginPath(); g.arc(p.x, p.y + bh * 0.2, Math.max(1.5, k * 0.06), 0, Math.PI * 2); g.fill();
  }

  /** The package: in his hand while he holds it; flying to the friend after the toss, with his trail colour. */
  function pkg(s) {
    const T = s.toss; if (!T || s.t < T.release) return;
    const f = s.friends.find((x) => x.id === T.target); if (!f) return;
    const u = Math.min(1, (s.t - T.release) / (T.arrive - T.release));
    const hand = handAt(s);
    const x = hand.x + (f.x - hand.x) * u, z = hand.z + (f.z + 0.5 - hand.z) * u, y = hand.y + (f.rise + 1.9 - hand.y) * u + Math.sin(u * Math.PI) * 2.2;
    let tr = trails.get(T); if (!tr) { tr = []; trails.set(T, tr); }
    tr.push([x, y, z]); if (tr.length > 20) tr.shift();
    g.globalCompositeOperation = 'lighter'; g.strokeStyle = look.trail; g.lineCap = 'round';
    for (let i = 1; i < tr.length; i++) { const a = project(...tr[i - 1]), b = project(...tr[i]); if (!a || !b) continue; g.globalAlpha = (i / tr.length) * 0.8; g.lineWidth = Math.max(2, b.s * 0.16); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const p = project(x, y, z); if (!p) return;
    const k = Math.max(5, p.s * 0.3);
    g.fillStyle = '#E8B04A'; g.fillRect(p.x - k / 2, p.y - k / 2, k, k); g.fillStyle = '#7A4E12'; g.fillRect(p.x - k / 2, p.y - k * 0.08, k, k * 0.16);
    // the snatch: a watcher's drone takes it near the end
    if (T.kind === 'snatch' && u > 0.7) { const w = project(x, y + 0.3, z); if (w) mini(w, WATCH, 1.4); }
  }
  function handAt(s) { const side = G.hand === 'left' ? -1 : 1; return { x: s.x + side * 0.3, y: R.courier.eye - 0.5, z: s.z + 0.6 }; }

  function rain(t) {
    g.strokeStyle = 'rgba(190,200,255,0.22)'; g.lineWidth = 1; g.beginPath();
    for (const [rx, ry, sp] of layers.rain) {
      const x = ((rx * W * 1.2 - cam.x * 18 * sp) % (W * 1.2) + W * 1.2) % (W * 1.2) - W * 0.1;
      const y = ((ry + t * sp * 1.3) % 1) * H;
      g.moveTo(x, y); g.lineTo(x - 3 * sp, y + 16 * sp);
    }
    g.stroke();
  }

  /** His hands at the bottom of the view: gloves, jacket sleeves with a stripe in his trail colour, the package in his throwing hand. */
  function hands(s) {
    const bob = cam.bob * 400, throwing = G.hand === 'left' ? -1 : 1, u = Math.min(W, H);
    const toss = s.toss && s.t >= s.toss.press ? Math.min(1, (s.t - s.toss.press) / 0.25) : 0;
    for (const side of [-1, 1]) {
      const own = side === throwing;
      const lift = own ? -toss * u * 0.1 : 0;
      const gx = W / 2 + side * W * 0.17, gy = H - u * 0.1 + bob * (own ? 1 : -1) + lift;
      // the sleeve: from the bottom corner up to the glove
      const sx = W / 2 + side * W * 0.3, sy = H + u * 0.06;
      g.strokeStyle = look.jacket; g.lineCap = 'round'; g.lineWidth = u * 0.13;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(gx + side * u * 0.02, gy + u * 0.05); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = u * 0.05; g.beginPath(); g.moveTo(sx - side * u * 0.02, sy - u * 0.02); g.lineTo(gx + side * u * 0.01, gy + u * 0.035); g.stroke();
      g.strokeStyle = look.trail; g.globalAlpha = 0.85; g.lineWidth = u * 0.012;
      g.beginPath(); g.moveTo(sx + side * u * 0.035, sy - u * 0.035); g.lineTo(gx + side * u * 0.045, gy + u * 0.03); g.stroke(); g.globalAlpha = 1;
      // the glove
      g.fillStyle = '#16121F'; g.beginPath(); g.ellipse(gx, gy, u * 0.055, u * 0.048, side * 0.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.beginPath(); g.ellipse(gx - side * u * 0.012, gy - u * 0.02, u * 0.03, u * 0.014, side * 0.4, 0, Math.PI * 2); g.fill();
      if (own && (s.holding || (s.toss && s.t < s.toss.release)) && run.phase === 'live') {
        const k = u * 0.085, px = gx - side * u * 0.01, py = gy - u * 0.06;
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3; g.drawImage(layers.glow.gold, px - k * 1.1, py - k * 1.1, k * 2.2, k * 2.2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        g.fillStyle = '#E8B04A'; g.fillRect(px - k / 2, py - k / 2, k, k);
        g.fillStyle = '#C48A2C'; g.fillRect(px - k / 2, py - k / 2, k, k * 0.22);
        g.fillStyle = '#7A4E12'; g.fillRect(px - k * 0.07, py - k / 2, k * 0.14, k);
      }
    }
  }

  /** Drones he can't see (behind him or past the edge of the view): chevrons at that screen edge, flickering once one locks on. */
  function edges(s, t) {
    for (const d of live(s)) {
      const p = project(d.x, d.h, d.z);
      if (p && p.x > 0 && p.x < W) continue;
      const side = Math.sign(d.x - s.x) || offSign(G), dist = Math.hypot(d.x - s.x, d.z - s.z);
      // he feels it: a glow building on that edge, and its buzz in that ear
      const near = Math.max(0, 1 - dist / 6), flick = d.committed ? (Math.sin(t * 40) > 0 ? 1 : 0.35) : 0.55;
      const gl = g.createLinearGradient(side > 0 ? W : 0, 0, side > 0 ? W - W * 0.18 : W * 0.18, 0);
      gl.addColorStop(0, `rgba(255,59,107,${0.55 * near})`); gl.addColorStop(1, 'rgba(255,59,107,0)');
      g.fillStyle = gl; g.fillRect(side > 0 ? W - W * 0.18 : 0, 0, W * 0.18, H);
      audio.buzz(side, near);
      const a = (0.25 + 0.75 * near) * flick;
      const x = side > 0 ? W - 8 : 8, y = H * 0.48;
      g.globalAlpha = a; g.fillStyle = d.committed ? LOCK : HUNT;
      for (let i = 0; i < 3; i++) {
        const o = i * 22, h2 = 26;
        g.beginPath(); g.moveTo(x - side * o, y - h2); g.lineTo(x - side * (o + 16), y); g.lineTo(x - side * o, y + h2); g.lineTo(x - side * (o + 7), y); g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  return { start, end, isOn: () => on };
}

/** Sound: the music (src/game/music.js, it builds with the streak) and the game's sound effects. Made in code, no
 * files. Shared with the Quest page (src/quest). */
export function sound() {
  let ac = null, master = null, music = null, muted = false;
  try { muted = localStorage.getItem('roof-muted') === '1'; } catch { /* storage blocked */ }
  const btn = document.getElementById('rMute');
  const paint = () => { if (btn) { btn.textContent = muted ? '♪̸' : '♪'; btn.setAttribute('aria-pressed', String(!muted)); } };
  paint();
  if (btn) btn.addEventListener('click', () => { muted = !muted; try { localStorage.setItem('roof-muted', muted ? '1' : '0'); } catch { /* */ } if (master) master.gain.value = muted ? 0 : 0.5; paint(); });
  function ensure() {
    if (ac) return true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ac.destination);
    // under the cues: 0.22 overall (0.5 x 0.44), so the buzz of a drone he can't see stays clear
    music = createMusic(ac, master, 0.44);
    return true;
  }
  function tone(freq, t, dur, type = 'sine', vol = 0.2, slide = 0) {
    const o = ac.createOscillator(), v = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(v); v.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  let noiseBuf = null;
  function noise(t, dur, vol, hp = 3000) {
    if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate); const d = noiseBuf.getChannelData(0); let s = 12345; for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1; } }
    const n = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
    n.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp; v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(v); v.connect(master); n.start(t); n.stop(t + dur);
  }
  const at = () => ac.currentTime + 0.01;
  let lastBuzz = 0;
  /** A sound in his left or right ear (side -1 or +1). */
  function panned(side, make) {
    const out = make();
    if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = side * 0.9; out.connect(p); p.connect(master); } else out.connect(master);
  }
  return {
    /** Inside a tap, click or trigger pull: browsers keep audio muted until the person does something. */
    unlock() { if (ensure() && ac.state === 'suspended') ac.resume(); },
    /** Into the game: the music fades in and plays until stop(). */
    start() { if (!ensure()) return; if (ac.state === 'suspended') ac.resume(); music.start(); },
    /** Out of the game. */
    stop() { if (music) music.stop(); },
    /** The game is hidden (the app in the background, the Quest's menu open) or back. */
    pause(hidden) { if (music) music.setPaused(hidden); },
    /** His streak: the music adds layers as it grows. */
    streak(n) { if (music) music.setEnergy(n); },
    get music() { return music; },
    toss() { if (ac) noise(at(), 0.18, 0.2, 2500); },
    catch(n) { if (!ac) return; const b = 660 * Math.pow(2, Math.min(n, 8) / 12); tone(b, at(), 0.25, 'triangle', 0.18); tone(b * 1.5, at() + 0.08, 0.3, 'triangle', 0.15); },
    drop() { if (ac) tone(220, at(), 0.3, 'triangle', 0.12, 0.6); },
    near() { if (ac) { noise(at(), 0.25, 0.25, 1200); tone(900, at(), 0.2, 'sine', 0.08, 2); } },
    clutch() { if (ac) { noise(at(), 0.3, 0.3, 900); [880, 1320, 1760].forEach((f, i) => tone(f, at() + i * 0.05, 0.18, 'square', 0.05)); } },
    lock() { if (ac) tone(1760, at(), 0.06, 'square', 0.04); },
    hit() { if (!ac) return; tone(120, at(), 0.5, 'sawtooth', 0.3, 0.3); noise(at(), 0.4, 0.3, 300); music.hit(); },
    level() { if (!ac) return; [523, 659, 784].forEach((f, i) => tone(f, at() + i * 0.07, 0.2, 'triangle', 0.12)); },
    snap() { if (ac) { tone(180, at(), 0.12, 'square', 0.12, 0.5); noise(at(), 0.08, 0.15, 2000); } },
    strain() { if (ac) tone(300, at(), 0.25, 'sawtooth', 0.05, 1.6); },
    pickup() { if (ac) { tone(140, at(), 0.2, 'square', 0.15, 0.6); noise(at(), 0.1, 0.2, 600); } },
    missed() { if (ac) tone(330, at(), 0.25, 'triangle', 0.08, 0.7); },
    /** A late hit (the ball was already out): a thud, nothing like the end of a run. */
    late() { if (ac) { tone(110, at(), 0.22, 'sawtooth', 0.14, 0.5); noise(at(), 0.18, 0.18, 500); } },
    edge(side) { if (ac) panned(side, () => { const o = ac.createOscillator(), v = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(220, at()); o.frequency.exponentialRampToValueAtTime(520, at() + 0.35); v.gain.setValueAtTime(0.12, at()); v.gain.exponentialRampToValueAtTime(0.0001, at() + 0.4); o.connect(v); o.start(at()); o.stop(at() + 0.42); return v; }); },
    buzz(side, near) {
      // an edge he can't see: a buzz in that ear, louder as it closes (a few times a second)
      if (!ac || near <= 0.05 || ac.currentTime - lastBuzz < 0.12) return;
      lastBuzz = ac.currentTime;
      panned(side, () => { const o = ac.createOscillator(), v = ac.createGain(); o.type = 'square'; o.frequency.value = 160 + 120 * near; v.gain.setValueAtTime(0.03 + 0.09 * near, at()); v.gain.exponentialRampToValueAtTime(0.0001, at() + 0.1); o.connect(v); o.start(at()); o.stop(at() + 0.11); return v; });
    },
  };
}

