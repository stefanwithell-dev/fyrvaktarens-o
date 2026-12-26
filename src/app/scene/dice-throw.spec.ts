import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { dieTurnedTo, FACES, FACE_WINS, throwDie } from './dice-throw';

/** A repeatable random generator. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

describe('the six-sided die', () => {
  it('has three crowns and three crosses', () => {
    expect(FACE_WINS).toHaveLength(6);
    expect(FACE_WINS.filter(Boolean)).toHaveLength(3);
  });

  it('always ends flat in the middle, with the result on top', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const random = seeded(seed * 7919);
      const { poses, bounces, length } = throwDie(random);
      const { place, turn } = poses[poses.length - 1];
      expect([place.x, place.y, place.z]).toEqual([0, 0.5, 0]);
      expect(length).toBeGreaterThan(0.5);
      expect(length).toBeLessThanOrEqual(3.1);
      expect(bounces.length).toBeGreaterThan(0);
      const won = seed % 2 === 0;
      const whole = turn.clone().multiply(dieTurnedTo(won, turn, random));
      const heights = FACES.map(({ out }) => out.clone().applyQuaternion(whole).y);
      expect(Math.max(...heights)).toBeCloseTo(1, 5);
      const top = heights.indexOf(Math.max(...heights));
      expect(FACE_WINS[top]).toBe(won);
      // The symbol is never more than an eighth of a turn from upright.
      expect(FACES[top].up.clone().applyQuaternion(whole).z).toBeLessThan(-0.7);
    }
  });

  it('never sinks into the board', () => {
    const { poses } = throwDie(seeded(42));
    for (const { place, turn } of poses) for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
      expect(new THREE.Vector3(x, y, z).applyQuaternion(turn).add(place).y).toBeGreaterThan(-0.001);
    }
  });
});
