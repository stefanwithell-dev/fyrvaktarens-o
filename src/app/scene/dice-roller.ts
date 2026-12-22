import * as THREE from 'three';

/** What each of the four faces shows. Two faces win, two lose. */
const FACE_WINS = [true, false, true, false];
/** Circumradius of the die. */
const RADIUS = 0.62;
/** A side face of a tetrahedron resting on its base leans back by this angle. */
const SIDE_ELEVATION = Math.asin(1 / 3);
const DURATION = 2100;

/**
 * A small 3D scene with a four-sided battle die. The die is thrown in from the side,
 * tumbles and bounces on a wooden table, and settles with the result face turned
 * straight to the camera: a crown for victory, a cross for defeat.
 */
export class DiceRoller {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly die = new THREE.Group();
  private readonly shadow: THREE.Mesh;
  private readonly materials: THREE.MeshStandardMaterial[];
  private frame = 0;
  private disposed = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const width = canvas.clientWidth || 240;
    const height = canvas.clientHeight || 190;
    this.renderer.setSize(width, height, false);
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    // The camera looks straight at a side face of a die resting on its base.
    const inradius = RADIUS / 3;
    const toCamera = new THREE.Vector3(0, Math.sin(SIDE_ELEVATION) + 0.18, Math.cos(SIDE_ELEVATION)).normalize();
    this.camera.position.copy(toCamera.multiplyScalar(3.1)).add(new THREE.Vector3(0, inradius, 0));
    this.camera.lookAt(0, inradius + 0.05, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff4dc, 0x3a2a18, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(-2, 4, 3);
    this.scene.add(sun);

    // A round wooden table top the die lands on.
    const table = new THREE.Mesh(new THREE.CircleGeometry(2.4, 40), new THREE.MeshStandardMaterial({ color: 0x6e4a2c, roughness: 0.85 }));
    table.rotation.x = -Math.PI / 2;
    this.scene.add(table);
    const rim = new THREE.Mesh(new THREE.RingGeometry(2.25, 2.4, 40), new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.5, metalness: 0.4 }));
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.002;
    this.scene.add(rim);

    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.004;
    this.scene.add(this.shadow);

    this.materials = FACE_WINS.map((wins) => new THREE.MeshStandardMaterial({ map: faceTexture(wins), roughness: 0.42, metalness: 0.05, flatShading: true }));
    this.scene.add(this.die);
  }

  /**
   * Throws the die. onBounce fires each time it hits the table (for a sound),
   * onDone once it has settled.
   */
  roll(won: boolean, onBounce: (strength: number) => void, onDone: () => void): void {
    const candidates = FACE_WINS.map((wins, index) => ({ wins, index })).filter((face) => face.wins === won);
    const front = candidates[Math.floor(Math.random() * candidates.length)].index;
    const others = [0, 1, 2, 3].filter((index) => index !== front);
    const bottom = others[Math.floor(Math.random() * others.length)];

    const { geometry, normals } = buildDie(front, bottom);
    this.die.clear();
    const mesh = new THREE.Mesh(geometry, this.materials);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0x7a5a22 }));
    this.die.add(mesh, edges);

    // Final pose: the bottom face lies on the table, the result face looks at the camera.
    const target = new THREE.Quaternion().setFromRotationMatrix(frameMatrix(
      normals[bottom], normals[front],
      new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, Math.sin(SIDE_ELEVATION), Math.cos(SIDE_ELEVATION)),
    ));
    const spinAxis = new THREE.Vector3(0.35 + Math.random() * 0.3, 0.25 - Math.random() * 0.5, -1).normalize();
    const spinTurns = Math.PI * 2 * (2.2 + Math.random() * 0.8);
    const restY = RADIUS / 3;
    // Bounce arcs: start, end (as a share of the throw) and how high the die flies.
    const arcs = [[0, 0.34, 1.1], [0.34, 0.6, 0.45], [0.6, 0.78, 0.18], [0.78, 0.88, 0.06]];
    let bounced = 0;
    // The clock starts on the first drawn frame, so a slow first frame never skips the throw.
    let started = -1;
    this.renderer.compile(this.scene, this.camera);

    const step = () => {
      if (this.disposed) return;
      if (started < 0) started = performance.now();
      const t = Math.min(1, (performance.now() - started) / DURATION);
      const travel = 1 - Math.pow(1 - Math.min(1, t / 0.9), 3);
      let lift = 0;
      for (const [index, [from, to, height]] of arcs.entries()) {
        if (t < from || t > to) continue;
        const local = (t - from) / (to - from);
        // The first arc starts at the top of a fall; later arcs are full hops.
        lift = index === 0 ? height * Math.cos(local * Math.PI / 2) : height * Math.sin(local * Math.PI);
      }
      while (bounced < arcs.length && t >= arcs[bounced][1]) { onBounce(1 - bounced * 0.28); bounced += 1; }
      this.die.position.set(-2.1 * (1 - travel), restY + lift, 0.5 * (1 - travel));
      const spin = new THREE.Quaternion().setFromAxisAngle(spinAxis, spinTurns * Math.pow(1 - Math.min(1, t / 0.92), 2.2));
      this.die.quaternion.copy(spin.multiply(target));
      this.shadow.position.set(this.die.position.x, 0.004, this.die.position.z);
      this.shadow.scale.setScalar(1 - Math.min(0.55, lift * 0.35));
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.75 - Math.min(0.5, lift * 0.3);
      this.renderer.render(this.scene, this.camera);
      if (t < 1) this.frame = requestAnimationFrame(step);
      else onDone();
    };
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(step);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); }
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/**
 * A regular tetrahedron with one material group per face. Face i is the face opposite
 * corner i. The front face's symbol is drawn upright: its apex is the corner that ends
 * up on top, which is the corner opposite the bottom face.
 */
function buildDie(front: number, bottom: number): { geometry: THREE.BufferGeometry; normals: THREE.Vector3[] } {
  const corners = [
    new THREE.Vector3(1, 1, 1), new THREE.Vector3(-1, -1, 1), new THREE.Vector3(-1, 1, -1), new THREE.Vector3(1, -1, -1),
  ].map((corner) => corner.normalize().multiplyScalar(RADIUS));
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: THREE.Vector3[] = [];
  const geometry = new THREE.BufferGeometry();
  for (let face = 0; face < 4; face += 1) {
    const normal = corners[face].clone().negate().normalize();
    normals.push(normal);
    const apex = face === front ? bottom : [0, 1, 2, 3].find((index) => index !== face)!;
    const base = [0, 1, 2, 3].filter((index) => index !== face && index !== apex);
    // Wind the triangle so it faces outwards (counter-clockwise seen from outside).
    let [left, right] = base;
    const cross = new THREE.Vector3().subVectors(corners[left], corners[apex]).cross(new THREE.Vector3().subVectors(corners[right], corners[apex]));
    if (cross.dot(normal) < 0) [left, right] = [right, left];
    for (const corner of [apex, left, right]) positions.push(corners[corner].x, corners[corner].y, corners[corner].z);
    uvs.push(0.5, 0.95, 0.03, 0.12, 0.97, 0.12);
    geometry.addGroup(face * 3, 3, face);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return { geometry, normals };
}

/** Rotation that turns the pair (a1, b1) onto (a2, b2). Both pairs are at the same angle. */
function frameMatrix(a1: THREE.Vector3, b1: THREE.Vector3, a2: THREE.Vector3, b2: THREE.Vector3): THREE.Matrix4 {
  const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
    const x = a.clone().normalize();
    const z = new THREE.Vector3().crossVectors(x, b).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const from = basis(a1, b1);
  return basis(a2, b2).multiply(from.transpose());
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
  // Gold inner border along the triangle (uv apex 0.5,0.95 and base 0.03/0.97,0.12; canvas y is flipped).
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.1);
  ctx.lineTo(size * 0.12, size * 0.83);
  ctx.lineTo(size * 0.88, size * 0.83);
  ctx.closePath();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#b8892f';
  ctx.stroke();

  const cx = size * 0.5;
  const cy = size * 0.6;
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
    ctx.fillStyle = '#ffe08a';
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

function shadowTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}
