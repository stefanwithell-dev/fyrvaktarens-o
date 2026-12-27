import * as THREE from 'three';

/** The six faces, in the order BoxGeometry numbers them, each with the direction its symbol points. */
export const FACES = [
  { out: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
  { out: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
  { out: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, -1) },
  { out: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, 1) },
  { out: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) },
  { out: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) },
];
/** What each face shows. Three win, three lose, and a crown is always opposite a cross. */
export const FACE_WINS = [true, false, true, false, true, false];

export interface DicePose { place: THREE.Vector3; turn: THREE.Quaternion }
export interface DiceThrow {
  /** Where the die is, POSES_PER_SECOND times a second. It ends flat on the floor, centred over the origin. */
  poses: DicePose[];
  bounces: { at: number; strength: number }[];
  /** Seconds until it lies still. */
  length: number;
}

export const POSES_PER_SECOND = 60;
const STEPS_PER_POSE = 6;
const LONGEST_THROW = 3;
const GRAVITY = 34;
const FRICTION = 0.4;
const BOUNCE = 0.42;
/** One over the moment of inertia of a cube with edge 1 and mass 1. It is the same around every axis. */
const TURN_EASE = 6;
const CORNERS = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new THREE.Vector3(x, y, z))));

/**
 * Throws a cube with edge 1 across a floor at height 0, by real rules of motion: it falls,
 * bounces on its corners and rolls until it lies flat. It comes from the side nearest the viewer (+z).
 */
export function throwDie(random: () => number = Math.random): DiceThrow {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const thrown = tryThrow(random);
    if (thrown) return thrown;
  }
  // Never seen, but a throw must always end: the die simply lies there.
  return { poses: [{ place: new THREE.Vector3(0, 0.5, 0), turn: new THREE.Quaternion() }], bounces: [], length: 0 };
}

function tryThrow(random: () => number): DiceThrow | null {
  const side = random() < 0.5 ? -1 : 1;
  const place = new THREE.Vector3(side * 5, 3.4, 3);
  const speed = new THREE.Vector3(-side * (2.5 + random() * 2), -3, -4.5 - random() * 2);
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6.28, random() * 6.28, random() * 6.28));
  // Tumbling forwards, the way it travels, with some wobble.
  const spin = new THREE.Vector3(speed.z, 0, -speed.x).multiplyScalar(1.5)
    .add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(8));

  const dt = 1 / (POSES_PER_SECOND * STEPS_PER_POSE);
  const poses: DicePose[] = [];
  const bounces: DiceThrow['bounces'] = [];
  const arm = new THREE.Vector3();
  const drift = new THREE.Vector3();
  const push = new THREE.Vector3();
  const twist = new THREE.Quaternion();
  let still = 0;
  for (let step = 0; step < LONGEST_THROW * POSES_PER_SECOND * STEPS_PER_POSE; step += 1) {
    if (step % STEPS_PER_POSE === 0) poses.push({ place: place.clone(), turn: turn.clone() });
    speed.y -= GRAVITY * dt;
    let hit = 0;
    for (let pass = 0; pass < 4; pass += 1) {
      for (const corner of CORNERS) {
        arm.copy(corner).applyQuaternion(turn);
        if (place.y + arm.y > 0) continue;
        drift.crossVectors(spin, arm).add(speed);
        if (drift.y >= 0) continue;
        if (pass === 0) hit = Math.max(hit, -drift.y);
        const normal = -(1 + (drift.y < -1.5 ? BOUNCE : 0)) * drift.y / (1 + TURN_EASE * (arm.x ** 2 + arm.z ** 2));
        push.set(-drift.x, 0, -drift.z);
        const slide = push.length();
        if (slide > 1e-6) {
          push.divideScalar(slide);
          const reach = arm.lengthSq() - arm.dot(push) ** 2;
          push.multiplyScalar(Math.min(FRICTION * normal, slide / (1 + TURN_EASE * reach)));
        }
        push.y = normal;
        speed.add(push);
        spin.addScaledVector(arm.cross(push), TURN_EASE);
      }
    }
    const last = bounces[bounces.length - 1];
    if (hit > 2 && (!last || step * dt - last.at > 0.07)) bounces.push({ at: step * dt, strength: Math.min(1, hit / 14) });

    place.addScaledVector(speed, dt);
    const angle = spin.length() * dt;
    if (angle > 1e-9) turn.premultiply(twist.setFromAxisAngle(drift.copy(spin).normalize(), angle)).normalize();
    const sunk = Math.min(...CORNERS.map((corner) => arm.copy(corner).applyQuaternion(turn).y + place.y));
    if (sunk < 0) place.y -= sunk;
    still = speed.length() < 0.5 && spin.length() < 0.8 ? still + dt : 0;
    if (still > 0.08) break;
  }
  const flat = flatTurn(turn);
  // Leaning on an edge or still rolling: throw again.
  if (still <= 0.08 || flat.angleTo(turn) > 0.06) return null;
  poses.push({ place: new THREE.Vector3(place.x, 0.5, place.z), turn: flat });
  const { x, z } = place;
  for (const pose of poses) { pose.place.x -= x; pose.place.z -= z; }
  return { poses, bounces, length: (poses.length - 1) / POSES_PER_SECOND };
}

/** The nearest turn where the die lies flat on a face. */
function flatTurn(turn: THREE.Quaternion): THREE.Quaternion {
  const sky = new THREE.Vector3(0, 1, 0);
  const top = FACES.map(({ out }) => out.clone().applyQuaternion(turn)).reduce((best, out) => (out.y > best.y ? out : best));
  return turn.clone().premultiply(new THREE.Quaternion().setFromUnitVectors(top, sky));
}

/**
 * How to turn the prints on the die so that a throw ending in the given turn shows the result
 * on top, with its symbol as upright as possible for a viewer at +z.
 */
export function dieTurnedTo(won: boolean, end: THREE.Quaternion, random: () => number = Math.random): THREE.Quaternion {
  let best = { score: -Infinity, turn: new THREE.Quaternion() };
  for (let x = 0; x < 4; x += 1) for (let y = 0; y < 4; y += 1) for (let z = 0; z < 4; z += 1) {
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * Math.PI / 2, y * Math.PI / 2, z * Math.PI / 2));
    const whole = end.clone().multiply(turn);
    const top = FACES.findIndex(({ out }) => out.clone().applyQuaternion(whole).y > 0.9);
    if (FACE_WINS[top] !== won) continue;
    // The three faces with the right symbol are equally good, so chance picks one.
    const score = -FACES[top].up.clone().applyQuaternion(whole).z + random() * 0.01;
    if (score > best.score) best = { score, turn };
  }
  return best.turn;
}
