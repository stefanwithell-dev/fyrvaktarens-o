import * as THREE from 'three';
import { IsletStation, ResearchAct } from '../game/duel.models';
import { BuildingType, DamageSource, IslandTile } from '../game/game.models';

/** Lights of one building that are on at night only while the building is still working. */
export interface NightGlow {
  key: number;
  level: number;
  materials: { material: THREE.MeshStandardMaterial; day: number; night: number; off: number }[];
  spills: { material: THREE.MeshBasicMaterial; opacity: number }[];
  lights: { light: THREE.PointLight; night: number }[];
}

export interface SceneModelAnimations {
  lighthouseBeams: THREE.Group[];
  windmillRotors: THREE.Group[];
  cropStalks: { mesh: THREE.Mesh; phase: number }[];
  harborBoats: { group: THREE.Group; baseY: number; phase: number }[];
  /** Ships sailing a loop out from a harbour pier and back. Positions are in the harbour's local frame. */
  harborVoyages: { ship: THREE.Group; dockX: number; dockZ: number; reachX: number; reachZ: number; baseY: number; phase: number }[];
  alchemyRings: THREE.Group[];
  shieldDomes: THREE.Group[];
  alchemyCrystals: { mesh: THREE.Mesh; baseY: number; phase: number }[];
  emberGlows: { material: THREE.MeshStandardMaterial; baseIntensity: number; phase: number }[];
  nightEmissives: { material: THREE.MeshStandardMaterial; dayIntensity: number; nightIntensity: number }[];
  nightLights: { light: THREE.PointLight; nightIntensity: number }[];
  nightGlows: NightGlow[];
  smokePuffs: { sprite: THREE.Sprite; baseX: number; baseY: number; baseZ: number; phase: number; spread: number; height: number; maxOpacity: number; nightOnly: boolean; glowKey?: number }[];
  pennants: { mesh: THREE.Mesh; phase: number }[];
  /** Warning signs over damaged buildings. */
  damageSigns: { sprite: THREE.Sprite; baseY: number; phase: number }[];
}

export function createModelAnimations(): SceneModelAnimations {
  return {
    lighthouseBeams: [],
    windmillRotors: [],
    cropStalks: [],
    harborBoats: [],
    harborVoyages: [],
    alchemyRings: [],
    shieldDomes: [],
    alchemyCrystals: [],
    emberGlows: [],
    nightEmissives: [],
    nightLights: [],
    nightGlows: [],
    smokePuffs: [],
    pennants: [],
    damageSigns: [],
  };
}

let cachedSmokeTexture: THREE.Texture | null = null;
let cachedGlowTexture: THREE.Texture | null = null;

export function getSmokeTexture(): THREE.Texture | null {
  if (cachedSmokeTexture) return cachedSmokeTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const puffs = [
    { x: 64, y: 64, r: 54, a: 0.45 },
    { x: 52, y: 58, r: 38, a: 0.35 },
    { x: 76, y: 68, r: 36, a: 0.3 },
    { x: 62, y: 48, r: 32, a: 0.25 },
  ];
  for (const puff of puffs) {
    const grad = ctx.createRadialGradient(puff.x, puff.y, 2, puff.x, puff.y, puff.r);
    grad.addColorStop(0, `rgba(240, 245, 250, ${puff.a})`);
    grad.addColorStop(0.45, `rgba(225, 234, 244, ${puff.a * 0.55})`);
    grad.addColorStop(1, 'rgba(225, 234, 244, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  cachedSmokeTexture = texture;
  return texture;
}

/** Soft warm falloff used for light spilling onto the ground and halos around windows. */
function getGlowTexture(): THREE.Texture | null {
  if (cachedGlowTexture) return cachedGlowTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  cachedGlowTexture = new THREE.CanvasTexture(canvas);
  return cachedGlowTexture;
}

function addChimneySmoke(
  group: THREE.Group,
  animations: SceneModelAnimations,
  x: number,
  y: number,
  z: number,
  count = 14,
  height = 0.95,
  spread = 0.14,
  maxOpacity = 0.55,
  nightOnly = true,
  glowKey?: number,
  color = 0xeaf0f6,
): void {
  const smokeTex = getSmokeTexture();
  for (let i = 0; i < count; i += 1) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex ?? undefined,
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      rotation: (i * 1.1) % (Math.PI * 2),
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(0.14, 0.16, 1);
    sprite.visible = false;
    group.add(sprite);
    animations.smokePuffs.push({ sprite, baseX: x, baseY: y, baseZ: z, phase: i / count, spread, height, maxOpacity, nightOnly, glowKey });
  }
}

function makeMat(
  color: number,
  roughness = 0.82,
  metalness = 0.05,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true, ...extra });
}

function place(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/** A triangular prism lying along X: gables at both ends, peak at height h. */
function prism(width: number, depth: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-depth / 2, 0);
  shape.lineTo(depth / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-width / 2, 0, 0);
  return geo;
}

/** Walls, gable ends and a two-slab pitched roof with overhang. Returns the wall top height. */
function gabledHouse(
  parent: THREE.Object3D,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  roofH: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  base = 0,
  rotY = 0,
): THREE.Group {
  const house = new THREE.Group();
  house.position.set(x, base, z);
  house.rotation.y = rotY;
  place(house, new THREE.BoxGeometry(w, h, d), wallMat, 0, h / 2, 0);
  place(house, prism(w, d, roofH), wallMat, 0, h, 0);
  const over = 0.05;
  const slope = Math.atan2(roofH, d / 2);
  const slabLen = Math.hypot(d / 2 + over, roofH + over * Math.tan(slope));
  [-1, 1].forEach((side) => {
    const slab = place(house, new THREE.BoxGeometry(w + over * 2, 0.035, slabLen), roofMat, 0, 0, 0);
    slab.rotation.x = side * slope;
    slab.position.set(0, h + roofH / 2 + 0.012, side * (d / 4 + 0.004));
  });
  place(house, new THREE.BoxGeometry(w + over * 2 + 0.01, 0.035, 0.05), roofMat, 0, h + roofH + 0.014, 0);
  parent.add(house);
  return house;
}

/** Two snowballs, a carrot and a hat. */
function addSnowman(group: THREE.Group, x: number, z: number, turn: number): void {
  const snowman = new THREE.Group();
  const snow = makeMat(0xf1f7fb, 0.8, 0);
  const coal = makeMat(0x2b3038, 0.8, 0);
  place(snowman, new THREE.IcosahedronGeometry(0.13, 1), snow, 0, 0.11, 0);
  place(snowman, new THREE.IcosahedronGeometry(0.085, 1), snow, 0, 0.28, 0);
  place(snowman, new THREE.ConeGeometry(0.018, 0.09, 5), makeMat(0xe8792b, 0.7, 0), 0, 0.28, 0.115, false).rotation.x = Math.PI / 2;
  [-0.03, 0.03].forEach((eye) => place(snowman, new THREE.IcosahedronGeometry(0.012, 0), coal, eye, 0.31, 0.076, false));
  place(snowman, new THREE.TorusGeometry(0.07, 0.02, 5, 10), makeMat(0xc0392b, 0.8, 0), 0, 0.205, 0).rotation.x = Math.PI / 2;
  place(snowman, new THREE.CylinderGeometry(0.085, 0.085, 0.014, 9), coal, 0, 0.355, 0);
  place(snowman, new THREE.CylinderGeometry(0.052, 0.056, 0.08, 9), coal, 0, 0.4, 0);
  snowman.position.set(x, 0, z);
  snowman.rotation.y = turn;
  group.add(snowman);
}

export function buildTerrainProps(tile: IslandTile, winter = false): THREE.Group | null {
  if (tile.building) return null;
  const seed = (tile.row * 13 + tile.column * 7) % 11;

  if (tile.terrain === 'forest') {
    const group = new THREE.Group();
    const trunkMat = makeMat(0x6d4b32, 0.92, 0.02);
    const birchMat = makeMat(0xeeeae0, 0.8, 0.02);
    const pineColors = [0x215840, 0x29684b, 0x1c4b36];
    const birchLeaf = makeMat(winter ? 0x8fa397 : 0x5f9e4a, 0.86, 0.02, { userData: { branches: true } });
    const offsets = [
      { x: -0.22, z: -0.18, s: 1.02 },
      { x: 0.21, z: -0.12, s: 0.84 },
      { x: 0.02, z: 0.22, s: 0.94 },
      { x: -0.26, z: 0.24, s: 0.62 },
    ];
    offsets.forEach((tree, idx) => {
      const treeGroup = new THREE.Group();
      if ((idx + seed) % 4 === 3) {
        // A low-poly birch for variety.
        place(treeGroup, new THREE.CylinderGeometry(0.025, 0.035, 0.42, 5), birchMat, 0, 0.21, 0);
        const crown = place(treeGroup, new THREE.IcosahedronGeometry(0.17, 0), birchLeaf, 0, 0.5, 0);
        crown.scale.set(1, 1.25, 1);
      } else {
        const leafMat = makeMat(pineColors[(idx + seed) % pineColors.length], 0.88, 0.02, { userData: { branches: true } });
        place(treeGroup, new THREE.CylinderGeometry(0.032, 0.048, 0.26, 5), trunkMat, 0, 0.13, 0);
        place(treeGroup, new THREE.ConeGeometry(0.21, 0.36, 6), leafMat, 0, 0.36, 0);
        place(treeGroup, new THREE.ConeGeometry(0.16, 0.32, 6), leafMat, 0, 0.54, 0);
        place(treeGroup, new THREE.ConeGeometry(0.105, 0.24, 6), leafMat, 0, 0.7, 0);
      }
      treeGroup.scale.setScalar(tree.s);
      treeGroup.position.set(tree.x, 0, tree.z);
      treeGroup.rotation.y = (seed + idx) * 0.8;
      group.add(treeGroup);
    });
    return group;
  }

  if (tile.terrain === 'mountain') {
    const group = new THREE.Group();
    const rockDark = makeMat(0x697684, 0.94, 0.04);
    const rockMid = makeMat(0x7e8c99, 0.92, 0.04);
    const snowCap = makeMat(0xeaf0ef, 0.78, 0.02);

    const mainPeak = place(group, new THREE.ConeGeometry(0.32, 0.56, 6), rockMid, -0.05, 0.28, -0.04);
    mainPeak.rotation.y = seed * 0.5;
    const cap = place(group, new THREE.ConeGeometry(0.125, 0.21, 6), snowCap, -0.05, 0.46, -0.04);
    cap.rotation.y = seed * 0.5;

    const sidePeak = place(group, new THREE.ConeGeometry(0.22, 0.36, 5), rockDark, 0.22, 0.18, 0.14);
    sidePeak.rotation.y = seed * 0.9;
    place(group, new THREE.DodecahedronGeometry(0.13, 0), rockDark, -0.24, 0.09, 0.2);
    return group;
  }

  if (tile.terrain === 'iron_vein') {
    const group = new THREE.Group();
    const rock = makeMat(0x6d6963, 0.93, 0.05);
    const ore = makeMat(0xc8743c, 0.34, 0.78, { emissive: 0x3b1b08, emissiveIntensity: 0.25 });

    const ridge = place(group, new THREE.DodecahedronGeometry(0.26, 0), rock, -0.04, 0.16, -0.02);
    ridge.scale.set(1.2, 0.85, 1.0);
    const smallRock = place(group, new THREE.DodecahedronGeometry(0.15, 0), rock, 0.22, 0.09, 0.15);
    smallRock.rotation.set(0.4, seed, 0.2);

    place(group, new THREE.OctahedronGeometry(0.09, 0), ore, 0.06, 0.24, 0.14);
    place(group, new THREE.OctahedronGeometry(0.075, 0), ore, -0.17, 0.19, 0.1);
    place(group, new THREE.OctahedronGeometry(0.065, 0), ore, 0.14, 0.14, -0.18);
    return group;
  }

  if (tile.terrain === 'fertile') {
    const group = new THREE.Group();
    const tuftMat = makeMat(0xb6953b, 0.9, 0.0);
    const flowerMat = makeMat(0xf2dc7c, 0.72, 0.0);
    const furrowMat = makeMat(0xb98f3e, 0.95, 0.0);
    for (let r = -1; r <= 1; r += 1) {
      place(group, new THREE.BoxGeometry(0.78, 0.025, 0.07), furrowMat, 0, 0.012, r * 0.26, false);
    }
    const spots = [[-0.22, -0.13], [0.18, -0.13], [-0.14, 0.13], [0.24, 0.13]];
    spots.forEach(([x, z], idx) => {
      place(group, new THREE.ConeGeometry(0.05, 0.1, 5), tuftMat, x, 0.05, z, false);
      if (!winter && (idx + seed) % 2 === 0) place(group, new THREE.IcosahedronGeometry(0.03, 0), flowerMat, x, 0.1, z, false);
    });
    return group;
  }

  if (tile.terrain === 'meadow') {
    const group = new THREE.Group();
    const grass = makeMat(0x4ea866, 0.9, 0.0);
    const grassLight = makeMat(0x74c47f, 0.9, 0.0);
    const petals = [0xf7f2e4, 0xf2c94c, 0xd77fb0, 0x8fb7ea];
    const spots = [[-0.3, -0.22], [0.12, -0.3], [0.32, 0.05], [-0.08, 0.1], [-0.28, 0.3], [0.2, 0.32]];
    spots.forEach(([x, z], idx) => {
      if ((idx + seed) % 3 === 0) return;
      const tuft = place(group, new THREE.ConeGeometry(0.045, 0.1, 4), idx % 2 ? grass : grassLight, x, 0.05, z, false);
      tuft.rotation.y = idx + seed;
      if (!winter && (idx + seed) % 2 === 0) {
        place(group, new THREE.IcosahedronGeometry(0.026, 0), makeMat(petals[(idx + seed) % petals.length], 0.7, 0), x + 0.05, 0.05, z + 0.03, false);
      }
    });
    if (winter && seed % 5 === 2) addSnowman(group, 0.1, 0.08, seed * 0.7);
    if (seed % 4 === 0) place(group, new THREE.DodecahedronGeometry(0.07, 0), makeMat(0x8d969c, 0.95, 0.03), 0.28, 0.04, -0.28);
    return group;
  }

  if (tile.terrain === 'coast') {
    const group = new THREE.Group();
    const pebble = makeMat(0x9aa3a8, 0.9, 0.03);
    const pebbleDark = makeMat(0x6f7a80, 0.92, 0.03);
    const shell = makeMat(0xf4e6d4, 0.6, 0.0);
    const drift = makeMat(0x9c7a58, 0.95, 0.0);
    const pool = makeMat(winter ? 0xcfe8f3 : 0x4aa5b2, 0.2, 0.1);
    const stones: [number, number, number][] = [[-0.3, 0.26, 0.06], [-0.18, 0.32, 0.045], [0.3, -0.24, 0.05], [0.2, 0.3, 0.04]];
    stones.forEach(([x, z, r], idx) => {
      const stoneMesh = place(group, new THREE.DodecahedronGeometry(r, 0), idx % 2 ? pebble : pebbleDark, x, r * 0.6, z);
      stoneMesh.scale.y = 0.6;
    });
    place(group, new THREE.ConeGeometry(0.028, 0.03, 5), shell, 0.04 + (seed % 3) * 0.08, 0.015, -0.1, false);
    if (seed % 2 === 0) {
      const log = place(group, new THREE.CylinderGeometry(0.025, 0.03, 0.34, 5), drift, -0.08, 0.025, -0.28);
      log.rotation.set(Math.PI / 2, 0, 0.7);
    } else {
      const tide = place(group, new THREE.CylinderGeometry(0.14, 0.14, 0.012, 7), pool, 0.12, 0.006, 0.12, false);
      tide.scale.z = 0.7;
    }
    return group;
  }

  return null;
}

/** Flag and pennant colour of each seat: green for the human, then terracotta, blue and violet for the CPUs. */
export const SEAT_COLORS: Record<string, number> = { player: 0x2f9c74, cpu: 0xd0613b, cpu2: 0x3f7fc0, cpu3: 0x8e5bb5 };

function seatColor(owner: string | null | undefined): number {
  return SEAT_COLORS[owner ?? 'player'] ?? SEAT_COLORS['player'];
}

/** Turn (around y) that points a harbour's local +z at its nearest water: the canal first, then the open sea. */
export function harborWaterAngle(row: number, column: number): number {
  if (column === 3) return Math.PI / 2;
  if (column === 6) return -Math.PI / 2;
  if (row === 0) return Math.PI;
  if (row === 9) return 0;
  if (column === 0) return -Math.PI / 2;
  if (column === 9) return Math.PI / 2;
  return 0;
}

function harborToOuter(x: number, z: number, angle: number): { x: number; z: number } {
  return { x: x * Math.cos(angle) + z * Math.sin(angle), z: -x * Math.sin(angle) + z * Math.cos(angle) };
}

/** How a model sits on boards other than the duel board, where it cannot be told from the column alone. */
export interface ModelPlacement {
  /** Harbour: turn that points the pier at the water, and whether that water is the canal. */
  waterAngle?: number;
  canalSide?: boolean;
  /** Bridge: turn that points the deck's +x along the span. */
  bridgeAngle?: number;
  /** Lighthouse: how far its keeper has come in the research chain. */
  act?: ResearchAct;
  /** Harbour: bombs its net can still catch. */
  net?: number;
  /** Mirror shield: beams it can still stop. */
  charges?: number;
  /** Lighthouse: hearts left, hearts at most and those the doomsday weather took. Left out until anyone can shoot. */
  hearts?: { left: number; most: number; gone: number };
}

/**
 * The machines an upgraded building gets on top of its first shape, so a sawmill never looks like a
 * woodcutter's hut. Level 2 adds the new trade, level 3 makes it industry.
 */
function addEvolution(
  group: THREE.Group,
  type: BuildingType,
  level: number,
  animations: SceneModelAnimations,
  key: number,
  angle: number,
): void {
  const iron = makeMat(0x3a4046, 0.34, 0.82);
  const steel = makeMat(0xc4d4ea, 0.35, 0.3);
  const brass = makeMat(0xe0ae48, 0.35, 0.4);
  const brick = makeMat(0x9c4a38, 0.88, 0.04);
  const plank = makeMat(0xe6b777, 0.82, 0.03);
  const darkWood = makeMat(0x5a3a22, 0.9, 0.04);
  const industrial = level >= 3;
  const shine = (color: number, emissive: number, strength: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    makeMat(color, 0.2, 0.1, { emissive, emissiveIntensity: strength, ...extra });
  /** A brick smokestack with a dark rim that smokes while the building works. */
  const stack = (x: number, z: number, height: number, radius = 0.055, material: THREE.Material = brick) => {
    place(group, new THREE.CylinderGeometry(radius * 0.8, radius, height, 8), material, x, height / 2, z);
    place(group, new THREE.CylinderGeometry(radius, radius, 0.04, 8), iron, x, height, z);
    addChimneySmoke(group, animations, x, height + 0.04, z, 10, 0.8, 0.13, 0.44, false, key);
  };
  const ball = (radius: number, material: THREE.Material, x: number, y: number, z: number) =>
    place(group, new THREE.SphereGeometry(radius, 12, 8), material, x, y, z);

  switch (type) {
    case 'cottage': {
      // The keeper starts tinkering: a telescope on the roof, then an antenna that hums.
      const tube = place(group, new THREE.CylinderGeometry(0.035, 0.05, 0.3, 8), brass, -0.2, 0.74, 0.08);
      tube.rotation.set(0.9, 0, 0.3);
      place(group, new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), iron, -0.2, 0.64, 0.02);
      if (industrial) {
        place(group, new THREE.CylinderGeometry(0.01, 0.014, 0.5, 5), iron, -0.02, 0.86, 0);
        [0.92, 1, 1.08].forEach((y, index) => place(group, new THREE.TorusGeometry(0.07 - index * 0.016, 0.009, 5, 12), brass, -0.02, y, 0).rotateX(Math.PI / 2));
        ball(0.035, shine(0xa7f3ff, 0x4ddcff, 1.6), -0.02, 1.13, 0);
      }
      break;
    }
    case 'woodcutter': {
      // Sawmill: a great blade in a frame, and boards where the logs lay.
      const blade = new THREE.Group();
      place(blade, new THREE.CylinderGeometry(0.2, 0.2, 0.016, 20), steel, 0, 0, 0).rotation.x = Math.PI / 2;
      for (let tooth = 0; tooth < 14; tooth += 1) {
        const a = (tooth / 14) * Math.PI * 2;
        place(blade, new THREE.ConeGeometry(0.026, 0.05, 3), steel, Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0, false).rotation.z = a - Math.PI / 2;
      }
      place(blade, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 8), brass, 0, 0, 0).rotation.x = Math.PI / 2;
      blade.position.set(0.27, 0.36, 0.06);
      group.add(blade);
      animations.windmillRotors.push(blade);
      place(group, new THREE.BoxGeometry(0.44, 0.05, 0.1), darkWood, 0.24, 0.2, 0.06);
      for (let layer = 0; layer < 4; layer += 1) place(group, new THREE.BoxGeometry(0.32, 0.028, 0.13), plank, -0.08, 0.03 + layer * 0.034, 0.36);
      if (industrial) {
        const boiler = place(group, new THREE.CylinderGeometry(0.11, 0.11, 0.3, 10), brass, 0.3, 0.16, -0.24);
        boiler.rotation.z = Math.PI / 2;
        stack(0.4, -0.24, 0.92);
      }
      break;
    }
    case 'quarry': {
      // Glassworks: a glowing kiln and tall blue panes. Then great crystals.
      const glass = shine(0x9fe3f5, 0x2f9cc4, 0.55, { transparent: true, opacity: 0.86 });
      place(group, new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), brick, 0.24, 0.05, 0.28);
      place(group, new THREE.BoxGeometry(0.1, 0.08, 0.05), shine(0xff9a3c, 0xff6a12, 1.6), 0.24, 0.1, 0.43, false, false);
      stack(0.33, 0.2, 0.5, 0.045);
      [-0.32, -0.16, 0].forEach((x, index) => {
        place(group, new THREE.BoxGeometry(0.13, 0.34 + index * 0.07, 0.025), glass, x, 0.3 + index * 0.035, 0.38).rotation.x = -0.12;
      });
      if (industrial) {
        [[0.02, 0.86, -0.28, 0.17], [-0.22, 0.82, -0.3, 0.12], [0.23, 0.6, -0.26, 0.12]].forEach(([x, y, z, r]) => {
          place(group, new THREE.OctahedronGeometry(r, 0), glass, x, y, z).scale.set(0.7, 1.7, 0.7);
        });
      }
      break;
    }
    case 'iron_mine': {
      // A pit head: the winding tower with its wheel. Then a crusher with a stack.
      [-0.14, 0.14].forEach((x) => { place(group, new THREE.BoxGeometry(0.035, 0.7, 0.035), darkWood, x, 0.72, -0.14).rotation.z = x * 0.9; });
      place(group, new THREE.BoxGeometry(0.26, 0.035, 0.05), darkWood, 0, 0.82, -0.14);
      const wheel = new THREE.Group();
      place(wheel, new THREE.TorusGeometry(0.13, 0.018, 6, 16), iron, 0, 0, 0);
      [0, 1, 2].forEach((spoke) => { place(wheel, new THREE.BoxGeometry(0.26, 0.016, 0.016), iron, 0, 0, 0, false).rotation.z = (spoke * Math.PI) / 3; });
      wheel.position.set(0, 1.08, -0.14);
      group.add(wheel);
      animations.windmillRotors.push(wheel);
      if (industrial) {
        place(group, new THREE.BoxGeometry(0.24, 0.36, 0.24), brick, -0.32, 0.18, 0.28);
        place(group, new THREE.CylinderGeometry(0.17, 0.08, 0.14, 4), iron, -0.32, 0.43, 0.28).rotation.y = Math.PI / 4;
        stack(0.36, -0.34, 0.95);
      }
      break;
    }
    case 'wheat_farm': {
      // Silos, and a threshing machine on the biggest farm.
      const silo = (x: number, z: number, height: number) => {
        place(group, new THREE.CylinderGeometry(0.1, 0.1, height, 12), steel, x, height / 2 + 0.04, z);
        place(group, new THREE.ConeGeometry(0.12, 0.12, 12), brick, x, height + 0.1, z);
        place(group, new THREE.CylinderGeometry(0.104, 0.104, 0.025, 12), iron, x, height * 0.6, z, false);
      };
      silo(0.34, -0.31, 0.56);
      if (industrial) {
        silo(0.13, -0.36, 0.72);
        place(group, new THREE.BoxGeometry(0.26, 0.18, 0.18), brick, -0.12, 0.18, 0.34);
        place(group, new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10), iron, -0.18, 0.1, 0.44).rotation.x = Math.PI / 2;
        place(group, new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10), iron, -0.04, 0.1, 0.44).rotation.x = Math.PI / 2;
        stack(-0.2, 0.32, 0.46, 0.032, iron);
      }
      break;
    }
    case 'windmill': {
      // A flour store, then a dynamo with a crackling ball on a coil.
      place(group, new THREE.BoxGeometry(0.24, 0.22, 0.24), brick, 0.32, 0.11, 0.14);
      place(group, prism(0.26, 0.28, 0.13), darkWood, 0.32, 0.22, 0.14);
      place(group, new THREE.TorusGeometry(0.235, 0.02, 6, 16), brass, 0, 0.34, 0).rotation.x = Math.PI / 2;
      if (industrial) {
        [0.06, 0.12, 0.18, 0.24, 0.3].forEach((y) => { place(group, new THREE.TorusGeometry(0.09, 0.02, 6, 14), makeMat(0xc56a35, 0.4, 0.6), -0.34, y, -0.22).rotation.x = Math.PI / 2; });
        place(group, new THREE.CylinderGeometry(0.03, 0.05, 0.6, 8), iron, -0.34, 0.3, -0.22);
        ball(0.09, shine(0xbdf4ff, 0x4ddcff, 1.7), -0.34, 0.66, -0.22);
      }
      break;
    }
    case 'bakery': {
      // Steam ovens with brass pipes, then a belt of loaves past two stacks.
      const pipe = place(group, new THREE.TorusGeometry(0.13, 0.026, 7, 14, Math.PI), brass, 0.14, 0.42, 0.04);
      pipe.rotation.y = 0.2;
      place(group, new THREE.CylinderGeometry(0.09, 0.09, 0.26, 10), brass, 0.36, 0.13, 0.2);
      ball(0.09, brass, 0.36, 0.26, 0.2);
      if (industrial) {
        stack(-0.34, -0.3, 1.02, 0.06);
        stack(-0.16, -0.34, 0.9, 0.055);
        place(group, new THREE.BoxGeometry(0.62, 0.05, 0.14), iron, 0.02, 0.2, 0.41);
        const loafMat = makeMat(0xd58a3b, 0.65, 0.02);
        [-0.22, -0.07, 0.08, 0.23].forEach((x) => { place(group, new THREE.DodecahedronGeometry(0.052, 0), loafMat, x, 0.255, 0.41).scale.set(1.2, 0.75, 0.9); });
      }
      break;
    }
    case 'smithy': {
      // Foundry: a crucible of molten steel under a tall stack. Then a blast furnace.
      const molten = shine(0xffc24a, 0xff7a12, 2);
      place(group, new THREE.CylinderGeometry(0.12, 0.085, 0.17, 10), iron, 0.22, 0.44, -0.12);
      place(group, new THREE.CylinderGeometry(0.1, 0.1, 0.02, 10), molten, 0.22, 0.53, -0.12, false, false);
      [0.07, 0.37].forEach((x) => place(group, new THREE.BoxGeometry(0.03, 0.52, 0.03), iron, x, 0.26, -0.12));
      place(group, new THREE.BoxGeometry(0.022, 0.3, 0.022), molten, 0.22, 0.2, -0.02, false, false);
      [0, 1, 2].forEach((bar) => place(group, new THREE.BoxGeometry(0.28, 0.035, 0.05), steel, -0.02 + bar * 0.02, 0.03 + bar * 0.036, 0.41));
      stack(-0.36, -0.36, 0.95, 0.06);
      if (industrial) {
        place(group, new THREE.CylinderGeometry(0.12, 0.18, 0.72, 10), iron, 0.3, 0.36, -0.34);
        [0.22, 0.44].forEach((y) => place(group, new THREE.CylinderGeometry(0.165 - y * 0.05, 0.168 - y * 0.05, 0.035, 10), molten, 0.3, y, -0.34, false, false));
        place(group, new THREE.CylinderGeometry(0.15, 0.1, 0.12, 10), brick, 0.3, 0.76, -0.34);
        addChimneySmoke(group, animations, 0.3, 0.86, -0.34, 12, 1, 0.16, 0.5, false, key);
      }
      break;
    }
    case 'harbor': {
      // Bigger cranes and stacked cargo, turned the same way as the pier.
      const quay = new THREE.Group();
      quay.rotation.y = angle;
      group.add(quay);
      [[0xb5523c, -0.4, 0.17, 0.12], [0x3f6f8c, -0.4, 0.29, 0.12], [0xd9a742, -0.22, 0.17, 0.14]].forEach(([color, x, y, z]) => {
        place(quay, new THREE.BoxGeometry(0.16, 0.11, 0.22), makeMat(color, 0.7, 0.1), x, y - 0.08, z);
      });
      const crane = (x: number, height: number, material: THREE.Material) => {
        [-0.06, 0.06].forEach((offset) => place(quay, new THREE.BoxGeometry(0.025, height, 0.025), material, x + offset, height / 2, 0.38));
        place(quay, new THREE.BoxGeometry(0.16, 0.09, 0.12), material, x, height, 0.38);
        place(quay, new THREE.BoxGeometry(0.035, 0.035, 0.62), material, x, height + 0.07, 0.56);
      };
      crane(-0.12, 0.62, makeMat(0xd9a742, 0.6, 0.3));
      if (industrial) crane(0.14, 0.88, makeMat(0xb5523c, 0.6, 0.3));
      break;
    }
    case 'library': {
      // Academy: a copper dome. University: an observatory with its telescope out.
      const copper = makeMat(0x4b8d83, 0.4, 0.65);
      [-0.24, 0.24].forEach((x) => {
        place(group, new THREE.CylinderGeometry(0.1, 0.11, 0.6, 8), makeMat(0xf1ead8, 0.82, 0.02), x, 0.37, 0.16);
        place(group, new THREE.SphereGeometry(0.115, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), copper, x, 0.67, 0.16);
        place(group, new THREE.ConeGeometry(0.02, 0.1, 5), brass, x, 0.83, 0.16);
      });
      if (industrial) {
        place(group, new THREE.CylinderGeometry(0.2, 0.2, 0.16, 12), makeMat(0xf1ead8, 0.82, 0.02), 0, 0.84, -0.05);
        place(group, new THREE.SphereGeometry(0.21, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), copper, 0, 0.92, -0.05);
        const scope = place(group, new THREE.CylinderGeometry(0.045, 0.065, 0.42, 10), brass, 0.02, 1.12, 0.12);
        scope.rotation.x = 0.8;
      }
      break;
    }
    case 'alchemy_tower': {
      // Laboratory: tanks of glowing green. The mad one adds coils that spit light.
      const slime = shine(0x8dff4d, 0x3fc41a, 1.1, { transparent: true, opacity: 0.88 });
      const tank = (x: number, z: number, height: number) => {
        place(group, new THREE.CylinderGeometry(0.1, 0.1, height, 12), slime, x, height / 2 + 0.05, z, false);
        place(group, new THREE.CylinderGeometry(0.115, 0.125, 0.06, 12), iron, x, 0.03, z);
        place(group, new THREE.SphereGeometry(0.112, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), brass, x, height + 0.05, z);
      };
      tank(-0.32, 0.24, 0.4);
      const tube = place(group, new THREE.TorusGeometry(0.15, 0.02, 7, 14, Math.PI), brass, -0.25, 0.5, 0.17);
      tube.rotation.y = 0.7;
      if (industrial) {
        tank(0.36, -0.12, 0.56);
        [[-0.32, -0.12], [0.1, -0.38]].forEach(([x, z]) => {
          place(group, new THREE.CylinderGeometry(0.03, 0.06, 0.74, 8), iron, x, 0.37, z);
          [0.3, 0.4, 0.5, 0.6].forEach((y) => { place(group, new THREE.TorusGeometry(0.075, 0.016, 6, 14), makeMat(0xc56a35, 0.4, 0.6), x, y, z).rotation.x = Math.PI / 2; });
          ball(0.08, shine(0xf0c9ff, 0xb145ff, 1.8), x, 0.8, z);
        });
      }
      break;
    }
  }
}

/** The lighthouse follows its keeper: brass and copper for the inventor, coils and a green lens for the mad scientist. */
function addAct(group: THREE.Group, level: number, act: ResearchAct, animations: SceneModelAnimations, key: number): void {
  if (act < 2) return;
  const towerH = 1.06 + level * 0.06;
  const deckY = 0.14 + towerH;
  const lanternY = deckY + 0.15;
  const brass = makeMat(0xe0ae48, 0.35, 0.45);
  const copper = makeMat(0xc9713c, 0.4, 0.45);
  const iron = makeMat(0x3a4046, 0.34, 0.82);
  const radiusAt = (y: number) => 0.29 - 0.12 * (y - 0.14) / towerH;
  const ball = (radius: number, material: THREE.Material, x: number, y: number, z: number) =>
    place(group, new THREE.SphereGeometry(radius, 12, 8), material, x, y, z);

  // A fat copper pipe climbs the tower from a boiler at its foot.
  const boiler = place(group, new THREE.CylinderGeometry(0.13, 0.13, 0.3, 12), copper, 0.36, 0.2, 0.2);
  boiler.rotation.z = 0.06;
  ball(0.13, copper, 0.35, 0.35, 0.2);
  place(group, new THREE.TorusGeometry(0.135, 0.018, 6, 14), brass, 0.36, 0.2, 0.2).rotateX(Math.PI / 2);
  const climb = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, step) => {
    const y = 0.4 + step / 8 * (deckY - 0.45);
    const angle = 0.9 + step * 0.42;
    const reach = radiusAt(y) + (step ? 0.035 : 0.12);
    return new THREE.Vector3(Math.sin(angle) * reach, y, Math.cos(angle) * reach);
  }));
  place(group, new THREE.TubeGeometry(climb, 40, 0.026, 7), brass, 0, 0, 0);
  // A gear on the wall and a crooked antenna on the roof.
  const gear = new THREE.Group();
  gear.position.set(-0.2, 0.72, 0.19);
  gear.rotation.y = -0.8;
  place(gear, new THREE.TorusGeometry(0.11, 0.03, 6, 16), brass, 0, 0, 0);
  for (let tooth = 0; tooth < 8; tooth += 1) {
    const angle = tooth / 8 * Math.PI * 2;
    place(gear, new THREE.BoxGeometry(0.045, 0.045, 0.045), brass, Math.cos(angle) * 0.145, Math.sin(angle) * 0.145, 0).rotation.z = angle;
  }
  group.add(gear);
  animations.windmillRotors.push(gear);
  place(group, new THREE.CylinderGeometry(0.01, 0.014, 0.36, 5), iron, 0.09, lanternY + 0.36, 0).rotation.z = -0.35;
  ball(0.035, makeMat(0xffc46b, 0.2, 0.1, { emissive: 0xff9a2e, emissiveIntensity: 1.3 }), 0.15, lanternY + 0.53, 0);

  if (act < 3) return;
  const slime = makeMat(0x8dff4d, 0.2, 0.1, { emissive: 0x4be01a, emissiveIntensity: 1.6 });
  const violet = makeMat(0x7a3fa0, 0.5, 0.15);
  // Two Tesla coils hold the lantern between them.
  for (const side of [-1, 1]) {
    place(group, new THREE.CylinderGeometry(0.03, 0.045, 0.42, 8), iron, side * 0.25, deckY + 0.25, 0);
    for (let turn = 0; turn < 4; turn += 1) place(group, new THREE.TorusGeometry(0.062 - turn * 0.007, 0.014, 6, 14), copper, side * 0.25, deckY + 0.13 + turn * 0.085, 0).rotateX(Math.PI / 2);
    const knob = ball(0.075, violet, side * 0.25, deckY + 0.51, 0);
    animations.alchemyCrystals.push({ mesh: knob, baseY: deckY + 0.51, phase: side });
  }
  // The great lens, a ring that turns around the lantern, and vats of something green.
  const ring = new THREE.Group();
  ring.position.y = lanternY;
  place(ring, new THREE.TorusGeometry(0.23, 0.02, 6, 24), slime, 0, 0, 0);
  group.add(ring);
  animations.alchemyRings.push(ring);
  place(group, new THREE.ConeGeometry(0.23, 0.24, 10), violet, 0, lanternY + 0.2, 0);
  ball(0.06, slime, 0, lanternY + 0.36, 0);
  for (const [x, z, size] of [[-0.36, 0.24, 0.1], [-0.4, 0, 0.075]]) {
    place(group, new THREE.CylinderGeometry(size, size, 0.05, 10), iron, x, 0.03, z);
    ball(size, slime, x, 0.05 + size, z);
    place(group, new THREE.CylinderGeometry(size * 0.3, size * 0.3, size, 8), iron, x, 0.05 + size * 2.2, z);
  }
  addChimneySmoke(group, animations, 0.36, 0.5, 0.2, 8, 0.7, 0.12, 0.4, false, key);
}

/** What stands on a canal islet. A station that has done its work this dygn goes dark. */
export function buildStationModel(station: IsletStation, ready: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'station';
  const iron = makeMat(0x3a4046, 0.34, 0.6);
  const brass = makeMat(0xe0ae48, 0.35, 0.45);
  const wood = makeMat(0xb68553, 0.82, 0.03);
  if (station === 'salvage') {
    // A crane with a magnet, a crate of finds and a barrel bobbing beside the rock.
    place(group, new THREE.BoxGeometry(0.2, 0.14, 0.16), wood, -0.14, 0.23, -0.12);
    place(group, new THREE.CylinderGeometry(0.03, 0.045, 0.5, 6), iron, -0.1, 0.4, 0.12);
    place(group, new THREE.BoxGeometry(0.52, 0.045, 0.045), brass, -0.27, 0.64, 0.18).rotation.y = 0.5;
    place(group, new THREE.CylinderGeometry(0.006, 0.006, 0.36, 4), iron, -0.48, 0.45, 0.29);
    place(group, new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), makeMat(0xc4372b, 0.4, 0.2), -0.48, 0.26, 0.29);
    place(group, new THREE.CylinderGeometry(0.06, 0.06, 0.15, 10), wood, -0.5, 0.06, 0.32).rotation.z = 1.1;
  } else if (station === 'mines') {
    // Horned mines on the water all around, armed ones with a red eye.
    const shell = makeMat(0x2c2a36, 0.4, 0.3);
    const eye = makeMat(ready ? 0xff5a3c : 0x5a5058, 0.3, 0.1, ready ? { emissive: 0xff2a10, emissiveIntensity: 1.6 } : {});
    for (let index = 0; index < 5; index += 1) {
      const angle = index / 5 * Math.PI * 2 + 0.3;
      const mine = new THREE.Group();
      mine.position.set(Math.cos(angle) * 0.62, 0.05, Math.sin(angle) * 0.62);
      place(mine, new THREE.SphereGeometry(0.1, 10, 8), shell, 0, 0, 0);
      for (let horn = 0; horn < 5; horn += 1) {
        const turn = horn / 5 * Math.PI * 2;
        const spike = place(mine, new THREE.ConeGeometry(0.02, 0.06, 5), shell, Math.cos(turn) * 0.11, 0.04, Math.sin(turn) * 0.11);
        spike.rotation.set(Math.sin(turn) * 1.3, 0, -Math.cos(turn) * 1.3);
      }
      place(mine, new THREE.SphereGeometry(0.035, 8, 6), eye, 0, 0.1, 0);
      group.add(mine);
    }
    place(group, new THREE.CylinderGeometry(0.1, 0.12, 0.18, 8), iron, -0.1, 0.24, 0.05);
    place(group, new THREE.SphereGeometry(0.06, 8, 6), eye, -0.1, 0.36, 0.05);
  } else {
    // A big tilted mirror on a tripod.
    const glass = makeMat(ready ? 0xd6f4ff : 0x6d7f88, 0.08, 0.35, ready ? { emissive: 0x4be01a, emissiveIntensity: 0.55 } : {});
    for (let leg = 0; leg < 3; leg += 1) {
      const angle = leg / 3 * Math.PI * 2;
      const strut = place(group, new THREE.CylinderGeometry(0.014, 0.018, 0.56, 5), iron, -0.08 + Math.cos(angle) * 0.08, 0.42, 0.04 + Math.sin(angle) * 0.08);
      strut.rotation.set(-Math.sin(angle) * 0.3, 0, Math.cos(angle) * 0.3);
    }
    const dish = new THREE.Group();
    dish.position.set(-0.08, 0.76, 0.04);
    dish.rotation.set(0.9, 0, 0.35);
    place(dish, new THREE.CylinderGeometry(0.24, 0.2, 0.05, 16), brass, 0, 0, 0);
    place(dish, new THREE.CylinderGeometry(0.2, 0.2, 0.056, 16), glass, 0, 0.004, 0);
    group.add(dish);
  }
  return group;
}

/** A net on buoys around the pier. Under the dome research it hangs in two rows. */
function addBombNet(group: THREE.Group, rows: number, angle: number): void {
  const holder = new THREE.Group();
  holder.rotation.y = angle;
  const rope = new THREE.LineBasicMaterial({ color: 0xf2e3b8, transparent: true, opacity: 0.9 });
  const buoy = makeMat(0xe0542f, 0.5, 0.05);
  const steps = 12;
  for (let row = 0; row < rows; row += 1) {
    const reach = 0.56 + row * 0.16;
    const post = (step: number, y: number) => {
      const turn = -Math.PI / 2 + step / steps * Math.PI;
      return new THREE.Vector3(Math.sin(turn) * reach, y, 0.72 + Math.cos(turn) * reach * 0.75);
    };
    const lines: THREE.Vector3[] = [];
    for (let step = 0; step < steps; step += 1) {
      for (const [low, high] of [[0.02, 0.13], [0.13, 0.24]]) lines.push(post(step, low), post(step + 1, high), post(step, high), post(step + 1, low));
      lines.push(post(step, 0.24), post(step + 1, 0.24));
    }
    holder.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), rope));
    for (let step = 0; step <= steps; step += 3) {
      const at = post(step, 0.25);
      place(holder, new THREE.SphereGeometry(0.05, 10, 8), buoy, at.x, at.y, at.z);
      place(holder, new THREE.CylinderGeometry(0.012, 0.012, 0.26, 5), buoy, at.x, 0.12, at.z);
    }
  }
  group.add(holder);
}

/** The shimmer over a charged shield: one shell for each beam it can still stop. */
function addShieldDome(group: THREE.Group, charges: number, animations: SceneModelAnimations): void {
  for (let shell = 0; shell < charges; shell += 1) {
    const radius = 0.56 + shell * 0.09;
    const dome = new THREE.Group();
    dome.position.y = 0.05;
    dome.add(new THREE.Mesh(
      new THREE.SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    ));
    dome.add(new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.SphereGeometry(radius, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)),
      new THREE.LineBasicMaterial({ color: 0xc9f7ff, transparent: true, opacity: 0.4, depthWrite: false }),
    ));
    group.add(dome);
    animations.shieldDomes.push(dome);
  }
}

const heartTextures = new Map<string, THREE.Texture>();

/** The hearts of a lighthouse on a plate above it, and smoke from its foot once it has been hit. */
function addHearts(group: THREE.Group, { left, most, gone }: { left: number; most: number; gone: number }, level: number, animations: SceneModelAnimations): void {
  const key = `${left}/${most}/${gone}`;
  const width = gone ? 300 : 160;
  let map = heartTextures.get(key);
  if (!map) {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.beginPath();
    ctx.roundRect(5, 8, width - 10, 64, 32);
    ctx.fillStyle = '#2a0d0a';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = left < most ? '#ff6b5e' : '#fff4dc';
    ctx.stroke();
    const heart = (x: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, 60);
      ctx.bezierCurveTo(x - 42, 34, x - 22, 12, x, 28);
      ctx.bezierCurveTo(x + 22, 12, x + 42, 34, x, 60);
      ctx.fill();
    };
    heart(50, '#ff5a4a');
    ctx.fillStyle = '#fff4dc';
    ctx.font = '900 50px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(left), 112, 43);
    if (gone) {
      ctx.fillText(String(gone), 252, 43);
      heart(190, '#a3525c');
      ctx.lineCap = 'round';
      for (const [color, thickness] of [['#2a0d0a', 15], ['#ffffff', 7]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        ctx.beginPath();
        ctx.moveTo(167, 62);
        ctx.lineTo(213, 18);
        ctx.stroke();
      }
    }
    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    heartTextures.set(key, map);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  sprite.scale.set(width / 160 * 0.84, 0.42, 1);
  sprite.position.set(0, 1.95 + level * 0.06, 0);
  sprite.renderOrder = 6;
  sprite.name = 'hearts';
  group.add(sprite);
  if (left < most) addChimneySmoke(group, animations, 0.12, 0.5, 0.18, Math.min(12, 4 + (most - left) * 3), 1.1, 0.16, 0.95, false, undefined, 0x2b2422);
}

const damageSignTextures = new Map<string, THREE.Texture>();

/** A red warning sign that also tells what hit the building: a bolt for the storm, a burst for an attack. */
function getDamageSign(storm: boolean): THREE.Texture | null {
  const key = storm ? 'storm' : 'attack';
  const known = damageSignTextures.get(key);
  if (known) return known;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const outline = (points: [number, number][]) => {
    ctx.beginPath();
    points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  // A pin: a round sign with a point down at the building.
  ctx.beginPath();
  ctx.arc(64, 54, 46, Math.PI * 0.72, Math.PI * 0.28);
  ctx.lineTo(64, 122);
  ctx.closePath();
  ctx.fillStyle = '#d92b1c';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff4dc';
  ctx.stroke();
  outline(storm
    ? [[72, 18], [40, 60], [60, 60], [52, 92], [88, 46], [67, 46]]
    : Array.from({ length: 16 }, (_, index): [number, number] => {
      const reach = index % 2 ? 14 : 34;
      const angle = index / 16 * Math.PI * 2;
      return [64 + Math.cos(angle) * reach, 54 + Math.sin(angle) * reach];
    }));
  ctx.fillStyle = '#ffe45c';
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  damageSignTextures.set(key, texture);
  return texture;
}

let cachedTargetSign: THREE.Texture | null = null;

/** The red crosshair over a building that can be aimed at. */
export function getTargetSign(): THREE.Texture | null {
  if (cachedTargetSign) return cachedTargetSign;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (const [width, color] of [[20, '#fff4dc'], [11, '#e3200f']] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(64, 64, 38, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(64 + dx * 22, 64 + dy * 22);
      ctx.lineTo(64 + dx * 54, 64 + dy * 54);
    }
    ctx.stroke();
  }
  cachedTargetSign = new THREE.CanvasTexture(canvas);
  cachedTargetSign.colorSpace = THREE.SRGBColorSpace;
  return cachedTargetSign;
}

/** Makes a building look wrecked: it leans, black with soot, on a scorched tile with flames, thick smoke and a warning sign. */
export function addDamage(group: THREE.Group, animations: SceneModelAnimations, source: DamageSource | undefined, phase: number): void {
  const body = new THREE.Group();
  body.add(...group.children);
  body.rotation.z = 0.2;
  body.position.x = 0.04;
  body.traverse((part) => {
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) part.material.color.multiplyScalar(0.68);
  });
  group.add(body);

  const scorch = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: 0x140c08, transparent: true, opacity: 0.62, depthWrite: false }));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.022;
  group.add(scorch);

  for (const [x, z, size] of [[0.34, 0.3, 0.13], [-0.36, 0.28, 0.1], [0.1, 0.42, 0.08], [0.4, -0.05, 0.07]]) {
    const debris = new THREE.Mesh(new THREE.DodecahedronGeometry(size), new THREE.MeshStandardMaterial({ color: 0x3b3430, roughness: 1, flatShading: true }));
    debris.position.set(x, size * 0.5, z);
    debris.castShadow = true;
    group.add(debris);
  }
  for (const [index, [x, z, height]] of [[0.24, 0.36, 0.34], [-0.26, 0.32, 0.26], [0.36, 0.12, 0.22]].entries()) {
    for (const [share, color] of [[1, 0xff5a14], [0.55, 0xffd23c]]) {
      const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.3, roughness: 1 });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.085 * share, height * share, 6), material);
      flame.position.set(x, height * share / 2, z + (1 - share) * 0.07);
      group.add(flame);
      animations.emberGlows.push({ material, baseIntensity: 1.3, phase: phase + index });
    }
  }
  addChimneySmoke(group, animations, 0.05, 0.4, 0.1, 9, 1.25, 0.2, 1, false, undefined, 0x2b2422);

  const map = getDamageSign(source?.cause === 'storm');
  if (!map) return;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  sprite.scale.set(0.62, 0.62, 1);
  sprite.renderOrder = 6;
  group.add(sprite);
  animations.damageSigns.push({ sprite, baseY: 1.35, phase });
}

/** The model of a building at its level: its first shape, plus what the upgrades have added. */
export function buildBuildingModel(
  tile: IslandTile,
  type: BuildingType,
  level: number,
  animations: SceneModelAnimations,
  placement: ModelPlacement = {},
): THREE.Group {
  const group = buildBaseModel(tile, type, level, animations, placement);
  if (type === 'lighthouse') {
    addAct(group, level, placement.act ?? 1, animations, tile.row * 100 + tile.column);
    if (placement.hearts) addHearts(group, placement.hearts, level, animations);
  }
  if (type === 'harbor' && placement.net) addBombNet(group, placement.net, placement.waterAngle ?? harborWaterAngle(tile.row, tile.column));
  if (type === 'mirror_shield' && placement.charges) addShieldDome(group, placement.charges, animations);
  if (level > 1) {
    addEvolution(group, type, level, animations, tile.row * 100 + tile.column, placement.waterAngle ?? harborWaterAngle(tile.row, tile.column));
  }
  return group;
}

function buildBaseModel(
  tile: IslandTile,
  type: BuildingType,
  level: number,
  animations: SceneModelAnimations,
  placement: ModelPlacement = {},
): THREE.Group {
  const group = new THREE.Group();
  const key = tile.row * 100 + tile.column;
  const owner = 'owner' in tile ? tile.owner as string | null : null;

  const wood = makeMat(0x875835, 0.86, 0.04);
  const darkWood = makeMat(0x5a3a22, 0.9, 0.04);
  const plank = makeMat(0xb68553, 0.82, 0.03);
  const stone = makeMat(0x869199, 0.92, 0.04);
  const darkStone = makeMat(0x5b6670, 0.94, 0.05);
  const plaster = makeMat(0xf1ead8, 0.82, 0.02);
  const whiteTrim = makeMat(0xf7f4eb, 0.72, 0.02);
  const redRoof = makeMat(0xa8483a, 0.76, 0.05);
  const slateRoof = makeMat(0x475a66, 0.74, 0.08);
  const iron = makeMat(0x3a4046, 0.34, 0.82);
  const copper = makeMat(0x4b8d83, 0.4, 0.65);
  const gold = makeMat(0xd9a742, 0.32, 0.78);

  // Everything that lights up at night while this building is still working.
  const glow: NightGlow = { key, level: 0, materials: [], spills: [], lights: [] };
  animations.nightGlows.push(glow);
  const pane = makeMat(0x2c3a44, 0.3, 0.2, { emissive: 0xffb347, emissiveIntensity: 0, flatShading: false });
  glow.materials.push({ material: pane, day: 0, night: 2.6, off: 0 });
  const glowTex = getGlowTexture();

  /** A soft additive light patch. Flat on the ground, or standing like a halo. */
  const spill = (parent: THREE.Object3D, w: number, l: number, x: number, y: number, z: number, flat: boolean, strength = 0.55) => {
    const material = new THREE.MeshBasicMaterial({
      map: glowTex ?? undefined, color: 0xffb35a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l), material);
    if (flat) mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.renderOrder = 3;
    parent.add(mesh);
    glow.spills.push({ material, opacity: strength });
  };

  /** A framed window facing local +z. Warm light shines out of it at night. */
  const litWindow = (parent: THREE.Object3D, x: number, y: number, z: number, rotY = 0, w = 0.09, h = 0.1, frame: THREE.Material = whiteTrim, groundY = -1) => {
    const win = new THREE.Group();
    win.position.set(x, 0, z);
    win.rotation.y = rotY;
    place(win, new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.02), frame, 0, y, 0);
    place(win, new THREE.BoxGeometry(w, h, 0.026), pane, 0, y, 0.002, false, false);
    place(win, new THREE.BoxGeometry(w + 0.004, 0.01, 0.03), frame, 0, y, 0.004, false);
    place(win, new THREE.BoxGeometry(0.01, h + 0.004, 0.03), frame, 0, y, 0.004, false);
    spill(win, w * 3.2, h * 3, 0, y, 0.03, false, 0.35);
    if (groundY >= 0) spill(win, w * 3, 0.32, 0, groundY + 0.008, 0.2, true, 0.4);
    parent.add(win);
  };

  /** A door standing ajar, facing local +z, with light pouring onto the ground in front. */
  const litDoor = (parent: THREE.Object3D, x: number, z: number, rotY = 0, w = 0.11, h = 0.2, base = 0, leaf: THREE.Material = darkWood) => {
    const door = new THREE.Group();
    door.position.set(x, base, z);
    door.rotation.y = rotY;
    place(door, new THREE.BoxGeometry(w + 0.03, h + 0.02, 0.018), darkWood, 0, h / 2 + 0.005, -0.004);
    place(door, new THREE.BoxGeometry(w, h, 0.022), pane, 0, h / 2, 0.002, false, false);
    const hinge = new THREE.Group();
    hinge.position.set(-w / 2, 0, 0.012);
    hinge.rotation.y = -1.05;
    place(hinge, new THREE.BoxGeometry(w, h, 0.018), leaf, w / 2, h / 2, 0);
    door.add(hinge);
    spill(door, w * 2.8, h * 2, 0, h / 2, 0.03, false, 0.4);
    spill(door, w * 3.4, 0.5, 0.02, 0.008, 0.27, true, 0.75);
    parent.add(door);
  };

  /** Owner pennant: shows who owns the building and grows with its level. */
  const pennant = (x: number, z: number, height: number) => {
    if (level < 2 || !owner) return;
    const ownerMat = makeMat(seatColor(owner), 0.6, 0.05);
    place(group, new THREE.CylinderGeometry(0.01, 0.012, height, 5), darkWood, x, height / 2, z);
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(0.16, -0.035);
    flagShape.lineTo(0, -0.08);
    flagShape.closePath();
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), new THREE.MeshStandardMaterial({ color: ownerMat.color, side: THREE.DoubleSide, roughness: 0.7 }));
    flag.position.set(x, height - 0.01, z);
    flag.castShadow = true;
    group.add(flag);
    animations.pennants.push({ mesh: flag, phase: key * 0.7 });
    if (level >= 3) place(group, new THREE.IcosahedronGeometry(0.022, 0), gold, x, height + 0.02, z, false);
  };

  if (type === 'lighthouse') {
    const madBeam = placement.act === 3;
    const extraH = level * 0.06;
    const towerH = 1.06 + extraH;
    place(group, new THREE.CylinderGeometry(0.36, 0.42, 0.14, 8), darkStone, 0, 0.07, 0);
    place(group, new THREE.CylinderGeometry(0.17, 0.29, towerH, 10), plaster, 0, 0.14 + towerH / 2, 0);
    for (let stripe = 0; stripe < 3; stripe += 1) {
      const t = (0.2 + stripe * 0.27) / towerH;
      const r = 0.29 - (0.29 - 0.17) * t;
      place(group, new THREE.CylinderGeometry(r - 0.012, r + 0.002, 0.13, 10), redRoof, 0, 0.32 + stripe * 0.28, 0);
    }
    litDoor(group, 0, 0.28, 0, 0.12, 0.2, 0.12);
    // Small windows spiralling up the tower.
    [[0.45, 0.6], [0.72, -0.7], [0.98, 1.6]].forEach(([y, angle]) => {
      const t = (y - 0.14) / towerH;
      const r = 0.29 - (0.29 - 0.17) * t + 0.004;
      litWindow(group, Math.sin(angle) * r, y, Math.cos(angle) * r, angle, 0.05, 0.07, darkStone);
    });
    const deckY = 0.14 + towerH;
    place(group, new THREE.CylinderGeometry(0.26, 0.22, 0.07, 10), darkStone, 0, deckY, 0);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.016, 5, 14), iron);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = deckY + 0.08;
    group.add(rail);
    for (let post = 0; post < 8; post += 1) {
      const a = (post / 8) * Math.PI * 2;
      place(group, new THREE.BoxGeometry(0.012, 0.08, 0.012), iron, Math.sin(a) * 0.24, deckY + 0.04, Math.cos(a) * 0.24, false);
    }

    const lanternY = deckY + 0.15;
    place(group, new THREE.CylinderGeometry(0.145, 0.145, 0.22, 10), new THREE.MeshStandardMaterial({ color: madBeam ? 0xc9ff9e : 0xffe89e, emissive: madBeam ? 0x4be01a : 0xf4ae34, emissiveIntensity: 1.4, roughness: 0.18 }), 0, lanternY, 0, false, false);
    for (let bar = 0; bar < 6; bar += 1) {
      const a = (bar / 6) * Math.PI * 2;
      place(group, new THREE.BoxGeometry(0.014, 0.22, 0.014), iron, Math.sin(a) * 0.148, lanternY, Math.cos(a) * 0.148, false);
    }
    place(group, new THREE.ConeGeometry(0.19, 0.16, 10), copper, 0, lanternY + 0.18, 0);
    place(group, new THREE.CylinderGeometry(0.015, 0.02, 0.14, 5), gold, 0, lanternY + 0.31, 0);

    const beam = new THREE.Group();
    const beamLength = 4.8;
    const beamGeometry = new THREE.ConeGeometry(0.84, beamLength, 32, 1, true);
    beamGeometry.translate(0, -beamLength / 2, 0);
    beamGeometry.rotateX(-Math.PI / 2 + 0.12);
    const beamMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        beamColor: { value: new THREE.Color(madBeam ? 0x9dff6a : 0xffe6a1) },
        beamOpacity: { value: 0.34 },
        beamLength: { value: beamLength },
        beamRadius: { value: 0.84 },
        beamAxis: { value: new THREE.Vector3(0, -Math.sin(0.12), Math.cos(0.12)) },
      },
      vertexShader: `
        varying vec3 vBeamPosition;
        void main() {
          vBeamPosition = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 beamColor;
        uniform float beamOpacity;
        uniform float beamLength;
        uniform float beamRadius;
        uniform vec3 beamAxis;
        varying vec3 vBeamPosition;
        void main() {
          float distanceAlongBeam = dot(vBeamPosition, beamAxis);
          float radiusAtDepth = max(beamRadius * distanceAlongBeam / beamLength, 0.001);
          vec3 radialOffset = vBeamPosition - beamAxis * distanceAlongBeam;
          float edgePosition = length(radialOffset) / radiusAtDepth;
          float edgeFade = 1.0 - smoothstep(0.68, 1.0, edgePosition);
          float startFade = smoothstep(0.0, 0.18, distanceAlongBeam);
          float endFade = 1.0 - smoothstep(beamLength * 0.86, beamLength, distanceAlongBeam);
          float alpha = beamOpacity * edgeFade * startFade * endFade;
          gl_FragColor = vec4(beamColor, alpha);
        }
      `,
    });
    beam.position.y = lanternY;
    beam.add(new THREE.Mesh(beamGeometry, beamMaterial));
    group.add(beam);
    const beaconLight = new THREE.PointLight(madBeam ? 0x8dff4d : 0xffd579, 2.4, 6, 2);
    beaconLight.position.y = lanternY;
    group.add(beaconLight);
    animations.lighthouseBeams.push(beam);
    return group;
  }

  if (type === 'cottage') {
    const faluRed = makeMat(0x9b2c22, 0.86, 0.02);
    const tileRoof = makeMat(0xb94a29, 0.74, 0.06);
    const brickChimney = makeMat(0x8c4234, 0.88, 0.03);
    const cx = -0.04;
    const cz = 0.02;
    const w = 0.58;
    const h = 0.32;
    const d = 0.46;
    place(group, new THREE.BoxGeometry(0.84, 0.09, 0.76), darkStone, 0, 0.045, 0);
    gabledHouse(group, cx, cz, w, d, h, 0.23, faluRed, tileRoof, 0.09);
    // White corners ("vita knutar").
    [-w / 2, w / 2].forEach((ox) => [-d / 2, d / 2].forEach((oz) => {
      place(group, new THREE.BoxGeometry(0.05, h + 0.01, 0.05), whiteTrim, cx + ox, 0.09 + h / 2, cz + oz);
    }));
    litDoor(group, cx, cz + d / 2 + 0.002, 0, 0.11, 0.21, 0.09, whiteTrim);
    place(group, new THREE.BoxGeometry(0.22, 0.04, 0.14), stone, cx, 0.1, cz + d / 2 + 0.07);
    const porchRoof = place(group, new THREE.BoxGeometry(0.24, 0.03, 0.16), tileRoof, cx, 0.36, cz + d / 2 + 0.07);
    porchRoof.rotation.x = 0.28;
    litWindow(group, cx - 0.18, 0.26, cz + d / 2 + 0.003, 0, 0.09, 0.1, whiteTrim, 0);
    litWindow(group, cx + 0.18, 0.26, cz + d / 2 + 0.003, 0, 0.09, 0.1, whiteTrim, 0);
    litWindow(group, cx - w / 2 - 0.003, 0.26, cz, -Math.PI / 2, 0.09, 0.1, whiteTrim, 0);
    litWindow(group, cx + w / 2 + 0.003, 0.26, cz, Math.PI / 2, 0.09, 0.1, whiteTrim, 0);
    litWindow(group, cx + w / 2 + 0.003, 0.5, cz, Math.PI / 2, 0.06, 0.07, whiteTrim);
    litWindow(group, cx, 0.26, cz - d / 2 - 0.003, Math.PI, 0.09, 0.1, whiteTrim);

    const logMat = makeMat(0x74492b, 0.9, 0.02);
    [0.11, 0.165].forEach((ly, rowIdx) => {
      for (let i = 0; i < 3 - rowIdx; i += 1) {
        const log = place(group, new THREE.CylinderGeometry(0.026, 0.026, 0.17, 6), logMat, 0.31 + i * 0.05 + rowIdx * 0.025, ly, 0.1);
        log.rotation.x = Math.PI / 2;
      }
    });
    const chimneyX = cx + 0.12;
    const chimneyZ = cz - 0.07;
    place(group, new THREE.BoxGeometry(0.1, 0.46, 0.1), brickChimney, chimneyX, 0.55, chimneyZ);
    place(group, new THREE.BoxGeometry(0.13, 0.035, 0.13), darkStone, chimneyX, 0.79, chimneyZ);
    const warmLight = new THREE.PointLight(0xffad42, 0, 3.2, 1.8);
    warmLight.position.set(cx, 0.38, cz + 0.4);
    group.add(warmLight);
    glow.lights.push({ light: warmLight, night: 2.2 });
    addChimneySmoke(group, animations, chimneyX, 0.82, chimneyZ, 14, 0.98, 0.15, 0.56, true, key);
    return group;
  }

  if (type === 'woodcutter') {
    const logWall = makeMat(0x7d5232, 0.9, 0.03);
    const mossRoof = makeMat(0x3f6b47, 0.85, 0.02);
    const house = gabledHouse(group, -0.12, -0.14, 0.46, 0.38, 0.28, 0.2, logWall, mossRoof);
    // Log-cabin courses.
    for (let course = 0; course < 4; course += 1) {
      place(house, new THREE.BoxGeometry(0.48, 0.02, 0.4), darkWood, 0, 0.05 + course * 0.07, 0, false);
    }
    litDoor(group, -0.2, 0.052, 0, 0.1, 0.18);
    litWindow(group, 0.04, 0.17, 0.052, 0, 0.07, 0.07, darkWood, 0);
    place(group, new THREE.BoxGeometry(0.09, 0.22, 0.09), darkStone, -0.27, 0.48, -0.24);
    addChimneySmoke(group, animations, -0.27, 0.6, -0.24, 10, 0.72, 0.11, 0.34, false, key);

    const logMat = makeMat(0x74492b, 0.88, 0.02);
    [{ y: 0.05, x: 0.16 }, { y: 0.05, x: 0.26 }, { y: 0.05, x: 0.36 }, { y: 0.14, x: 0.21 }, { y: 0.14, x: 0.31 }, { y: 0.23, x: 0.26 }]
      .forEach(({ x, y }) => {
        const log = place(group, new THREE.CylinderGeometry(0.048, 0.048, 0.32, 7), logMat, x, y, 0.24);
        log.rotation.x = Math.PI / 2;
        place(group, new THREE.CircleGeometry(0.04, 7), plank, x, y, 0.402, false, false);
      });
    place(group, new THREE.CylinderGeometry(0.09, 0.11, 0.13, 7), plank, -0.3, 0.065, 0.3);
    const axeHandle = place(group, new THREE.CylinderGeometry(0.013, 0.013, 0.26, 5), darkWood, -0.27, 0.21, 0.3);
    axeHandle.rotation.z = -0.48;
    const axeBlade = place(group, new THREE.BoxGeometry(0.08, 0.06, 0.02), iron, -0.31, 0.15, 0.3);
    axeBlade.rotation.z = -0.48;
    pennant(0.38, -0.36, 0.5);
    return group;
  }

  if (type === 'quarry') {
    const paleStone = makeMat(0xb4bcc2, 0.86, 0.04);
    place(group, new THREE.BoxGeometry(0.88, 0.05, 0.88), darkStone, 0, 0.025, 0);
    // Terraced rock face with cut steps.
    place(group, new THREE.BoxGeometry(0.8, 0.3, 0.3), stone, 0, 0.2, -0.27);
    place(group, new THREE.BoxGeometry(0.6, 0.2, 0.22), darkStone, -0.08, 0.45, -0.3);
    place(group, new THREE.BoxGeometry(0.3, 0.12, 0.16), stone, -0.18, 0.6, -0.32);
    // Workers' hut with a lit window.
    gabledHouse(group, 0.27, 0.02, 0.24, 0.22, 0.2, 0.12, plank, slateRoof, 0.05, -Math.PI / 2);
    litDoor(group, 0.148, 0.02, -Math.PI / 2, 0.08, 0.14, 0.05);
    // Dressed blocks and a crane lifting one.
    place(group, new THREE.BoxGeometry(0.18, 0.11, 0.15), paleStone, -0.25, 0.11, 0.2);
    place(group, new THREE.BoxGeometry(0.18, 0.11, 0.15), paleStone, -0.05, 0.11, 0.24);
    place(group, new THREE.BoxGeometry(0.17, 0.11, 0.14), paleStone, -0.15, 0.22, 0.22);
    place(group, new THREE.CylinderGeometry(0.035, 0.045, 0.62, 6), darkWood, 0.1, 0.36, -0.08);
    const jib = place(group, new THREE.BoxGeometry(0.05, 0.05, 0.44), wood, 0.1, 0.64, 0.08);
    jib.rotation.x = -0.22;
    place(group, new THREE.CylinderGeometry(0.008, 0.008, 0.24, 4), iron, 0.1, 0.5, 0.27);
    place(group, new THREE.BoxGeometry(0.14, 0.12, 0.14), paleStone, 0.1, 0.33, 0.27);
    // Work lantern on the crane post.
    const lamp = place(group, new THREE.IcosahedronGeometry(0.035, 0), pane, 0.14, 0.5, -0.08, false, false);
    lamp.scale.y = 1.3;
    spill(group, 0.6, 0.6, 0.05, 0.06, 0.05, true, 0.5);
    pennant(-0.38, 0.36, 0.45);
    return group;
  }

  if (type === 'iron_mine') {
    const oreMat = makeMat(0xc8743c, 0.3, 0.8, { emissive: 0x4b1d07, emissiveIntensity: 0.3 });
    const hill = place(group, new THREE.DodecahedronGeometry(0.42, 0), darkStone, 0, 0.26, -0.14);
    hill.scale.set(1.15, 0.95, 0.88);
    place(group, new THREE.DodecahedronGeometry(0.22, 0), stone, -0.28, 0.15, -0.05);
    place(group, new THREE.OctahedronGeometry(0.09, 0), oreMat, 0.28, 0.28, -0.08);
    place(group, new THREE.OctahedronGeometry(0.08, 0), oreMat, -0.24, 0.33, -0.2);
    // Tunnel mouth: dark by day, glowing from lamps deep inside while miners work at night.
    const tunnel = makeMat(0x16181b, 0.95, 0.0, { emissive: 0xff8a2a, emissiveIntensity: 0 });
    glow.materials.push({ material: tunnel, day: 0, night: 0.9, off: 0 });
    place(group, new THREE.BoxGeometry(0.28, 0.28, 0.12), tunnel, 0, 0.15, 0.14);
    place(group, new THREE.BoxGeometry(0.06, 0.32, 0.08), darkWood, -0.16, 0.16, 0.18);
    place(group, new THREE.BoxGeometry(0.06, 0.32, 0.08), darkWood, 0.16, 0.16, 0.18);
    place(group, new THREE.BoxGeometry(0.42, 0.07, 0.1), darkWood, 0, 0.33, 0.18);
    spill(group, 0.36, 0.3, 0, 0.16, 0.215, false, 0.45);
    spill(group, 0.42, 0.55, 0, 0.012, 0.42, true, 0.7);
    const lanternMat = makeMat(0xffc966, 0.3, 0.1, { emissive: 0xff9d2e, emissiveIntensity: 1.2 });
    place(group, new THREE.IcosahedronGeometry(0.04, 0), lanternMat, 0.17, 0.27, 0.24, false, false);
    glow.materials.push({ material: lanternMat, day: 0.3, night: 2.2, off: 0.05 });
    place(group, new THREE.BoxGeometry(0.022, 0.02, 0.56), iron, -0.08, 0.02, 0.24);
    place(group, new THREE.BoxGeometry(0.022, 0.02, 0.56), iron, 0.08, 0.02, 0.24);
    for (let s = 0; s < 4; s += 1) place(group, new THREE.BoxGeometry(0.24, 0.014, 0.034), darkWood, 0, 0.008, 0.15 + s * 0.11);
    place(group, new THREE.BoxGeometry(0.21, 0.12, 0.22), iron, 0, 0.11, 0.36);
    place(group, new THREE.OctahedronGeometry(0.062, 0), oreMat, -0.04, 0.19, 0.35);
    place(group, new THREE.OctahedronGeometry(0.056, 0), oreMat, 0.05, 0.19, 0.38);
    [-0.1, 0.1].forEach((wx) => [-0.07, 0.07].forEach((wz) => {
      const wheel = place(group, new THREE.CylinderGeometry(0.035, 0.035, 0.02, 7), iron, wx, 0.05, 0.36 + wz);
      wheel.rotation.z = Math.PI / 2;
    }));
    pennant(0.36, 0.38, 0.42);
    return group;
  }

  if (type === 'wheat_farm') {
    const soil = makeMat(0x725033, 0.96, 0.0);
    const furrow = makeMat(0x5b3d24, 0.98, 0.0);
    const wheatGold = makeMat(0xe0b443, 0.78, 0.02);
    const wheatHead = makeMat(0xf0cb62, 0.72, 0.02);
    place(group, new THREE.BoxGeometry(0.92, 0.05, 0.92), soil, 0, 0.025, 0);
    for (let r = 0; r < 4; r += 1) {
      const z = -0.3 + r * 0.17;
      place(group, new THREE.BoxGeometry(0.7, 0.04, 0.09), furrow, -0.08, 0.055, z);
      for (let c = 0; c < 5; c += 1) {
        const x = -0.38 + c * 0.13;
        const stalk = place(group, new THREE.CylinderGeometry(0.014, 0.024, 0.26, 4), wheatGold, x, 0.19, z);
        place(stalk, new THREE.ConeGeometry(0.03, 0.08, 5), wheatHead, 0, 0.15, 0, false);
        animations.cropStalks.push({ mesh: stalk, phase: r * 0.6 + c * 0.45 });
      }
    }
    // Hay bales, a little barn shed with lit window and a fence.
    const bale = place(group, new THREE.CylinderGeometry(0.1, 0.1, 0.16, 8), wheatHead, 0.32, 0.14, 0.34);
    bale.rotation.z = Math.PI / 2;
    gabledHouse(group, 0.33, -0.05, 0.2, 0.3, 0.2, 0.13, makeMat(0x9b2c22, 0.86, 0.02), darkWood, 0.05);
    litWindow(group, 0.33, 0.17, 0.103, 0, 0.06, 0.06, whiteTrim, 0.05);
    place(group, new THREE.BoxGeometry(0.84, 0.022, 0.022), wood, 0, 0.12, -0.44);
    place(group, new THREE.BoxGeometry(0.022, 0.022, 0.84), wood, -0.44, 0.12, 0);
    [-0.4, 0, 0.4].forEach((pos) => {
      place(group, new THREE.CylinderGeometry(0.022, 0.026, 0.18, 5), darkWood, pos, 0.1, -0.44);
      place(group, new THREE.CylinderGeometry(0.022, 0.026, 0.18, 5), darkWood, -0.44, 0.1, pos);
    });
    pennant(0.42, -0.42, 0.42);
    return group;
  }

  if (type === 'windmill') {
    place(group, new THREE.CylinderGeometry(0.28, 0.34, 0.18, 8), darkStone, 0, 0.09, 0);
    place(group, new THREE.CylinderGeometry(0.16, 0.26, 0.64, 8), plaster, 0, 0.5, 0);
    place(group, new THREE.CylinderGeometry(0.2, 0.2, 0.05, 8), darkWood, 0, 0.82, 0);
    place(group, new THREE.ConeGeometry(0.21, 0.26, 8), darkWood, 0, 0.97, 0);
    litDoor(group, 0, 0.27, 0, 0.1, 0.17, 0.16);
    litWindow(group, 0.0, 0.58, 0.205, 0, 0.05, 0.07, darkWood);
    litWindow(group, -0.2, 0.45, 0.02, -Math.PI / 2, 0.05, 0.07, darkWood);
    const sackMat = makeMat(0xcbb382, 0.9, 0.0);
    const sack1 = place(group, new THREE.DodecahedronGeometry(0.085, 0), sackMat, -0.27, 0.07, 0.22);
    sack1.scale.set(1, 0.78, 1.2);
    const sack2 = place(group, new THREE.DodecahedronGeometry(0.075, 0), sackMat, -0.18, 0.06, 0.29);
    sack2.scale.set(1, 0.78, 1.1);
    const sails = new THREE.Group();
    const sailCanvas = makeMat(0xf8f3e3, 0.75, 0.0);
    for (let index = 0; index < 4; index += 1) {
      const arm = new THREE.Group();
      arm.rotation.z = index * (Math.PI / 2);
      place(arm, new THREE.BoxGeometry(0.03, 0.52, 0.03), darkWood, 0, 0.28, 0);
      place(arm, new THREE.BoxGeometry(0.14, 0.4, 0.012), sailCanvas, 0.075, 0.33, 0.01);
      for (let rung = 0; rung < 3; rung += 1) place(arm, new THREE.BoxGeometry(0.15, 0.01, 0.02), darkWood, 0.075, 0.18 + rung * 0.13, 0.018, false);
      sails.add(arm);
    }
    place(sails, new THREE.IcosahedronGeometry(0.07, 0), gold, 0, 0, 0.03);
    sails.position.set(0, 0.74, 0.22);
    group.add(sails);
    animations.windmillRotors.push(sails);
    pennant(0.34, -0.3, 0.42);
    return group;
  }

  if (type === 'bakery') {
    const brick = makeMat(0xab533e, 0.88, 0.04);
    const breadMat = makeMat(0xd58a3b, 0.65, 0.02);
    const hearthGlow = makeMat(0xff7724, 0.3, 0.0, { emissive: 0xff5a12, emissiveIntensity: 1.45 });
    glow.materials.push({ material: hearthGlow, day: 1.3, night: 2.4, off: 0.08 });
    const timber = makeMat(0x6b4429, 0.86, 0.03);
    const house = gabledHouse(group, -0.12, -0.08, 0.5, 0.42, 0.32, 0.24, plaster, redRoof);
    // Half-timbering on the front.
    [-0.2, 0.2].forEach((bx) => place(house, new THREE.BoxGeometry(0.03, 0.32, 0.01), timber, bx, 0.16, 0.212, false));
    place(house, new THREE.BoxGeometry(0.5, 0.03, 0.01), timber, 0, 0.3, 0.212, false);
    litDoor(group, -0.12, 0.135, 0, 0.11, 0.2);
    litWindow(group, -0.3, 0.19, 0.135, 0, 0.08, 0.08, timber, 0);
    litWindow(group, 0.06, 0.19, 0.135, 0, 0.08, 0.08, timber, 0);
    litWindow(group, -0.12, 0.43, 0.135, 0, 0.06, 0.06, timber);
    // Domed brick oven with glowing mouth and chimney.
    place(group, new THREE.CylinderGeometry(0.16, 0.19, 0.18, 8), brick, 0.27, 0.09, -0.02);
    place(group, new THREE.SphereGeometry(0.16, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), brick, 0.27, 0.18, -0.02);
    place(group, new THREE.BoxGeometry(0.09, 0.08, 0.04), hearthGlow, 0.27, 0.09, 0.16, false, false);
    spill(group, 0.3, 0.3, 0.27, 0.012, 0.3, true, 0.7);
    place(group, new THREE.CylinderGeometry(0.05, 0.065, 0.38, 7), brick, 0.25, 0.4, -0.1);
    addChimneySmoke(group, animations, 0.25, 0.61, -0.1, 12, 0.85, 0.13, 0.44, false, key);
    place(group, new THREE.BoxGeometry(0.3, 0.035, 0.13), plank, -0.12, 0.13, 0.33);
    [-0.25, 0.01].forEach((lx) => place(group, new THREE.BoxGeometry(0.03, 0.11, 0.1), darkWood, lx, 0.055, 0.33));
    [-0.2, -0.12, -0.04].forEach((lx) => {
      const loaf = place(group, new THREE.DodecahedronGeometry(0.04, 0), breadMat, lx, 0.17, 0.33);
      loaf.scale.set(1.25, 0.7, 0.85);
    });
    pennant(0.4, 0.36, 0.42);
    return group;
  }

  if (type === 'smithy') {
    const coalsMat = makeMat(0xff6020, 0.35, 0.0, { emissive: 0xff450d, emissiveIntensity: 1.6 });
    glow.materials.push({ material: coalsMat, day: 1.4, night: 2.6, off: 0.1 });
    place(group, new THREE.BoxGeometry(0.46, 0.34, 0.32), darkStone, -0.12, 0.17, -0.22);
    place(group, new THREE.BoxGeometry(0.17, 0.44, 0.17), stone, -0.16, 0.52, -0.26);
    addChimneySmoke(group, animations, -0.16, 0.76, -0.26, 12, 0.9, 0.14, 0.46, false, key);
    place(group, new THREE.BoxGeometry(0.22, 0.13, 0.06), coalsMat, -0.12, 0.16, -0.04, false, false);
    spill(group, 0.5, 0.36, -0.12, 0.2, -0.0, false, 0.4);
    spill(group, 0.8, 0.6, -0.06, 0.012, 0.18, true, 0.75);
    [-0.34, 0.12].forEach((px) => place(group, new THREE.CylinderGeometry(0.028, 0.028, 0.4, 5), darkWood, px, 0.2, 0.12));
    const awning = place(group, new THREE.BoxGeometry(0.6, 0.045, 0.5), slateRoof, -0.11, 0.42, -0.04);
    awning.rotation.x = 0.2;
    place(group, new THREE.CylinderGeometry(0.085, 0.095, 0.12, 7), wood, 0.25, 0.06, 0.18);
    place(group, new THREE.BoxGeometry(0.12, 0.05, 0.09), iron, 0.25, 0.145, 0.18);
    place(group, new THREE.BoxGeometry(0.2, 0.05, 0.09), iron, 0.25, 0.19, 0.18);
    const horn = place(group, new THREE.ConeGeometry(0.042, 0.11, 5), iron, 0.38, 0.19, 0.18);
    horn.rotation.z = -Math.PI / 2;
    place(group, new THREE.CylinderGeometry(0.08, 0.07, 0.17, 8), wood, -0.26, 0.085, 0.28);
    place(group, new THREE.CircleGeometry(0.068, 8), makeMat(0x4698a8, 0.2, 0.1), -0.26, 0.172, 0.28, false, false).rotation.x = -Math.PI / 2;
    pennant(0.38, -0.36, 0.46);
    return group;
  }

  if (type === 'harbor') {
    const sailMat = makeMat(0xfaf5e6, 0.72, 0.0);
    const stripeMat = makeMat(seatColor(owner), 0.7, 0.02);
    const hullMat = makeMat(0x7c4b2b, 0.78, 0.05);
    const crateMat = makeMat(0xc39457, 0.85, 0.02);
    const rope = makeMat(0xd8c49a, 0.9, 0.0);

    // Everything is built facing local +z, then turned so the pier reaches out over the nearest water.
    const canal = placement.canalSide ?? (tile.column === 3 || tile.column === 6);
    const angle = placement.waterAngle ?? harborWaterAngle(tile.row, tile.column);
    const harbour = new THREE.Group();
    harbour.rotation.y = angle;
    group.add(harbour);
    const deckY = 0.1;
    const waterY = canal ? -0.08 : -0.125;
    const pierEnd = canal ? 0.86 : 1.02;

    // Stone quay along the waterside edge, level with the pier.
    place(harbour, new THREE.BoxGeometry(1.0, deckY, 0.3), stone, 0, deckY / 2, 0.36);
    place(harbour, new THREE.BoxGeometry(1.02, 0.025, 0.05), darkStone, 0, deckY + 0.012, 0.5);
    [-0.4, 0.4].forEach((bx) => place(harbour, new THREE.CylinderGeometry(0.026, 0.032, 0.06, 6), darkStone, bx, deckY + 0.03, 0.46));

    // Long wooden pier on stilts, out over the water, with a T-head where ships moor.
    const pierLen = pierEnd - 0.48;
    place(harbour, new THREE.BoxGeometry(0.2, 0.035, pierLen), plank, 0, deckY + 0.006, 0.48 + pierLen / 2);
    for (let plankZ = 0.54; plankZ < pierEnd; plankZ += 0.08) place(harbour, new THREE.BoxGeometry(0.205, 0.038, 0.008), wood, 0, deckY + 0.007, plankZ, false);
    place(harbour, new THREE.BoxGeometry(0.62, 0.035, 0.13), plank, 0, deckY + 0.006, pierEnd);
    const pileH = deckY - waterY + 0.08;
    [0.62, (0.62 + pierEnd) / 2].forEach((pz) => [-0.1, 0.1].forEach((px) => place(harbour, new THREE.CylinderGeometry(0.022, 0.022, pileH, 5), darkWood, px, deckY - pileH / 2, pz)));
    [-0.29, 0, 0.29].forEach((px) => place(harbour, new THREE.CylinderGeometry(0.024, 0.024, pileH + 0.06, 5), darkWood, px, deckY + 0.03 - pileH / 2, pierEnd + 0.06));
    [-0.22, 0.22].forEach((bx) => place(harbour, new THREE.CylinderGeometry(0.018, 0.024, 0.05, 6), darkWood, bx, deckY + 0.045, pierEnd + 0.045));
    // Lantern at the end of the pier, lit while the harbour works at night.
    place(harbour, new THREE.CylinderGeometry(0.012, 0.014, 0.28, 5), darkWood, 0.27, deckY + 0.16, pierEnd - 0.04);
    place(harbour, new THREE.BoxGeometry(0.05, 0.06, 0.05), pane, 0.27, deckY + 0.32, pierEnd - 0.04, false, false);
    place(harbour, new THREE.ConeGeometry(0.044, 0.04, 4), darkWood, 0.27, deckY + 0.37, pierEnd - 0.04).rotation.y = Math.PI / 4;
    spill(harbour, 0.7, 0.7, 0.2, waterY + 0.03, pierEnd + 0.06, true, 0.5);
    spill(harbour, 0.18, 0.18, 0.27, deckY + 0.32, pierEnd - 0.01, false, 0.45);

    // Harbour master's office at the back, its door and window facing the pier.
    gabledHouse(harbour, -0.2, -0.22, 0.38, 0.26, 0.22, 0.13, makeMat(0x3f6f8c, 0.8, 0.03), redRoof, 0.02);
    litDoor(harbour, -0.26, -0.088, 0, 0.08, 0.15, 0.02);
    litWindow(harbour, -0.1, 0.13, -0.088, 0, 0.06, 0.06, whiteTrim, 0.02);
    // Warehouse with a cargo crane swinging over the quay.
    place(harbour, new THREE.BoxGeometry(0.26, 0.2, 0.3), wood, 0.3, 0.1, -0.24);
    place(harbour, prism(0.3, 0.34, 0.1), slateRoof, 0.3, 0.2, -0.24);
    litWindow(harbour, 0.3, 0.12, -0.088, 0, 0.07, 0.07, darkWood, 0.0);
    place(harbour, new THREE.CylinderGeometry(0.022, 0.03, 0.42, 6), darkWood, 0.34, deckY + 0.21, 0.32);
    const jib = place(harbour, new THREE.BoxGeometry(0.03, 0.03, 0.36), darkWood, 0.34, deckY + 0.4, 0.42);
    jib.rotation.x = 0.28;
    place(harbour, new THREE.CylinderGeometry(0.004, 0.004, 0.18, 4), rope, 0.34, deckY + 0.24, 0.58, false);
    place(harbour, new THREE.BoxGeometry(0.08, 0.06, 0.08), crateMat, 0.34, deckY + 0.13, 0.58);
    // Cargo waiting on the quay.
    place(harbour, new THREE.BoxGeometry(0.1, 0.09, 0.1), crateMat, -0.34, deckY + 0.045, 0.32);
    place(harbour, new THREE.BoxGeometry(0.08, 0.07, 0.08), wood, -0.24, deckY + 0.035, 0.36);
    place(harbour, new THREE.CylinderGeometry(0.04, 0.04, 0.1, 7), darkWood, -0.36, deckY + 0.14, 0.32);
    place(harbour, new THREE.CylinderGeometry(0.04, 0.04, 0.1, 7), darkWood, 0.12, deckY + 0.05, 0.3).rotation.z = Math.PI / 2;

    // A rowing boat moored beside the pier, rocking on the swell.
    const dinghy = new THREE.Group();
    place(dinghy, new THREE.BoxGeometry(0.26, 0.05, 0.11), hullMat, 0, 0.025, 0);
    place(dinghy, new THREE.BoxGeometry(0.2, 0.012, 0.08), plank, 0, 0.05, 0, false);
    dinghy.position.set(0.17, waterY - 0.01, 0.66);
    dinghy.rotation.y = Math.PI / 2 + 0.08;
    harbour.add(dinghy);
    animations.harborBoats.push({ group: dinghy, baseY: waterY - 0.01, phase: key * 0.9 });

    // A merchant ship that sails in, lies at the pier head for a while and sails out again.
    const ship = new THREE.Group();
    place(ship, new THREE.BoxGeometry(0.4, 0.09, 0.16), hullMat, 0, 0.045, 0);
    place(ship, new THREE.BoxGeometry(0.41, 0.022, 0.17), stripeMat, 0, 0.09, 0, false);
    const bow = place(ship, new THREE.ConeGeometry(0.08, 0.15, 4), hullMat, 0.27, 0.05, 0);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.x = Math.PI / 4;
    place(ship, new THREE.BoxGeometry(0.1, 0.07, 0.12), plank, -0.13, 0.13, 0);
    place(ship, new THREE.BoxGeometry(0.07, 0.06, 0.07), crateMat, 0.08, 0.125, 0.0);
    place(ship, new THREE.CylinderGeometry(0.014, 0.018, 0.48, 5), darkWood, 0.02, 0.32, 0);
    // Main sail aft of the mast and a jib forward, both trimmed at an angle so they read from any side.
    const mainShape = new THREE.Shape();
    mainShape.moveTo(0, 0);
    mainShape.lineTo(-0.22, 0.03);
    mainShape.lineTo(0, 0.36);
    mainShape.closePath();
    const mainSail = new THREE.Mesh(new THREE.ExtrudeGeometry(mainShape, { depth: 0.012, bevelEnabled: false }), sailMat);
    mainSail.position.set(0.0, 0.16, 0);
    mainSail.rotation.y = 0.45;
    mainSail.castShadow = true;
    ship.add(mainSail);
    const jibShape = new THREE.Shape();
    jibShape.moveTo(0, 0);
    jibShape.lineTo(0.24, 0);
    jibShape.lineTo(0, 0.32);
    jibShape.closePath();
    const jib2 = new THREE.Mesh(new THREE.ExtrudeGeometry(jibShape, { depth: 0.01, bevelEnabled: false }), sailMat);
    jib2.position.set(0.04, 0.15, 0);
    jib2.rotation.y = -0.4;
    jib2.castShadow = true;
    ship.add(jib2);
    ship.scale.setScalar(1.15);
    harbour.add(ship);
    animations.harborVoyages.push({
      ship,
      dockX: -0.04,
      dockZ: pierEnd + 0.15,
      reachX: canal ? 0.3 : 0.42,
      reachZ: canal ? 0.2 : 0.34,
      baseY: waterY - 0.015,
      phase: (key * 0.137) % 1,
    });

    const flagPos = harborToOuter(0.46, 0.22, angle);
    pennant(flagPos.x, flagPos.z, 0.5);
    return group;
  }

  if (type === 'library') {
    const navyRoof = makeMat(0x36546d, 0.68, 0.12);
    place(group, new THREE.BoxGeometry(0.78, 0.07, 0.7), stone, 0, 0.035, 0);
    gabledHouse(group, 0, -0.05, 0.64, 0.48, 0.38, 0.26, plaster, navyRoof, 0.07);
    place(group, new THREE.CylinderGeometry(0.09, 0.09, 0.14, 6), plaster, 0, 0.8, -0.05);
    place(group, new THREE.ConeGeometry(0.12, 0.15, 6), copper, 0, 0.94, -0.05);
    litWindow(group, 0, 0.8, 0.04, 0, 0.05, 0.06, plaster);
    [-0.2, -0.07, 0.07, 0.2].forEach((cx) => place(group, new THREE.CylinderGeometry(0.026, 0.032, 0.32, 6), plaster, cx, 0.23, 0.29));
    place(group, new THREE.BoxGeometry(0.5, 0.05, 0.13), stone, 0, 0.415, 0.27);
    place(group, prism(0.5, 0.13, 0.08), stone, 0, 0.44, 0.27);
    litDoor(group, 0, 0.193, 0, 0.11, 0.22, 0.07);
    [-0.24, 0.24].forEach((wx) => litWindow(group, wx, 0.28, 0.193, 0, 0.07, 0.16, darkWood, 0.07));
    litWindow(group, -0.323, 0.28, -0.05, -Math.PI / 2, 0.07, 0.16, darkWood);
    litWindow(group, 0.323, 0.28, -0.05, Math.PI / 2, 0.07, 0.16, darkWood);
    pennant(0.36, 0.32, 0.5);
    return group;
  }

  if (type === 'mirror_shield') {
    // Tilted mirrors around a post. Each level adds more, and the last one crowns it with a prism.
    const mirror = makeMat(0xd6f4ff, 0.08, 0.35, { emissive: 0x5fb9d6, emissiveIntensity: 0.35 });
    const height = 0.5 + level * 0.12;
    place(group, new THREE.CylinderGeometry(0.32, 0.38, 0.12, 8), darkStone, 0, 0.06, 0);
    place(group, new THREE.CylinderGeometry(0.05, 0.08, height, 8), iron, 0, 0.12 + height / 2, 0);
    for (let tier = 0; tier < Math.min(level, 2); tier += 1) {
      for (let side = 0; side < 4; side += 1) {
        const arm = new THREE.Group();
        arm.rotation.y = side * (Math.PI / 2) + tier * (Math.PI / 4);
        const size = 0.3 - tier * 0.06;
        const frame = place(arm, new THREE.CylinderGeometry(size * 0.62, size * 0.62, 0.03, 12), gold, 0, 0.42 + tier * 0.3, 0.2);
        frame.rotation.x = Math.PI / 2 - 0.35;
        const glass = place(arm, new THREE.CylinderGeometry(size * 0.52, size * 0.52, 0.036, 12), mirror, 0, 0.42 + tier * 0.3, 0.206);
        glass.rotation.x = Math.PI / 2 - 0.35;
        group.add(arm);
      }
    }
    if (level >= 3) {
      const prismY = height + 0.32;
      const crown = place(group, new THREE.OctahedronGeometry(0.13, 0), mirror, 0, prismY, 0);
      animations.alchemyCrystals.push({ mesh: crown, baseY: prismY, phase: tile.row + tile.column });
    }
    litDoor(group, 0, 0.36, 0, 0.08, 0.1, 0.02);
    pennant(0.36, -0.36, 0.5);
    return group;
  }

  if (type === 'bridge') {
    const isEastHalf = placement.bridgeAngle === undefined && tile.column === 5;
    const dir = isEastHalf ? -1 : 1;
    if (placement.bridgeAngle !== undefined) group.rotation.y = placement.bridgeAngle;
    const ownerColor = owner === 'cpu' ? 0xc45835 : owner === 'player' || !owner ? 0x2d8a6d : seatColor(owner);
    const bannerMat = makeMat(ownerColor, 0.65, 0.08);
    const lanternMat = makeMat(0xffe194, 0.2, 0.0, { emissive: 0xffa830, emissiveIntensity: 0.2 });
    animations.nightEmissives.push({ material: lanternMat, dayIntensity: 0.2, nightIntensity: 2.2 });
    place(group, new THREE.BoxGeometry(0.24, 0.3, 0.68), darkStone, -0.34 * dir, 0.14, 0);
    place(group, new THREE.BoxGeometry(0.18, 0.34, 0.66), stone, 0.45 * dir, 0.16, 0);
    place(group, new THREE.BoxGeometry(1.14, 0.08, 0.64), plank, 0, 0.31, 0);
    for (let i = -2; i <= 2; i += 1) place(group, new THREE.BoxGeometry(0.12, 0.02, 0.6), wood, i * 0.22, 0.355, 0);
    [-0.29, 0.29].forEach((rz) => {
      place(group, new THREE.BoxGeometry(1.14, 0.04, 0.045), darkWood, 0, 0.47, rz);
      [-0.45, 0, 0.45].forEach((rx) => place(group, new THREE.BoxGeometry(0.05, 0.16, 0.05), darkWood, rx, 0.41, rz));
    });
    place(group, new THREE.CylinderGeometry(0.022, 0.026, 0.36, 5), darkWood, -0.44 * dir, 0.54, 0.29);
    place(group, new THREE.IcosahedronGeometry(0.045, 0), lanternMat, -0.44 * dir, 0.72, 0.29, false, false);
    place(group, new THREE.BoxGeometry(0.02, 0.14, 0.1), bannerMat, -0.44 * dir, 0.58, 0.23, false, false);
    return group;
  }

  // alchemy_tower
  const crystalMat = makeMat(0x5ff5e6, 0.16, 0.15, { emissive: 0x1fd9c8, emissiveIntensity: 1.35 });
  const potionViolet = makeMat(0xb96ff5, 0.2, 0.1, { emissive: 0x8939d1, emissiveIntensity: 1.0 });
  place(group, new THREE.CylinderGeometry(0.32, 0.38, 0.16, 8), darkStone, 0, 0.08, 0);
  place(group, new THREE.CylinderGeometry(0.22, 0.28, 0.62, 8), stone, 0, 0.47, 0);
  place(group, new THREE.CylinderGeometry(0.27, 0.23, 0.12, 8), wood, 0, 0.82, 0);
  place(group, new THREE.ConeGeometry(0.3, 0.44, 8), copper, 0, 1.1, 0);
  litDoor(group, 0, 0.275, 0, 0.1, 0.19, 0.16);
  litWindow(group, 0.17, 0.55, 0.17, Math.PI / 4, 0.05, 0.08, darkStone);
  litWindow(group, -0.2, 0.68, 0.1, -Math.PI / 3, 0.05, 0.08, darkStone);
  const ringGroup = new THREE.Group();
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.014, 5, 16), gold);
  ring1.rotation.x = 0.6;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.013, 5, 16), gold);
  ring2.rotation.y = 0.8;
  ringGroup.add(ring1, ring2);
  ringGroup.position.set(0, 1.44, 0);
  group.add(ringGroup);
  animations.alchemyRings.push(ringGroup);
  const crystalBaseY = 1.44;
  const crystal = place(group, new THREE.OctahedronGeometry(0.1, 0), crystalMat, 0, crystalBaseY, 0, false, false);
  animations.alchemyCrystals.push({ mesh: crystal, baseY: crystalBaseY, phase: tile.row + tile.column });
  place(group, new THREE.BoxGeometry(0.26, 0.1, 0.16), darkStone, 0.26, 0.14, 0.26);
  place(group, new THREE.IcosahedronGeometry(0.046, 0), crystalMat, 0.21, 0.23, 0.26, false, false);
  place(group, new THREE.IcosahedronGeometry(0.04, 0), potionViolet, 0.31, 0.225, 0.26, false, false);
  pennant(-0.36, -0.34, 0.5);
  return group;
}
