import * as THREE from 'three';
import { getSmokeTexture } from './island-models';

/** One attack, with every place already worked out in scene coordinates. */
export interface BattleShot {
  by: string;
  kind: 'laser' | 'launch' | 'landing' | 'fog';
  outcome: 'damaged' | 'destroyed' | 'shield' | 'net' | 'mine' | 'miss' | 'sent';
  /** The attacker's lantern, where the beam starts. */
  lantern: THREE.Vector3 | null;
  at: THREE.Vector3;
  shield: THREE.Vector3 | null;
  /** The islet station that took part: a mirror for the beam, or mines for the ship. */
  via: THREE.Vector3 | null;
  hits: THREE.Vector3[];
  /** The rest of an island whose lighthouse fell. */
  razed?: THREE.Vector3[];
  /** Buildings a fallen bridge cut off, in the colour of the seat that got them. */
  handed?: { at: THREE.Vector3; color: number }[];
  /** The ship's way over the water, from its harbour to the target. */
  route: THREE.Vector3[];
  color: number;
}

/** A bomb ship lying at sea until its owner's next turn. The id is its owner's seat. */
export interface WaitingShip { id: string; route: THREE.Vector3[]; color: number }

/** Fog lying over a lighthouse while its laser is out. The id is the seat whose lighthouse it hides. */
export interface FogBank { id: string; at: THREE.Vector3; /** From the ground to the lantern. */ height: number }

/** How far along its route a ship lies and waits. */
const WAIT_AT = 0.62;
/** The longest gap between two frames that counts. Redrawing the board can stall a phone for longer than a beam lasts. */
const LONGEST_FRAME = 80;
/** Milliseconds until something on the board is hit. */
const BEAM_CHARGE = 420;
const BEAM_BOUNCE = 200;
const BOMB_FALLS = 1150;
const FLASK_FLIES = 900;
const FOG_RISES = 1100;
const FOG_COLORS = [0x7f93a6, 0xb4c3cf, 0x98a9ba];
/** The sky holds its breath before the first doomsday bolt. */
const DOOM_GATHERS = 700;
const DOOM_BETWEEN = 320;

interface Part {
  object: THREE.Object3D;
  startsAt: number;
  duration: number;
  step: (progress: number, object: THREE.Object3D) => void;
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
});
const paint = (color: number, emissive = 0) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, emissive, emissiveIntensity: emissive ? 1.4 : 0 });

/** Where a beam goes first: the mirror on an islet, the shield in its way, or its target. */
export const firstStop = (shot: BattleShot): THREE.Vector3 => shot.via ?? shot.shield ?? shot.at;

/** A smooth line through the water. A harbour right beside its target gets a short hop on the spot. */
const courseOf = (route: THREE.Vector3[]): THREE.Curve<THREE.Vector3> => new THREE.CatmullRomCurve3(
  route.length > 1 ? route : [route[0].clone().add(new THREE.Vector3(-0.3, 0, 0)), route[0]], false, 'centripetal',
);

/** The jagged comic-book star behind an explosion. */
function starShape(points: number, outer: number, inner: number): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  for (let index = 0; index < points * 2; index += 1) {
    const reach = index % 2 ? inner : outer * (0.82 + (index * 7 % 5) * 0.09);
    const angle = index / (points * 2) * Math.PI * 2;
    if (index) shape.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    else shape.moveTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  return new THREE.ShapeGeometry(shape);
}

/** A jagged bolt from the sky down to a place on the board. */
export function lightningBolt(at: THREE.Vector3, color = 0x9fd0ff, height = 5.4, width = 1): THREE.Group {
  const bolt = new THREE.Group();
  const steps = 6;
  let from = at.clone().add(new THREE.Vector3(0.5, height, 0));
  for (let step = 1; step <= steps; step += 1) {
    const share = step / steps;
    const side = step === steps ? 0 : (step % 2 ? -1 : 1) * 0.32;
    const to = at.clone().add(new THREE.Vector3(0.5 * (1 - share) + side, height * (1 - share), side * 0.3));
    for (const [radius, tint, opacity] of [[0.04, 0xffffff, 1], [0.13, color, 0.5]]) {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(radius * width, radius * width, from.distanceTo(to), 6), glow(tint, opacity));
      part.position.copy(from).add(to).multiplyScalar(0.5);
      part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      bolt.add(part);
    }
    from = to;
  }
  return bolt;
}

/** Lasers, bomb ships and explosions. Everything here is for show: the rules have already settled the attack. */
export class BattleEffects {
  readonly layer = new THREE.Group();
  private readonly parts: Part[] = [];
  private readonly ships = new Map<string, { group: THREE.Group; signature: string }>();
  /** When each seat's ship reaches its waiting place. Until then another ship is sailing there. */
  private readonly arrivals = new Map<string, number>();
  private readonly fogs = new Map<string, { group: THREE.Group; since: number; signature: string }>();
  private lastUpdate = 0;

  /** Plays an attack and returns how many milliseconds pass before the board should show the damage. */
  play(shot: BattleShot, pace = 1, calm = false): number {
    if (shot.kind === 'launch') return this.playLaunch(shot, pace, calm);
    if (shot.kind === 'fog') return this.playFlask(shot, pace, calm);
    const impact = shot.kind === 'laser' ? this.playLaser(shot, pace, calm) : this.playLanding(shot, pace, calm);
    this.spread(shot, impact, calm);
    return impact;
  }

  /** What a beam does once it is there, for a beam drawn elsewhere. Returns the milliseconds until the board should show the damage. */
  strike(shot: BattleShot): number {
    const impact = this.landBeam(shot, 0, 1, false);
    this.spread(shot, impact, false);
    return impact;
  }

  /** What a hit does away from its target. */
  private spread(shot: BattleShot, impact: number, calm: boolean): void {
    // A fallen lighthouse takes its island with it. A few blasts are enough to see it, and a phone can draw them.
    (shot.razed ?? []).slice(0, 7).forEach((spot, index) => this.explode(spot, impact + (calm ? 0 : 180 + index * 190), index % 3 === 0, calm, 0xff9a2e));
    // Buildings that change hands light up one after the other, out from the bridge.
    (shot.handed ?? []).forEach(({ at, color }, index) => this.ring(at, impact + (calm ? 0 : 260 + index * 140), color, 1));
  }

  /**
   * Doomsday weather: a heavy bolt strikes each of the given lighthouses in turn.
   * Returns the milliseconds until each one is struck.
   */
  playDoom(strikes: THREE.Vector3[], calm = false): number[] {
    return strikes.map((at, index) => {
      const delay = calm ? 0 : DOOM_GATHERS + index * DOOM_BETWEEN;
      if (!calm) {
        const bolt = lightningBolt(at, 0xa06bff, 9, 2.1);
        this.add(bolt, delay, 620, (t) => { bolt.visible = t < 0.35 || (t > 0.45 && t < 0.9); });
      }
      this.explode(at, delay + 40, true, calm, 0xc79bff);
      return delay;
    });
  }

  /** Lightning strikes the given places, one after the other. */
  playStorm(points: THREE.Vector3[], calm = false): void {
    points.forEach((point, index) => {
      const delay = calm ? 0 : 250 + index * 220;
      if (!calm) {
        const bolt = lightningBolt(point);
        this.add(bolt, delay, 420, (t) => { bolt.visible = t < 0.3 || (t > 0.42 && t < 0.8); });
      }
      this.explode(point, delay + 40, false, calm, 0xbfe3ff);
    });
  }

  /** Shows the ships at sea, each lying still on its way. */
  showShips(waiting: WaitingShip[]): void {
    const wanted = new Set(waiting.map((ship) => ship.id));
    for (const [id, ship] of this.ships) if (!wanted.has(id)) { this.remove(ship.group); this.ships.delete(id); }
    for (const { id, route, color } of waiting) {
      if (!route.length) continue;
      const signature = route.map((point) => `${point.x.toFixed(1)},${point.z.toFixed(1)}`).join(' ');
      const known = this.ships.get(id);
      if (known?.signature === signature) continue;
      if (known) this.remove(known.group);
      const group = this.buildShip(color);
      this.sail(group, courseOf(route), WAIT_AT);
      this.layer.add(group);
      this.ships.set(id, { group, signature });
    }
  }

  /** Shows the fog over the given lighthouses. New fog swells up, and fog that is gone has blown away. */
  showFogs(banks: FogBank[]): void {
    const wanted = new Set(banks.map((bank) => bank.id));
    for (const [id, fog] of this.fogs) if (!wanted.has(id)) { this.remove(fog.group); this.fogs.delete(id); }
    for (const { id, at, height } of banks) {
      const signature = `${at.x.toFixed(1)},${at.y.toFixed(1)},${at.z.toFixed(1)},${height.toFixed(2)}`;
      const known = this.fogs.get(id);
      if (known?.signature === signature) continue;
      if (known) this.remove(known.group);
      const group = this.buildFog(height);
      group.position.copy(at);
      this.layer.add(group);
      this.fogs.set(id, { group, since: performance.now(), signature });
    }
  }

  update(time: number, camera: THREE.Camera): void {
    // A stalled frame holds the effects still, so none of them is over before it has been seen.
    const stalled = Math.max(0, time - this.lastUpdate - LONGEST_FRAME);
    this.lastUpdate = time;
    if (stalled) for (const part of this.parts) part.startsAt += Math.min(stalled, Math.max(0, time - part.startsAt));
    let phase = 0;
    for (const [id, { group }] of this.ships) {
      group.visible = time >= (this.arrivals.get(id) ?? 0);
      group.children[0].position.y = Math.sin(time * 0.0024 + phase) * 0.02;
      group.children[0].rotation.x = Math.sin(time * 0.002 + phase) * 0.06;
      phase += 1.7;
    }
    for (const { group, since } of this.fogs.values()) {
      const risen = easeOut(Math.min(1, Math.max(0, (time - since) / FOG_RISES)));
      group.children.forEach((child, index) => {
        const puff = child as THREE.Sprite;
        const { angle, reach, height, size } = puff.userData as { angle: number; reach: number; height: number; size: number };
        const turn = angle + time * 0.00012 * (index % 2 ? 1 : -1);
        puff.position.set(Math.cos(turn) * reach * risen, height * risen + Math.sin(time * 0.0009 + index) * 0.05, Math.sin(turn) * reach * risen);
        puff.scale.setScalar(size * (0.3 + risen * 0.7));
        puff.material.opacity = risen * 0.95;
      });
    }
    for (let index = this.parts.length - 1; index >= 0; index -= 1) {
      const part = this.parts[index];
      const progress = (time - part.startsAt) / part.duration;
      if (progress >= 1) {
        this.remove(part.object);
        this.parts.splice(index, 1);
        continue;
      }
      part.object.visible = progress >= 0;
      if (progress < 0) continue;
      if (part.object.userData['facesCamera']) part.object.quaternion.copy(camera.quaternion);
      part.step(progress, part.object);
    }
  }

  clear(): void {
    for (const part of this.parts) this.remove(part.object);
    this.parts.length = 0;
    this.arrivals.clear();
    this.showShips([]);
    this.showFogs([]);
  }

  // The attacks --------------------------------------------------------------

  private playLaser(shot: BattleShot, pace: number, calm: boolean): number {
    const charge = calm ? 120 : BEAM_CHARGE * pace;
    if (shot.lantern) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), glow(0x9dff4a, 0.9));
      orb.position.copy(shot.lantern);
      this.add(orb, 0, charge + 380, (t) => {
        orb.scale.setScalar(t < 0.5 ? 0.2 + t * 2.6 : 1.5 * (1.5 - t));
      });
      this.beam(shot.lantern, firstStop(shot), charge, calm);
    }
    return this.landBeam(shot, charge, pace, calm);
  }

  /** The beam reaches its first stop after the given time: a mirror turns it, a shield stops or returns it, or it hits. */
  private landBeam(shot: BattleShot, charge: number, pace: number, calm: boolean): number {
    if (shot.via) {
      const turned = charge + BEAM_BOUNCE * pace;
      this.ring(shot.via, charge, 0xcff7ff, 0.9);
      this.beam(shot.via, shot.at, turned, calm);
      for (const hit of shot.hits) this.explode(hit, turned, shot.outcome === 'destroyed', calm, 0x9dff4a);
      return turned;
    }
    if (!shot.shield) {
      for (const hit of shot.hits) this.explode(hit, charge, shot.outcome === 'destroyed', calm, 0x9dff4a);
      return charge;
    }
    this.shieldFlash(shot.shield, charge, calm);
    if (!shot.hits.length) return charge;
    const impact = charge + BEAM_BOUNCE * pace;
    this.beam(shot.shield, shot.hits[0], impact, calm);
    for (const hit of shot.hits) this.explode(hit, impact, shot.outcome === 'destroyed', calm, 0x9dff4a);
    return impact;
  }

  /** A flask flies from one lighthouse to the other. The fog itself comes with the board (see showFogs). */
  private playFlask(shot: BattleShot, pace: number, calm: boolean): number {
    if (calm || !shot.lantern) return 0;
    const from = shot.lantern;
    const flies = FLASK_FLIES * pace;
    const flask = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), paint(0xc9f0ee, 0x5fa9a8));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.16, 8), paint(0xc9f0ee, 0x5fa9a8));
    neck.position.y = 0.18;
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.07, 8), paint(0x875835));
    cork.position.y = 0.28;
    flask.add(glass, neck, cork);
    flask.scale.setScalar(1.8);
    this.add(flask, 0, flies, (t) => {
      flask.position.lerpVectors(from, shot.at, t);
      flask.position.y += Math.sin(t * Math.PI) * 2;
      flask.rotation.set(t * 9, 0, t * 5);
    });
    this.ring(shot.at, flies, 0xd9eef0, 1.4);
    return flies;
  }

  private playLaunch(shot: BattleShot, pace: number, calm: boolean): number {
    if (calm || !shot.route.length) return 0;
    const ship = this.buildShip(shot.color);
    const duration = 1500 * pace;
    const course = courseOf(shot.route);
    this.add(ship, 0, duration, (t) => this.sail(ship, course, easeOut(t) * WAIT_AT));
    this.arrivals.set(shot.by, performance.now() + duration);
    this.splash(shot.route[0], 0);
    return 0;
  }

  private playLanding(shot: BattleShot, pace: number, calm: boolean): number {
    const target = shot.at.clone();
    if (calm) {
      if (shot.via) this.ring(shot.via, 0, 0xff9a2e, 1.2);
      for (const hit of shot.hits) this.explode(hit, 0, shot.outcome === 'destroyed', true, 0xff9a2e);
      return 0;
    }
    const falls = BOMB_FALLS * pace;
    if (shot.outcome === 'mine' && shot.via && shot.route.length) return this.hitMine(shot, shot.via, falls);
    const thrown = falls * 0.52;
    const end = shot.route.at(-1) ?? target;
    if (shot.route.length) {
      const ship = this.buildShip(shot.color);
      const course = courseOf(shot.route);
      this.add(ship, 0, falls + 700, (t) => {
        const sailed = Math.min(1, t * (falls + 700) / thrown);
        this.sail(ship, course, WAIT_AT + (0.97 - WAIT_AT) * easeOut(sailed));
        // Its bomb is off the deck once thrown, and then the ship slips under.
        ship.getObjectByName('bomb')!.visible = sailed < 1;
        const sinking = Math.max(0, (t * (falls + 700) - falls) / 700);
        ship.position.y -= sinking * 0.5;
        ship.rotation.z = sinking * 0.7;
      });
    }
    if (shot.outcome === 'miss') {
      this.splash(end, falls);
      return falls;
    }
    const caught = shot.outcome === 'net';
    const landing = caught ? end.clone().lerp(target, 0.35) : target;
    const bomb = this.buildBomb(0.17);
    this.add(bomb, thrown, falls - thrown, (t) => {
      bomb.position.lerpVectors(end, landing, t);
      bomb.position.y += 0.35 * (1 - t) + Math.sin(t * Math.PI) * 1.5;
      bomb.rotation.set(t * 7, 0, t * 4);
    });
    if (caught) {
      this.splash(landing, falls);
      this.ring(landing, falls, 0xf2e3b8, 1.1);
    } else {
      shot.hits.forEach((hit, index) => this.explode(hit, falls + index * 110, shot.outcome === 'destroyed' && index === 0, false, 0xff9a2e));
    }
    return falls;
  }

  /** The ship sails on until it is closest to the minefield, and goes up there. */
  private hitMine(shot: BattleShot, field: THREE.Vector3, falls: number): number {
    const course = courseOf(shot.route);
    const shares = Array.from({ length: 20 }, (_, step) => WAIT_AT + step / 19 * (0.97 - WAIT_AT));
    const end = shares.reduce((best, share) => (course.getPointAt(share).distanceTo(field) < course.getPointAt(best).distanceTo(field) ? share : best));
    const ship = this.buildShip(shot.color);
    this.add(ship, 0, falls + 500, (t) => {
      const elapsed = t * (falls + 500);
      this.sail(ship, course, WAIT_AT + (end - WAIT_AT) * easeOut(Math.min(1, elapsed / falls)));
      const sinking = Math.max(0, (elapsed - falls) / 500);
      ship.position.y -= sinking * 0.5;
      ship.rotation.z = sinking * 0.9;
    });
    const wreck = course.getPointAt(end);
    this.explode(wreck, falls, true, false, 0xff9a2e);
    this.splash(wreck, falls);
    return falls;
  }

  // The pieces ---------------------------------------------------------------

  private beam(from: THREE.Vector3, to: THREE.Vector3, delay: number, calm: boolean): void {
    const length = from.distanceTo(to);
    const beam = new THREE.Group();
    beam.position.copy(from);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    for (const [radius, color, opacity] of [[0.04, 0xffffff, 1], [0.1, 0xa6ff5c, 0.8], [0.24, 0x46ff2a, 0.32]]) {
      const geometry = new THREE.CylinderGeometry(radius, radius, length, 10, 1, true);
      geometry.translate(0, length / 2, 0);
      beam.add(new THREE.Mesh(geometry, glow(color, opacity)));
    }
    this.add(beam, delay - 70, 1100, (t) => {
      const width = calm ? 1 : (1 + Math.sin(t * 100) * 0.18) * (t > 0.7 ? (1 - t) / 0.3 : 1);
      beam.scale.set(width, Math.min(1, t * 16), width);
    });
  }

  private explode(at: THREE.Vector3, delay: number, big: boolean, calm: boolean, tint: number): void {
    const size = big ? 1.35 : 0.95;
    this.ring(at, delay, tint, size * 1.5);
    if (calm) return;
    const middle = at.clone();
    middle.y += 0.32;

    // Two stars on top of each other: a dark orange outline and a yellow heart.
    for (const [index, color] of [0xff5a1f, 0xffe75a].entries()) {
      const star = new THREE.Mesh(starShape(11, 0.95 - index * 0.3, 0.52 - index * 0.18), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
      star.renderOrder = 8 + index;
      const holder = new THREE.Group();
      holder.position.copy(middle);
      holder.add(star);
      holder.userData['facesCamera'] = true;
      this.add(holder, delay, 430, (t) => {
        holder.scale.setScalar(size * (t < 0.25 ? 0.3 + t * 3.4 : 1.15 - (t - 0.25) * 0.5));
        star.rotation.z = index * 0.3 + t * 0.5;
        (star.material as THREE.MeshBasicMaterial).opacity = t < 0.55 ? 1 : (1 - t) / 0.45;
      });
    }

    const texture = getSmokeTexture();
    if (texture) for (let index = 0; index < (big ? 9 : 6); index += 1) {
      const angle = index * 2.4;
      const reach = 0.12 + (index % 3) * 0.14;
      const smoke = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: index % 3 ? 0x4a4048 : 0x7d6a5e, transparent: true, depthWrite: false }));
      this.add(smoke, delay + 90 + index * 35, 1250, (t) => {
        const out = easeOut(t);
        smoke.position.set(middle.x + Math.cos(angle) * reach * (0.5 + out * 1.6), middle.y + out * (0.75 + (index % 4) * 0.2), middle.z + Math.sin(angle) * reach * (0.5 + out * 1.6));
        smoke.scale.setScalar(size * (0.45 + out * 0.85));
        smoke.material.opacity = (1 - t) * 0.95;
      });
    }

    const scrap = [0x875835, 0x5b6670, 0xa8483a, 0x3a3034];
    for (let index = 0; index < (big ? 14 : 7); index += 1) {
      const angle = index * 2.13;
      const speed = 0.7 + (index % 4) * 0.28;
      const lift = 1.9 + (index % 3) * 0.6;
      const piece = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.06), paint(scrap[index % scrap.length]));
      this.add(piece, delay, 850, (t) => {
        const y = lift * t - 3.4 * t * t;
        piece.position.set(middle.x + Math.cos(angle) * speed * t, Math.max(at.y + 0.03, middle.y + y), middle.z + Math.sin(angle) * speed * t);
        piece.rotation.set(t * 9 + index, t * 7, index);
        piece.scale.setScalar(t > 0.8 ? (1 - t) * 5 : 1);
      });
    }
  }

  private ring(at: THREE.Vector3, delay: number, color: number, reach: number): void {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), glow(color, 0.9));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, at.y + 0.05, at.z);
    this.add(ring, delay, 620, (t) => {
      ring.scale.setScalar(0.3 + easeOut(t) * reach * 1.6);
      (ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
    });
  }

  private shieldFlash(at: THREE.Vector3, delay: number, calm: boolean): void {
    const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 2), glow(0x7fe9ff, 0.7));
    dome.position.copy(at);
    const cells = new THREE.Mesh(new THREE.IcosahedronGeometry(0.64, 1), new THREE.MeshBasicMaterial({ color: 0xe6fcff, wireframe: true, transparent: true, depthWrite: false }));
    dome.add(cells);
    this.add(dome, delay, 760, (t) => {
      dome.scale.setScalar(calm ? 1 : 0.85 + Math.sin(Math.min(1, t * 3) * Math.PI) * 0.22);
      (dome.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.7;
      (cells.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
    if (calm) return;
    for (let index = 0; index < 9; index += 1) {
      const angle = index / 9 * Math.PI * 2;
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), glow(0xd9ff9e));
      this.add(spark, delay, 520, (t) => {
        const out = 0.4 + easeOut(t) * 0.9;
        spark.position.set(at.x + Math.cos(angle) * out, at.y + 0.2 + Math.sin(index * 1.9) * 0.4 * out, at.z + Math.sin(angle) * out);
        spark.scale.setScalar(1 - t);
      });
    }
  }

  private splash(at: THREE.Vector3, delay: number): void {
    this.ring(at, delay, 0xcdf3ff, 0.8);
    for (let index = 0; index < 8; index += 1) {
      const angle = index / 8 * Math.PI * 2;
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), new THREE.MeshBasicMaterial({ color: 0xdff6ff }));
      this.add(drop, delay, 560, (t) => {
        drop.position.set(at.x + Math.cos(angle) * t * 0.5, at.y + (1.7 + (index % 3) * 0.4) * t * (1 - t), at.z + Math.sin(angle) * t * 0.5);
        drop.scale.setScalar(1 - t * 0.6);
      });
    }
  }

  /**
   * Puffs around a lighthouse, from a wide bank on the ground to above the lantern. They get their places in update.
   * They are darker than the white tower and the sea by day, and are drawn over the tower, or neither would hide it.
   */
  private buildFog(height: number): THREE.Group {
    const group = new THREE.Group();
    const texture = getSmokeTexture();
    if (!texture) return group;
    for (let index = 0; index < 34; index += 1) {
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: FOG_COLORS[index % 3], transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
      const level = (index % 9) / 8;
      puff.userData = { angle: index * 2.4, reach: (0.15 + (index % 5) * 0.14) * (1.7 - level * 0.9), height: 0.2 + level * height, size: 1.6 + (index % 3) * 0.35 };
      // Under the hearts, which must stay readable.
      puff.renderOrder = 5;
      group.add(puff);
    }
    return group;
  }

  /** A stubby steamer with a bomb far too big for its deck. It points along +x. */
  private buildShip(color: number): THREE.Group {
    const ship = new THREE.Group();
    const body = new THREE.Group();
    ship.add(body);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      body.add(mesh);
      return mesh;
    };
    const hull = paint(0x3a2f45);
    const bow = add(new THREE.ConeGeometry(0.15, 0.24, 4), hull, 0.36, 0.07);
    bow.rotation.set(Math.PI / 4, 0, -Math.PI / 2, 'ZXY');
    bow.scale.z = 0.95;
    add(new THREE.BoxGeometry(0.5, 0.17, 0.25), hull, 0, 0.07);
    add(new THREE.BoxGeometry(0.52, 0.045, 0.27), paint(color), 0, 0.15);
    add(new THREE.BoxGeometry(0.14, 0.15, 0.18), paint(0xefe2c0), -0.17, 0.24);
    add(new THREE.CylinderGeometry(0.035, 0.045, 0.2, 8), paint(color), -0.19, 0.4);
    const bomb = this.buildBomb(0.14);
    bomb.name = 'bomb';
    bomb.position.set(0.08, 0.29, 0);
    body.add(bomb);
    return ship;
  }

  private buildBomb(radius: number): THREE.Group {
    const bomb = new THREE.Group();
    bomb.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), new THREE.MeshStandardMaterial({ color: 0x25222e, roughness: 0.35, metalness: 0.3 })));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.32, radius * 0.32, radius * 0.4, 8), paint(0x55505f));
    neck.position.y = radius;
    const fuse = new THREE.Mesh(new THREE.OctahedronGeometry(radius * 0.36, 0), paint(0xffd24a, 0xff7a1a));
    fuse.position.set(radius * 0.2, radius * 1.55, 0);
    bomb.add(neck, fuse);
    return bomb;
  }

  /** Puts a ship at a share of its route, bow first. */
  private sail(ship: THREE.Group, course: THREE.Curve<THREE.Vector3>, share: number): void {
    course.getPointAt(share, ship.position);
    const ahead = course.getTangentAt(share);
    ship.rotation.y = Math.atan2(-ahead.z, ahead.x);
  }

  private add(object: THREE.Object3D, delay: number, duration: number, step: Part['step']): void {
    object.visible = false;
    this.layer.add(object);
    this.parts.push({ object, startsAt: performance.now() + delay, duration, step });
  }

  private remove(object: THREE.Object3D): void {
    object.removeFromParent();
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      } else if (child instanceof THREE.Sprite) child.material.dispose();
    });
  }
}
