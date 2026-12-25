import { describe, expect, it } from 'vitest';
import { aimPick, earOf } from '../src/quest/controls';

describe('Quest controls (Rooftop Run in VR)', () => {
  it('picks the friend he points at, generously, and nobody when he points away', () => {
    const friends = [
      { id: 'A', x: -8, y: 1, z: -15 },
      { id: 'B', x: 0, y: 2, z: -20 },
      { id: 'C', x: 9, y: 0, z: -14 },
    ];
    const at = (t: { x: number; y: number; z: number }) => ({ x: t.x, y: t.y - 1.4, z: t.z });
    for (const f of friends) expect(aimPick({ x: 0, y: 1.4, z: 0 }, at(f), friends)).toBe(f.id);
    // a little off (about 8 degrees) still counts
    expect(aimPick({ x: 0, y: 1.4, z: 0 }, { x: Math.tan((8 * Math.PI) / 180), y: 0.03, z: -1 }, friends)).toBe('B');
    // pointing at the roof or behind him: nobody
    expect(aimPick({ x: 0, y: 1.4, z: 0 }, { x: 0, y: -1, z: -0.2 }, friends)).toBeNull();
    expect(aimPick({ x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: 1 }, friends)).toBeNull();
  });

  it('puts a drone in the right ear for where his head faces', () => {
    const ahead = { x: 0, z: 0, yaw: 0 };
    expect(earOf(ahead, { x: 3, z: 1 })).toMatchObject({ side: 1 });
    expect(earOf(ahead, { x: -3, z: 1 })).toMatchObject({ side: -1 });
    // head turned hard right: a drone straight ahead is now off his left side
    const right = earOf({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: 0, z: 5 });
    expect(right.side).toBe(-1);
    expect(right.off).toBeCloseTo(Math.PI / 2);
    // behind him is fully off his gaze
    expect(earOf(ahead, { x: 0.01, z: -5 }).off).toBeGreaterThan(3);
  });
});
