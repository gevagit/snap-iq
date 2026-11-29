/**
 * Quest controls for Rooftop Run (docs/plans/rooftop-vr.md), kept free of WebXR and three.js so they are unit tested.
 * Same feel as the iPad: one flick, one step; toss to the friend he points at.
 */

export interface Step { x: number; z: number }

/**
 * A thumbstick that steps like the game controller on the iPad: a flick past `fire` on one axis is one step that way
 * (the stronger axis wins), and the stick has to come back inside `rest` before the next step. Holding does nothing
 * more, so he flicks again to go further (owner, 2026-10-31: every tap is one step).
 * `x` and `y` are the raw gamepad axes (y is negative when pushed up, which is a step ahead).
 */
export function createFlick({ rest = 0.3, fire = 0.6 } = {}) {
  let armed = true;
  return (x: number, y: number): Step | null => {
    const m = Math.max(Math.abs(x), Math.abs(y));
    if (m < rest) { armed = true; return null; }
    if (!armed || m < fire) return null;
    armed = false;
    return Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x), z: 0 } : { x: 0, z: -Math.sign(y) };
  };
}

export interface V3 { x: number; y: number; z: number }
export interface Target extends V3 { id: string }

/**
 * The target nearest to where a controller points: the smallest angle between its ray and the direction to the
 * target, if within `maxDeg`. Generous on purpose: a quick point at a gold lantern while dodging still counts.
 */
export function aimPick(origin: V3, dir: V3, targets: readonly Target[], maxDeg = 12): string | null {
  const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
  let best: string | null = null, bestCos = Math.cos((maxDeg * Math.PI) / 180);
  for (const t of targets) {
    const vx = t.x - origin.x, vy = t.y - origin.y, vz = t.z - origin.z, vl = Math.hypot(vx, vy, vz);
    if (vl < 1e-6) continue;
    const c = (vx * dir.x + vy * dir.y + vz * dir.z) / (vl * dl);
    if (c > bestCos) { bestCos = c; best = t.id; }
  }
  return best;
}

/**
 * Which ear a point is in, from where his head is and which way it faces (game coordinates: x across, z ahead;
 * yaw in radians, + turned to the right): +1 right, -1 left, and how far off his gaze it is (radians, 0 to pi).
 */
export function earOf(head: { x: number; z: number; yaw: number }, p: { x: number; z: number }): { side: -1 | 1; off: number } {
  const bearing = Math.atan2(p.x - head.x, p.z - head.z);
  let d = bearing - head.yaw;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { side: d >= 0 ? 1 : -1, off: Math.abs(d) };
}
