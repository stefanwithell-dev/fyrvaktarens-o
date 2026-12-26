import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DiceThrow, dieTurnedTo, FACES, FACE_WINS, POSES_PER_SECOND, throwDie } from './dice-throw';

/** The edge of the die, as a share of the shorter side of the screen. */
const SCREEN_SHARE = 0.19;
/** The height of the ground the die lands on. */
const GROUND = 0.3;
/** Where on the screen it lands: in the middle, a little up from the text at the bottom. */
const LANDING = new THREE.Vector2(0, 0.08);

export interface DiceCues {
  /** The die hits the board, harder the closer to 1. */
  bounce(strength: number): void;
  /** The die lies still. */
  done(): void;
}

/**
 * The six-sided battle die, thrown right on top of the board. It has a scene of its own that is
 * drawn over the finished picture of the board, so nothing on the island is changed or lit by it,
 * and no building can hide it. Only the camera is shared.
 */
export class BoardDie {
  private readonly scene = new THREE.Scene();
  private readonly die: THREE.Group;
  private readonly thrown: DiceThrow = throwDie();
  private heard = 0;
  // The clock starts on the first drawn frame, so a slow first frame never skips the throw.
  private started = -1;
  private settled = false;

  /** With calm on, the die lies on the board from the start. */
  constructor(won: boolean, camera: THREE.PerspectiveCamera, look: THREE.Vector3, private readonly cues: DiceCues, private readonly calm = false) {
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(LANDING, camera);
    const landing = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND), new THREE.Vector3()) ?? look.clone().setY(GROUND);
    const tall = 2 * camera.position.distanceTo(landing) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
    const edge = SCREEN_SHARE * tall * Math.min(1, camera.aspect);

    // One unit on the table is one edge of the die, and its +z points to the viewer.
    const table = new THREE.Group();
    table.position.copy(landing);
    table.scale.setScalar(edge);
    table.rotation.y = Math.atan2(camera.position.x - landing.x, camera.position.z - landing.z);
    this.scene.add(table);

    table.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a48, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(-3, 8, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -8 * edge, right: 8 * edge, top: 8 * edge, bottom: -8 * edge, near: 0.1 * edge, far: 24 * edge });
    sun.shadow.normalBias = 0.02 * edge;
    table.add(sun, sun.target);

    // Only the shadow of the floor is seen; the board shows through it.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.ShadowMaterial({ opacity: 0.42 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    table.add(floor);

    const body = new THREE.Mesh(dieGeometry(), FACE_WINS.map((wins) => new THREE.MeshStandardMaterial({ map: faceTexture(wins), roughness: 0.4, metalness: 0.05 })));
    body.castShadow = true;
    // Turn the printed cube inside the throw, so the right symbol ends up on top.
    body.quaternion.copy(dieTurnedTo(won, this.thrown.poses[this.thrown.poses.length - 1].turn));
    this.die = new THREE.Group();
    this.die.add(body);
    table.add(this.die);
  }

  /** Moves the die and draws it over what the renderer has just drawn. */
  draw(now: number, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    if (this.started < 0) this.started = now;
    const { poses, bounces, length } = this.thrown;
    const seconds = this.calm ? length : Math.min(length, (now - this.started) / 1000);
    const at = Math.min(poses.length - 1, seconds * POSES_PER_SECOND);
    const from = poses[Math.floor(at)];
    const to = poses[Math.ceil(at)];
    this.die.position.lerpVectors(from.place, to.place, at % 1);
    this.die.quaternion.slerpQuaternions(from.turn, to.turn, at % 1);

    const { autoClear, toneMappingExposure } = renderer;
    renderer.autoClear = false;
    // The board darkens at night; the die must still be easy to read.
    renderer.toneMappingExposure = 1.05;
    renderer.clearDepth();
    renderer.render(this.scene, camera);
    renderer.autoClear = autoClear;
    renderer.toneMappingExposure = toneMappingExposure;

    for (; this.heard < bounces.length && bounces[this.heard].at <= seconds; this.heard += 1) {
      if (!this.calm) this.cues.bounce(bounces[this.heard].strength);
    }
    if (seconds >= length && !this.settled) {
      this.settled = true;
      this.cues.done();
    }
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.DirectionalLight) object.dispose();
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat() as THREE.MeshStandardMaterial[]) { material.map?.dispose(); material.dispose(); }
    });
  }
}

/** A cube with rounded edges, where every face has its symbol pointing the way FACES says. */
function dieGeometry(): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 4, 0.1);
  const places = geometry.getAttribute('position');
  const prints = geometry.getAttribute('uv');
  const place = new THREE.Vector3();
  for (const { start, count, materialIndex } of geometry.groups) {
    const { out, up } = FACES[materialIndex!];
    const right = new THREE.Vector3().crossVectors(up, out);
    for (let index = start; index < start + count; index += 1) {
      place.fromBufferAttribute(places, index);
      prints.setXY(index, 0.5 + place.dot(right), 0.5 + place.dot(up));
    }
  }
  return geometry;
}

/** An ivory face with a gold border and its symbol: a crown for victory, a cross for defeat. */
function faceTexture(wins: boolean): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, wins ? '#fbf3d8' : '#fbeee6');
  gradient.addColorStop(1, wins ? '#e8cf8c' : '#e9c2b0');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  // Gold inner border, inside the rounded edges.
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#b8892f';
  ctx.beginPath();
  ctx.roundRect(size * 0.11, size * 0.11, size * 0.78, size * 0.78, size * 0.08);
  ctx.stroke();

  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.translate(cx, cy);
  ctx.scale(1.35, 1.35);
  ctx.translate(-cx, -cy);
  if (wins) {
    // Crown: a band with three points and jewels.
    ctx.beginPath();
    ctx.moveTo(cx - 48, cy + 26);
    ctx.lineTo(cx - 54, cy - 22);
    ctx.lineTo(cx - 26, cy + 2);
    ctx.lineTo(cx, cy - 38);
    ctx.lineTo(cx + 26, cy + 2);
    ctx.lineTo(cx + 54, cy - 22);
    ctx.lineTo(cx + 48, cy + 26);
    ctx.closePath();
    ctx.fillStyle = '#2f9c74';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#17543d';
    ctx.stroke();
    ctx.fillStyle = '#17543d';
    ctx.fillRect(cx - 50, cy + 20, 100, 12);
    ctx.fillStyle = '#dfa02c';
    for (const [x, y] of [[cx - 54, cy - 24], [cx, cy - 40], [cx + 54, cy - 24]]) { ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); }
  } else {
    // Cross: two thick red strokes.
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#7d2414';
    ctx.lineWidth = 30;
    for (const pass of [0, 1]) {
      if (pass === 1) { ctx.strokeStyle = '#d0613b'; ctx.lineWidth = 20; }
      ctx.beginPath();
      ctx.moveTo(cx - 36, cy - 36);
      ctx.lineTo(cx + 36, cy + 36);
      ctx.moveTo(cx + 36, cy - 36);
      ctx.lineTo(cx - 36, cy + 36);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
