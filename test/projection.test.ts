import { describe, expect, it } from 'vitest';
import { lane, project, ROCKS_Y, START_Y } from '../src/game/projection';

describe('harbour projection', () => {
  it('enters from the side matching the lane', () => {
    expect(lane(-0.4).startX).toBe(0.12);
    expect(lane(0.4).startX).toBe(0.88);
    expect(project({ z: 0, laneX: -0.4 }, 1000, 500).x).toBeCloseTo(120);
    expect(project({ z: 0, laneX: 0.4 }, 1000, 500).x).toBeCloseTo(880);
  });

  it('settles on its target course and drifts down to the rocks', () => {
    const p = project({ z: 1, laneX: 0.5 }, 1000, 500);
    expect(p.x).toBeCloseTo((0.5 + 0.5 * 0.3) * 1000);
    expect(p.y).toBeCloseTo(ROCKS_Y * 500);
    expect(project({ z: 0, laneX: 0 }, 1000, 500).y).toBeCloseTo(START_Y * 500);
  });

  it('grows as it approaches and clamps z', () => {
    const near = project({ z: 0.9, laneX: 0 }, 1000, 500);
    const far = project({ z: 0.1, laneX: 0 }, 1000, 500);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(project({ z: 2, laneX: 0 }, 1000, 500)).toEqual(project({ z: 1, laneX: 0 }, 1000, 500));
  });
});
