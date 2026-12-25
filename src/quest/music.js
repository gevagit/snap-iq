// Rooftop Run's music on the Quest (owner, 2026-12-25: upbeat music the whole time he is in the game). An upbeat synth
// track made in code (no files), from the moment he steps into VR until he leaves it: start card, countdowns, plays,
// run reports. It builds with his streak, like the iPad's beat (docs/plans/rooftop.md: each catch in a row adds a layer),
// muffles for a moment on a hit instead of stopping, and goes quiet while the Quest's own menu is open.
// The game's cues (lock-on blip, the buzz of a drone he can't see) come from the shared sound() and sit on top of it.

const BPM = 124;
export const SIXTEENTH = 60 / BPM / 4;
// four bars, the neon-night progression: A minor, F, C, G (chord root and three chord tones, Hz)
const CHORDS = [
  { root: 110.0, tones: [220.0, 261.63, 329.63] },
  { root: 87.31, tones: [174.61, 220.0, 261.63] },
  { root: 130.81, tones: [261.63, 329.63, 392.0] },
  { root: 98.0, tones: [196.0, 246.94, 293.66] },
];
// the hook (A minor pentatonic), two bars of sixteenths; 0 is a rest
const E5 = 659.25, D5 = 587.33, C5 = 523.25, A4 = 440, G5 = 783.99;
const HOOK = [E5, 0, 0, D5, 0, 0, C5, 0, D5, 0, 0, 0, A4, 0, 0, 0, C5, 0, 0, D5, 0, 0, E5, 0, G5, 0, 0, 0, E5, 0, D5, 0];
const VOLUME = 0.22; // under the game's cues: the buzz of a drone he can't see must stay clear

/** Half a second of white noise from a fixed seed (no Math.random anywhere in the game). */
export function makeNoise(ac) {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate), d = buf.getChannelData(0);
  let s = 24601;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1; }
  return buf;
}

/**
 * Schedule one sixteenth of the track at `time` into `out`. `step` counts sixteenths from the start; `energy` is his
 * streak (0: the groove; 1+: arpeggio; 3+: the hook; 5+: sixteenth hats).
 */
export function playStep(ac, out, noise, time, step, energy) {
  const s16 = step % 16, chord = CHORDS[Math.floor(step / 16) % CHORDS.length];
  const env = (node, t, vol, dur, attack = 0.004) => {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(out);
    return g;
  };
  const osc = (type, freq, t, dur, vol, { attack, cutoff, slideTo } = {}) => {
    const o = ac.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur * 0.6);
    let node = o;
    if (cutoff) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
    env(node, t, vol, dur, attack);
    o.start(t); o.stop(t + dur + 0.05);
  };
  const hiss = (t, dur, vol, type, freq) => {
    const n = ac.createBufferSource(), f = ac.createBiquadFilter();
    n.buffer = noise; f.type = type; f.frequency.value = freq;
    n.connect(f); env(f, t, vol, dur, 0.002);
    n.start(t, (step * 0.037) % 0.3); n.stop(t + dur + 0.02);
  };

  // kick: four on the floor
  if (s16 % 4 === 0) osc('sine', 150, time, 0.24, 0.85, { slideTo: 45 });
  // clap: on 2 and 4 (two quick bursts)
  if (s16 === 4 || s16 === 12) { hiss(time, 0.05, 0.28, 'bandpass', 1500); hiss(time + 0.012, 0.14, 0.3, 'bandpass', 1200); }
  // hats: the offbeat; sixteenths once the streak is hot
  if (s16 % 4 === 2) hiss(time, 0.07, 0.12, 'highpass', 8000);
  else if (energy >= 5 && s16 % 2 === 1) hiss(time, 0.04, 0.05, 'highpass', 9000);
  // bass: pumping on the offbeats, the root an octave up to push into the next bar
  if (s16 % 4 === 2) osc('sawtooth', chord.root, time, SIXTEENTH * 1.8, 0.16, { cutoff: 900 });
  if (s16 === 15) osc('sawtooth', chord.root * 2, time, SIXTEENTH * 0.9, 0.1, { cutoff: 1200 });
  // pad: the chord, held for the bar
  if (s16 === 0) for (const f of chord.tones) osc('triangle', f, time, SIXTEENTH * 16, 0.035, { attack: 0.25 });
  // arpeggio: from his first catch
  if (energy >= 1) {
    const k = s16 % 6, f = chord.tones[k % 3] * (k >= 3 ? 2 : 1);
    osc('square', f, time, SIXTEENTH * 0.9, 0.035, { cutoff: 2600 });
  }
  // the hook: from three catches in a row
  if (energy >= 3) { const f = HOOK[step % HOOK.length]; if (f) osc('triangle', f, time, SIXTEENTH * 2.4, 0.08, { attack: 0.01 }); }
}

export function createMusic() {
  let ac = null, out = null, filter = null, noise = null, timer = 0, next = 0, step = 0, energy = 0, playing = false, paused = false;
  let muted = false;
  try { muted = localStorage.getItem('roof-muted') === '1'; } catch { /* storage blocked */ }
  const level = () => (muted ? 0 : VOLUME);
  function ensure() {
    if (ac) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 18000;
    out = ac.createGain(); out.gain.value = 0;
    filter.connect(out); out.connect(ac.destination);
    noise = makeNoise(ac);
    return true;
  }
  function fadeTo(v, seconds) {
    const t = ac.currentTime;
    out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(v, t + seconds);
  }
  function schedule() {
    if (!playing || paused) return;
    // never schedule a backlog (after the tab was throttled): skip ahead to now
    if (next < ac.currentTime) next = ac.currentTime + 0.02;
    while (next < ac.currentTime + 0.15) { playStep(ac, filter, noise, next, step, energy); next += SIXTEENTH; step++; }
  }
  return {
    /** Inside a click or trigger pull: browsers start audio muted until the person does something. */
    unlock() { if (ensure() && ac.state === 'suspended') ac.resume().catch(() => {}); },
    /** Stepping into VR: the music starts and plays until stop(). */
    start() {
      if (!ensure()) return;
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      if (playing) return;
      playing = true; paused = false; step = 0; next = ac.currentTime + 0.1;
      fadeTo(level(), 1.2);
      clearInterval(timer); timer = setInterval(schedule, 25); schedule();
    },
    /** Leaving VR. */
    stop() {
      if (!ac || !playing) return;
      playing = false; clearInterval(timer); timer = 0;
      fadeTo(0, 0.4);
    },
    /** The Quest's menu is open (true) or closed again (false). */
    setPaused(p) {
      if (!ac || !playing || p === paused) return;
      paused = p;
      fadeTo(p ? 0 : level(), p ? 0.25 : 0.6);
      if (!p) next = ac.currentTime + 0.05;
    },
    /** His streak: more layers as it grows, back to the groove when it resets. */
    setEnergy(n) { energy = n; },
    /** A hit: the music muffles for a moment, then comes back. */
    hit() {
      if (!ac) return;
      const t = ac.currentTime;
      filter.frequency.cancelScheduledValues(t); filter.frequency.setValueAtTime(280, t); filter.frequency.exponentialRampToValueAtTime(18000, t + 1.8);
    },
    get playing() { return playing && !paused; },
    get step() { return step; },
  };
}
