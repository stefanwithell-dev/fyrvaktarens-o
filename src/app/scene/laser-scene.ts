import * as THREE from 'three';

/** How long each part of the scene lasts, in milliseconds. */
const TIMING = { zoomIn: 900, charge: 1700, hush: 170, hold: 360, zoomOut: 950, flight: 1900, after: 1500 };

export interface CameraView { position: THREE.Vector3; look: THREE.Vector3 }

/** What the scene borrows from the board. */
export interface LaserStage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** The spot the camera looks at. */
  look: THREE.Vector3;
  lighthouse: THREE.Object3D;
  /** The slow sweeping light, whose origin is the lantern. */
  sweep: THREE.Group;
  knobs: THREE.Object3D[];
  ring: THREE.Object3D | null;
  /** The view to end in. */
  home: CameraView;
  /** Sky colour before the scene dims it. */
  sky: THREE.Color;
}
export interface LaserCues {
  /** The charging starts, and lasts this many milliseconds. */
  charge(ms: number): void;
  /** The beam leaves, and flies for this many milliseconds. */
  fire(ms: number): void;
  /** The beam is there. */
  impact(): void;
  done(): void;
}

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const out = (t: number) => 1 - (1 - t) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const LONGEST_FRAME = 80;
const GREEN = 0x5dff2e;

function softTexture(kind: 'dot' | 'band'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = kind === 'dot' ? 128 : 4;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const fade = kind === 'dot' ? ctx.createRadialGradient(64, 64, 0, 64, 64, 64) : ctx.createLinearGradient(0, 0, 0, 128);
  const stops = kind === 'dot' ? [[0, 1], [0.18, 0.62], [0.45, 0.2], [1, 0]] : [[0, 0], [0.28, 0.16], [0.42, 0.6], [0.5, 1], [0.58, 0.6], [0.72, 0.16], [1, 0]];
  for (const [at, alpha] of stops) fade.addColorStop(at, `rgba(255,255,255,${alpha})`);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, canvas.width, 128);
  return new THREE.CanvasTexture(canvas);
}

/** A glowing strip along a line of points that always turns its flat side to the camera. */
class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly places: THREE.BufferAttribute;
  constructor(private readonly count: number, map: THREE.Texture, color: number) {
    const geometry = new THREE.BufferGeometry();
    this.places = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
    const uv = new Float32Array(count * 4);
    const index: number[] = [];
    for (let i = 0; i < count; i += 1) {
      uv.set([0.5, 0, 0.5, 1], i * 4);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    geometry.setAttribute('position', this.places);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, additive(color, map));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }
  set(points: THREE.Vector3[], width: number, camera: THREE.Vector3): void {
    const along = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let i = 0; i < this.count; i += 1) {
      along.copy(points[Math.min(i + 1, this.count - 1)]).sub(points[Math.max(i - 1, 0)]);
      side.copy(camera).sub(points[i]).cross(along).normalize().multiplyScalar(width / 2);
      const p = points[i];
      this.places.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
      this.places.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
    }
    this.places.needsUpdate = true;
  }
}

const additive = (color: number, map?: THREE.Texture) => new THREE.MeshBasicMaterial({
  color, map: map ?? null, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false,
});

/** Zooms in on the lantern, charges it, fires, and follows the beam out to the whole board. */
export class LaserScene {
  readonly layer = new THREE.Group();
  private readonly dot = softTexture('dot');
  private readonly band = softTexture('band');
  private readonly halo = this.sprite(GREEN);
  private readonly core = this.sprite(0xffffff);
  private readonly headGlow = this.sprite(GREEN);
  private readonly head = this.sprite(0xffffff);
  private readonly motes = Array.from({ length: 46 }, (_, i) => ({ sprite: this.sprite(i % 4 ? 0x9dff6a : 0xe9ffd0), turn: i * 2.4, tilt: ((i * 37) % 100) / 100 - 0.5, start: ((i * 61) % 100) / 100, reach: 0.7 + (i % 5) * 0.16 }));
  private readonly arcs = Array.from({ length: 6 }, (_, i) => new Ribbon(9, this.band, i % 2 ? 0xffffff : 0x9dff6a));
  private readonly beams = [new Ribbon(2, this.band, GREEN), new Ribbon(2, this.band, 0x9dff4a), new Ribbon(2, this.band, 0xffffff)];
  private readonly sparks = Array.from({ length: 26 }, (_, i) => ({ sprite: this.sprite(i % 3 ? 0x9dff6a : 0xffffff), turn: i * 2.4, back: ((i * 53) % 100) / 100, speed: 0.6 + (i % 4) * 0.35 }));
  private readonly climbers = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 6, 40).rotateX(Math.PI / 2), additive(0x8dff4d)));
  private readonly shock = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), additive(0xc9ff9e));
  private clock = 0;
  private last = 0;
  private stage: LaserStage | null = null;
  private cues!: LaserCues;
  private target = new THREE.Vector3();
  private lantern = new THREE.Vector3();
  private toward = new THREE.Vector3();
  private lens = new THREE.Vector3();
  private readonly from: CameraView = { position: new THREE.Vector3(), look: new THREE.Vector3() };
  private readonly near: CameraView = { position: new THREE.Vector3(), look: new THREE.Vector3() };
  private readonly left: CameraView = { position: new THREE.Vector3(), look: new THREE.Vector3() };
  private readonly passed = new Set<string>();
  private readonly hidden: THREE.Object3D[] = [];
  private size = 1;

  constructor() {
    for (const arc of this.arcs) this.layer.add(arc.mesh);
    for (const beam of this.beams) this.layer.add(beam.mesh);
    // The heat shows through the lantern's own glass and bars, and no roof hides the bolts.
    this.core.material.depthTest = false;
    for (const arc of this.arcs) arc.mesh.material.depthTest = false;
    this.layer.add(...this.climbers, this.shock);
    this.layer.visible = false;
  }

  get playing(): boolean { return !!this.stage; }

  play(stage: LaserStage, target: THREE.Vector3, cues: LaserCues): void {
    this.stage = stage;
    this.target.copy(target);
    this.cues = cues;
    this.clock = 0;
    this.last = 0;
    this.passed.clear();
    stage.sweep.getWorldPosition(this.lantern);
    this.size = stage.lighthouse.scale.x;
    this.toward.copy(target).sub(this.lantern).normalize();
    // The beam leaves from the front of the lantern.
    this.lens.copy(this.lantern).addScaledVector(this.toward, 0.16 * this.size);
    this.from.position.copy(stage.camera.position);
    this.from.look.copy(stage.look);
    // The hearts float over the lantern on a plate, in the way of the close-up.
    stage.lighthouse.traverse((object) => { if (object instanceof THREE.Sprite && object.name === 'hearts' && object.visible) this.hidden.push(object); });
    this.layer.visible = true;
  }

  /** The screen was turned or resized, so the scene ends in another view. */
  setHome(home: CameraView): void { if (this.stage) this.stage.home = home; }

  /** Drops the scene and everything it drew. The shot is left to whoever called it off. */
  dispose(): void {
    if (this.stage) this.finish();
    this.layer.removeFromParent();
    this.layer.traverse((object) => {
      if (object instanceof THREE.Mesh) { object.geometry.dispose(); (object.material as THREE.Material).dispose(); }
      else if (object instanceof THREE.Sprite) object.material.dispose();
    });
    this.dot.dispose();
    this.band.dispose();
  }

  /** Ends the scene at once, with the shot already landed. */
  skip(): void {
    if (!this.stage) return;
    this.once('impact', () => this.cues.impact());
    this.finish();
  }

  /** Runs after the board has moved its own things, so the scene has the last word on camera and light. */
  update(now: number): void {
    const stage = this.stage;
    if (!stage) return;
    this.clock += this.last ? Math.min(now - this.last, LONGEST_FRAME) : 0;
    this.last = now;
    const { zoomIn, charge, hush, hold, zoomOut, flight, after } = TIMING;
    const chargeAt = zoomIn * 0.72;
    const fireAt = zoomIn + charge + hush;
    const hitAt = fireAt + flight;
    const t = this.clock;
    if (t >= chargeAt) this.once('charge', () => this.cues.charge(fireAt - hush - chargeAt));
    if (t >= fireAt) this.once('fire', () => this.cues.fire(flight));
    if (t >= hitAt) this.once('impact', () => this.cues.impact());
    if (t >= hitAt + after) { this.finish(); return; }

    const power = clamp((t - chargeAt) / (fireAt - hush - chargeAt));
    const hushed = clamp((t - (fireAt - hush)) / hush);
    const fired = t - fireAt;
    this.moveCamera(stage, t, fireAt, hold, zoomOut, power, fired);
    this.light(stage, t, power, fired, zoomIn, zoomOut, hold);
    this.drawCharge(stage, t, power, hushed, fired);
    this.drawBeam(stage, t, fired, flight);
  }

  private moveCamera(stage: LaserStage, t: number, fireAt: number, hold: number, zoomOut: number, power: number, fired: number): void {
    const { camera } = stage;
    // Far enough away for the lantern, both coils and a bit of the tower to fit, whatever the shape of the screen.
    const tall = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
    const gap = Math.max(1.5 / tall, 1.02 / (tall * camera.aspect)) * this.size;
    // Seen from behind the tower's shoulder, on the side the board is watched from. The view circles in as the charge builds.
    const flat = new THREE.Vector3(this.toward.x, 0, this.toward.z).normalize();
    const side = new THREE.Vector3(-flat.z, 0, flat.x);
    const homeward = stage.home.position.clone().sub(this.lantern);
    if (side.dot(homeward) < 0) side.negate();
    const angle = mix(0.35, 0.72, inOut(power));
    const offset = side.multiplyScalar(Math.cos(angle)).addScaledVector(flat, -Math.sin(angle)).setY(mix(0.34, 0.2, power)).normalize();
    const close = gap * mix(1.12, 0.92, power) * (fired > 0 ? 1 + 0.1 * out(clamp(fired / 180)) : 1);
    this.near.look.copy(this.lantern).addScaledVector(flat, 0.1 * this.size);
    this.near.look.y -= 0.12 * this.size;
    this.near.position.copy(this.near.look).addScaledVector(offset, close);

    if (fired < hold) this.fly(stage, this.from, this.near, inOut(clamp(t / TIMING.zoomIn)));
    else {
      this.once('leave', () => { this.left.position.copy(this.near.position); this.left.look.copy(this.near.look); });
      this.fly(stage, this.left, stage.home, inOut(clamp((fired - hold) / zoomOut)));
    }
    const kick = fired >= 0 ? Math.exp(-fired / 170) * 0.055 : 0;
    const boom = fired >= TIMING.flight ? Math.exp(-(fired - TIMING.flight) / 160) * 0.16 : 0;
    const shake = power ** 2 * 0.006 * (fired < 0 ? 1 : 0) + kick + boom;
    if (shake > 0.0005) camera.position.add(new THREE.Vector3(Math.sin(t * 0.09), Math.sin(t * 0.113 + 1), Math.sin(t * 0.071 + 2)).multiplyScalar(shake));
  }

  /** Moves between two views. The distance shrinks by an equal share each moment, so the zoom feels even. */
  private fly(stage: LaserStage, a: CameraView, b: CameraView, share: number): void {
    const wayA = a.position.clone().sub(a.look);
    const wayB = b.position.clone().sub(b.look);
    const farA = wayA.length();
    const farB = wayB.length();
    const far = farA * (farB / farA) ** share;
    const drift = Math.abs(farB - farA) < 0.01 ? share : (far - farA) / (farB - farA);
    const turn = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(wayA.normalize(), wayB.normalize()), share);
    const look = a.look.clone().lerp(b.look, drift);
    stage.camera.position.copy(look).addScaledVector(wayA.applyQuaternion(turn), far);
    stage.camera.lookAt(look);
  }

  /** The world goes dark while the lantern drinks its light, and comes back with the shot. */
  private light(stage: LaserStage, t: number, power: number, fired: number, zoomIn: number, zoomOut: number, hold: number): void {
    const dark = fired < 0 ? 0.25 * inOut(clamp(t / zoomIn)) + 0.45 * power : 0.7 * (1 - inOut(clamp((fired - hold) / zoomOut)));
    const flash = fired >= 0 ? Math.exp(-fired / 90) * 0.9 : 0;
    const shine = 1 - dark + flash;
    stage.renderer.toneMappingExposure *= shine;
    const sky = stage.sky.clone().multiplyScalar(Math.min(1.25, shine));
    if (stage.scene.background instanceof THREE.Color) stage.scene.background.copy(sky);
    stage.scene.fog?.color.copy(sky);
    // The sweeping light turns to the target and is pulled back into the lantern.
    const back = inOut(clamp((fired - hold - zoomOut * 0.6) / 700));
    const pulled = fired < 0 ? inOut(clamp(t / (zoomIn + TIMING.charge * 0.45))) : 1 - back;
    stage.sweep.scale.setScalar(Math.max(0.001, 1 - pulled));
    for (const object of this.hidden) object.visible = fired > hold + zoomOut * 0.8;
    // The tower crouches as it charges and jumps when it fires.
    const crouch = fired < 0 ? -0.035 * power : Math.exp(-fired / 150) * 0.07 * Math.cos(fired / 45);
    stage.lighthouse.scale.set(this.size * (1 - crouch * 0.6), this.size * (1 + crouch), this.size * (1 - crouch * 0.6));
    if (stage.ring) stage.ring.rotation.set(t * 0.002 + power ** 2 * 26, power ** 2 * 17, 0);
  }

  private drawCharge(stage: LaserStage, t: number, power: number, hushed: number, fired: number): void {
    const near = this.size;
    const charging = fired < 0;
    const gone = charging ? 1 - hushed * 0.75 : Math.max(0, 1 - fired / 900);
    const throb = 1 + Math.sin(t * mix(0.012, 0.05, power)) * 0.1 * power;
    const burst = charging ? 0 : Math.exp(-fired / 120) * 1.5;
    this.halo.position.copy(this.lantern);
    this.halo.scale.setScalar(near * ((0.3 + power * 1.25) * throb * gone + burst * 1.4) + 0.001);
    this.halo.material.opacity = power > 0 ? 0.35 + power * 0.6 : 0;
    this.core.position.copy(this.lantern);
    this.core.scale.setScalar(near * ((0.12 + power ** 1.6 * 0.72) * throb * gone + burst) + 0.001);
    this.core.material.opacity = power;

    // Sparks spiral in from the air around the tower.
    for (const mote of this.motes) {
      const round = (t * 0.0011 + mote.start) % 1;
      const live = charging && power > 0.02 && power - hushed > round * 0.12;
      mote.sprite.visible = live;
      if (!live) continue;
      const reach = mote.reach * (1 - round) ** 1.6 * near;
      const turn = mote.turn + round * 3.4;
      mote.sprite.position.set(this.lantern.x + Math.cos(turn) * reach, this.lantern.y + mote.tilt * reach * 1.7, this.lantern.z + Math.sin(turn) * reach);
      mote.sprite.scale.setScalar(near * mix(0.03, 0.075, round) * (0.7 + power * 0.7));
      mote.sprite.material.opacity = Math.min(1, round * 5) * (1 - hushed);
    }

    // Lightning jumps from the coils to the lantern. It takes a new way twenty times a second.
    const beat = Math.floor(t / 50);
    this.arcs.forEach((arc, i) => {
      const knob = stage.knobs[i % Math.max(1, stage.knobs.length)];
      const roll = Math.abs(Math.sin(beat * 12.9898 + i * 78.233) * 43758.5453) % 1;
      const live = !!knob && charging && power > 0.12 && hushed < 0.4 && roll < 0.25 + power * 0.7;
      arc.mesh.visible = live;
      if (!live) return;
      const start = knob.getWorldPosition(new THREE.Vector3());
      const reach = this.lantern.clone();
      // Every other bolt strikes the ball on the roof instead.
      reach.y += ((beat + i) % 2 ? 0.36 : 0.04) * near;
      const points = Array.from({ length: 9 }, (_, step) => {
        const share = step / 8;
        const wild = Math.sin(share * Math.PI) * 0.15 * near;
        const jag = (n: number) => (Math.abs(Math.sin((beat * 9 + step) * 127.1 + i * 311.7 + n * 74.7) * 43758.5453) % 1 - 0.5) * wild;
        return start.clone().lerp(reach, share).add(new THREE.Vector3(jag(1), jag(2) + wild * 0.5, jag(3)));
      });
      arc.set(points, near * (i % 2 ? 0.035 : 0.085), stage.camera.position);
    });

    // Rings of energy climb the tower, faster and faster.
    const base = stage.lighthouse.position.y;
    this.climbers.forEach((ring, i) => {
      const climb = (power ** 1.5 * 5 + i / this.climbers.length) % 1;
      ring.visible = charging && power > 0.03 && hushed < 0.2;
      ring.position.set(this.lantern.x, mix(base + 0.35 * near, this.lantern.y - 0.16 * near, climb), this.lantern.z);
      ring.scale.setScalar(near * mix(0.3, 0.215, climb));
      ring.material.opacity = Math.sin(climb * Math.PI) * 0.95;
    });

    // The shock ring stands across the beam.
    const wave = clamp(fired / 420);
    this.shock.visible = !charging && wave < 1;
    this.shock.position.copy(this.lens).addScaledVector(this.toward, wave * 0.3 * near);
    this.shock.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.toward);
    this.shock.scale.setScalar(near * (0.12 + out(wave) * 0.85));
    this.shock.material.opacity = (1 - wave) ** 2 * 0.9;
  }

  private drawBeam(stage: LaserStage, t: number, fired: number, flight: number): void {
    // It leaps out of the lantern, and most of its way is left to watch once the whole board is in view.
    const share = clamp(fired / flight);
    const flying = 0.22 * out(clamp(fired / (TIMING.hold * 1.1))) + 0.78 * share ** 2.2;
    const spent = clamp((fired - flight - 330) / 330);
    const live = fired >= 0 && spent < 1;
    const span = this.lens.distanceTo(this.target);
    const tip = this.lens.clone().addScaledVector(this.toward, span * flying);
    // Seen from afar the beam has to be thicker, or it would be a hair on a phone.
    const away = stage.camera.position.distanceTo(this.lantern);
    const near = clamp((away - 3) / 14);
    const pulse = (1 + Math.sin(t * 0.09) * 0.1) * (1 - spent);
    const widths = [mix(0.95, 1.75, near), mix(0.42, 0.78, near), mix(0.17, 0.32, near)];
    this.beams.forEach((beam, i) => {
      beam.mesh.visible = live;
      if (!live) return;
      beam.set([this.lens, tip], widths[i] * pulse, stage.camera.position);
      beam.mesh.material.opacity = [0.75, 0.95, 1][i];
    });
    const swell = mix(1, 1.7, near);
    for (const [sprite, size] of [[this.headGlow, 1.3], [this.head, 0.6]] as const) {
      sprite.visible = live;
      sprite.position.copy(tip);
      sprite.scale.setScalar(size * swell * pulse);
    }
    for (const spark of this.sparks) {
      const age = (t * 0.0016 * spark.speed + spark.back) % 1;
      const behind = flying - spark.back * 0.3;
      spark.sprite.visible = live && flying < 1 && behind > 0;
      if (!spark.sprite.visible) continue;
      spark.sprite.position.copy(this.lens).addScaledVector(this.toward, span * behind);
      spark.sprite.position.add(new THREE.Vector3(Math.cos(spark.turn) * age * 0.5, Math.sin(spark.turn * 1.7) * age * 0.5, Math.sin(spark.turn) * age * 0.5));
      spark.sprite.scale.setScalar((1 - age) * 0.16 * swell);
    }
  }

  private finish(): void {
    const stage = this.stage!;
    this.stage = null;
    this.layer.visible = false;
    stage.camera.position.copy(stage.home.position);
    stage.look.copy(stage.home.look);
    stage.camera.lookAt(stage.look);
    if (stage.scene.background instanceof THREE.Color) stage.scene.background.copy(stage.sky);
    stage.scene.fog?.color.copy(stage.sky);
    stage.sweep.scale.setScalar(1);
    stage.lighthouse.scale.setScalar(this.size);
    for (const object of this.hidden) object.visible = true;
    this.hidden.length = 0;
    this.cues.done();
  }

  private once(name: string, action: () => void): void {
    if (this.passed.has(name)) return;
    this.passed.add(name);
    action();
  }

  private sprite(color: number): THREE.Sprite {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
    sprite.renderOrder = 12;
    this.layer.add(sprite);
    return sprite;
  }
}
