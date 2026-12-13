import * as THREE from 'three';
import { BuildingType, IslandTile } from '../game/game.models';

export interface SceneModelAnimations {
  lighthouseBeams: THREE.Group[];
  windmillRotors: THREE.Group[];
  cropStalks: { mesh: THREE.Mesh; phase: number }[];
  harborBoats: { group: THREE.Group; baseY: number; phase: number }[];
  alchemyRings: THREE.Group[];
  alchemyCrystals: { mesh: THREE.Mesh; baseY: number; phase: number }[];
  emberGlows: { material: THREE.MeshStandardMaterial; baseIntensity: number; phase: number }[];
  nightEmissives: { material: THREE.MeshStandardMaterial; dayIntensity: number; nightIntensity: number }[];
  nightLights: { light: THREE.PointLight; nightIntensity: number }[];
  smokePuffs: { mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }[];
}

export function createModelAnimations(): SceneModelAnimations {
  return {
    lighthouseBeams: [],
    windmillRotors: [],
    cropStalks: [],
    harborBoats: [],
    alchemyRings: [],
    alchemyCrystals: [],
    emberGlows: [],
    nightEmissives: [],
    nightLights: [],
    smokePuffs: [],
  };
}

function makeMat(
  color: number,
  roughness = 0.82,
  metalness = 0.05,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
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

export function buildTerrainProps(tile: IslandTile): THREE.Group | null {
  if (tile.building) return null;
  const seed = (tile.row * 13 + tile.column * 7) % 11;

  if (tile.terrain === 'forest') {
    const group = new THREE.Group();
    const trunkMat = makeMat(0x6d4b32, 0.92, 0.02);
    const pineColors = [0x215840, 0x29684b, 0x1c4b36];
    const offsets = [
      { x: -0.22, z: -0.18, s: 1.02 },
      { x: 0.21, z: -0.12, s: 0.84 },
      { x: 0.02, z: 0.22, s: 0.94 },
    ];
    offsets.forEach((tree, idx) => {
      const treeGroup = new THREE.Group();
      const leafMat = makeMat(pineColors[(idx + seed) % pineColors.length], 0.88, 0.02);
      place(treeGroup, new THREE.CylinderGeometry(0.032, 0.048, 0.26, 6), trunkMat, 0, 0.13, 0);
      place(treeGroup, new THREE.ConeGeometry(0.21, 0.36, 7), leafMat, 0, 0.36, 0);
      place(treeGroup, new THREE.ConeGeometry(0.16, 0.32, 7), leafMat, 0, 0.54, 0);
      place(treeGroup, new THREE.ConeGeometry(0.105, 0.24, 7), leafMat, 0, 0.7, 0);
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
    const spots = [
      [-0.22, -0.18],
      [0.18, -0.2],
      [-0.14, 0.2],
      [0.24, 0.16],
    ];
    spots.forEach(([x, z], idx) => {
      place(group, new THREE.CylinderGeometry(0.03, 0.05, 0.07, 5), tuftMat, x, 0.035, z, false);
      if ((idx + seed) % 2 === 0) {
        place(group, new THREE.SphereGeometry(0.032, 6, 5), flowerMat, x, 0.08, z, false);
      }
    });
    return group;
  }

  return null;
}

export function buildBuildingModel(
  tile: IslandTile,
  type: BuildingType,
  level: number,
  animations: SceneModelAnimations,
): THREE.Group {
  const group = new THREE.Group();

  const wood = makeMat(0x875835, 0.86, 0.04);
  const darkWood = makeMat(0x5a3a22, 0.9, 0.04);
  const plank = makeMat(0xb68553, 0.82, 0.03);
  const stone = makeMat(0x869199, 0.92, 0.04);
  const darkStone = makeMat(0x5b6670, 0.94, 0.05);
  const plaster = makeMat(0xf1ead8, 0.82, 0.02);
  const redRoof = makeMat(0x9a4337, 0.76, 0.05);
  const slateRoof = makeMat(0x475a66, 0.74, 0.08);
  const iron = makeMat(0x3a4046, 0.34, 0.82);
  const copper = makeMat(0x4b8d83, 0.4, 0.65);
  const gold = makeMat(0xd9a742, 0.32, 0.78);

  if (type === 'lighthouse') {
    const extraH = level * 0.06;
    place(group, new THREE.CylinderGeometry(0.36, 0.42, 0.14, 8), darkStone, 0, 0.07, 0);
    place(group, new THREE.CylinderGeometry(0.17, 0.29, 1.06 + extraH, 12), plaster, 0, 0.65 + extraH * 0.5, 0);
    for (let stripe = 0; stripe < 3; stripe += 1) {
      place(
        group,
        new THREE.CylinderGeometry(0.24 - stripe * 0.026, 0.265 - stripe * 0.026, 0.14, 12),
        redRoof,
        0,
        0.32 + stripe * 0.28,
        0,
      );
    }
    // Door at base
    place(group, new THREE.BoxGeometry(0.13, 0.22, 0.08), darkWood, 0, 0.22, 0.27);
    // Gallery deck & iron railing
    const deckY = 1.18 + extraH;
    place(group, new THREE.CylinderGeometry(0.26, 0.22, 0.07, 12), darkStone, 0, deckY, 0);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 6, 16), iron);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = deckY + 0.08;
    group.add(rail);

    // Glass lantern core
    const lanternY = deckY + 0.15;
    place(
      group,
      new THREE.CylinderGeometry(0.145, 0.145, 0.22, 12),
      new THREE.MeshStandardMaterial({
        color: 0xffe89e,
        emissive: 0xf4ae34,
        emissiveIntensity: 1.4,
        roughness: 0.18,
      }),
      0,
      lanternY,
      0,
      false,
      false,
    );
    // Lantern roof cupola & finial
    place(group, new THREE.ConeGeometry(0.19, 0.16, 12), copper, 0, lanternY + 0.18, 0);
    place(group, new THREE.CylinderGeometry(0.015, 0.02, 0.14, 6), gold, 0, lanternY + 0.31, 0);

    // Light beam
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
        beamColor: { value: new THREE.Color(0xffe6a1) },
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
    const cone = new THREE.Mesh(beamGeometry, beamMaterial);
    beam.position.y = lanternY;
    beam.add(cone);
    group.add(beam);
    const beaconLight = new THREE.PointLight(0xffd579, 2.4, 6, 2);
    beaconLight.position.y = lanternY;
    group.add(beaconLight);
    animations.lighthouseBeams.push(beam);
    return group;
  }

  if (type === 'cottage') {
    const windowMat = makeMat(0xffe79c, 0.25, 0.05, { emissive: 0xffa834, emissiveIntensity: 0.1 });
    animations.nightEmissives.push({ material: windowMat, dayIntensity: 0.1, nightIntensity: 2.35 });

    // Stone foundation
    place(group, new THREE.BoxGeometry(0.8, 0.08, 0.74), darkStone, 0, 0.04, 0);
    // Warm timber-and-plaster walls
    place(group, new THREE.BoxGeometry(0.56, 0.34, 0.46), plaster, -0.05, 0.25, 0.02);
    // Timber corner beams
    [-0.31, 0.21].forEach((bx) => {
      [-0.19, 0.23].forEach((bz) => {
        place(group, new THREE.BoxGeometry(0.045, 0.35, 0.045), darkWood, bx, 0.25, bz);
      });
    });

    // Steep pitched cottage roof
    const roof = place(group, new THREE.ConeGeometry(0.45, 0.3, 4), redRoof, -0.05, 0.56, 0.02);
    roof.rotation.y = Math.PI / 4;

    // Front wooden door & small porch step
    place(group, new THREE.BoxGeometry(0.12, 0.22, 0.04), darkWood, -0.05, 0.18, 0.255);
    place(group, new THREE.BoxGeometry(0.22, 0.04, 0.12), stone, -0.05, 0.09, 0.31);

    // Porch lantern beside door
    const lanternMat = makeMat(0xffdf8c, 0.2, 0.0, { emissive: 0xffa02e, emissiveIntensity: 0.15 });
    animations.nightEmissives.push({ material: lanternMat, dayIntensity: 0.15, nightIntensity: 2.5 });
    place(group, new THREE.SphereGeometry(0.036, 8, 6), lanternMat, 0.07, 0.25, 0.28, false, false);

    // Glowing cottage windows (front, left, right, back)
    const addWindow = (wx: number, wy: number, wz: number, rotY = 0) => {
      const winGroup = new THREE.Group();
      winGroup.position.set(wx, wy, wz);
      winGroup.rotation.y = rotY;
      place(winGroup, new THREE.BoxGeometry(0.13, 0.13, 0.025), darkWood, 0, 0, 0);
      place(winGroup, new THREE.BoxGeometry(0.095, 0.095, 0.032), windowMat, 0, 0, 0.004, false, false);
      group.add(winGroup);
    };
    addWindow(-0.2, 0.24, 0.252);
    addWindow(0.11, 0.24, 0.252);
    addWindow(-0.332, 0.24, 0.02, -Math.PI / 2);
    addWindow(0.232, 0.24, 0.02, Math.PI / 2);
    addWindow(-0.05, 0.24, -0.212, Math.PI);

    // Firewood pile on the side
    const logMat = makeMat(0x74492b, 0.9, 0.02);
    [0.11, 0.17].forEach((ly, rowIdx) => {
      for (let i = 0; i < 3 - rowIdx; i += 1) {
        const log = place(group, new THREE.CylinderGeometry(0.028, 0.028, 0.18, 6), logMat, 0.28 + i * 0.055 + rowIdx * 0.026, ly, 0.12);
        log.rotation.x = Math.PI / 2;
      }
    });

    // Tall stone chimney rising above the roof
    const chimneyX = 0.1;
    const chimneyZ = -0.1;
    place(group, new THREE.BoxGeometry(0.12, 0.48, 0.12), stone, chimneyX, 0.5, chimneyZ);
    place(group, new THREE.BoxGeometry(0.15, 0.04, 0.15), darkStone, chimneyX, 0.74, chimneyZ);

    // Warm night light spilling out of the cottage
    const warmLight = new THREE.PointLight(0xffad42, 0, 3.8, 1.8);
    warmLight.position.set(-0.05, 0.38, 0.34);
    group.add(warmLight);
    animations.nightLights.push({ light: warmLight, nightIntensity: 2.4 });

    // Curling chimney smoke puffs (visible and rising at night/dusk)
    for (let i = 0; i < 10; i += 1) {
      const puffMat = new THREE.MeshStandardMaterial({
        color: 0xe6edf4,
        emissive: 0x7b8b9c,
        emissiveIntensity: 0.22,
        roughness: 0.95,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), puffMat);
      puff.position.set(chimneyX, 0.78, chimneyZ);
      puff.visible = false;
      group.add(puff);
      animations.smokePuffs.push({
        mesh: puff,
        baseX: chimneyX,
        baseY: 0.78,
        baseZ: chimneyZ,
        phase: i / 10,
        speed: 0.26,
      });
    }
    return group;
  }

  if (type === 'woodcutter') {
    // Timber cabin shifted slightly back-left
    place(group, new THREE.BoxGeometry(0.46, 0.3, 0.4), wood, -0.14, 0.15, -0.14);
    const cabinRoof = place(group, new THREE.ConeGeometry(0.37, 0.24, 4), makeMat(0x3a6445, 0.8), -0.14, 0.42, -0.14);
    cabinRoof.rotation.y = Math.PI / 4;
    place(group, new THREE.BoxGeometry(0.1, 0.22, 0.1), darkStone, -0.26, 0.44, -0.24);
    place(group, new THREE.BoxGeometry(0.11, 0.18, 0.04), darkWood, -0.14, 0.09, 0.065);

    // Stacked cut timber log pile (6 logs) on front-right
    const logMat = makeMat(0x74492b, 0.88, 0.02);
    const logEndMat = plank;
    const logRows = [
      { y: 0.06, x: 0.18 },
      { y: 0.06, x: 0.29 },
      { y: 0.06, x: 0.4 },
      { y: 0.15, x: 0.235 },
      { y: 0.15, x: 0.345 },
      { y: 0.24, x: 0.29 },
    ];
    logRows.forEach(({ x, y }) => {
      const log = place(group, new THREE.CylinderGeometry(0.052, 0.052, 0.34, 8), logMat, x - 0.04, y, 0.12);
      log.rotation.x = Math.PI / 2;
      const cap = place(group, new THREE.CircleGeometry(0.044, 8), logEndMat, x - 0.04, y, 0.292, false, false);
      cap.position.z = 0.292;
    });

    // Chopping stump + axe in front-left
    place(group, new THREE.CylinderGeometry(0.1, 0.12, 0.14, 8), plank, -0.24, 0.07, 0.24);
    const axeHandle = place(group, new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6), darkWood, -0.2, 0.22, 0.24);
    axeHandle.rotation.z = -0.48;
    const axeBlade = place(group, new THREE.BoxGeometry(0.09, 0.07, 0.025), iron, -0.24, 0.16, 0.24);
    axeBlade.rotation.z = -0.48;
    return group;
  }

  if (type === 'quarry') {
    // Stone work pad
    place(group, new THREE.BoxGeometry(0.88, 0.06, 0.88), darkStone, 0, 0.03, 0);
    // Terraced quarry rock face at back
    place(group, new THREE.BoxGeometry(0.76, 0.34, 0.34), stone, 0, 0.22, -0.22);
    place(group, new THREE.BoxGeometry(0.5, 0.22, 0.26), darkStone, -0.12, 0.44, -0.25);

    // Dressed stone blocks stacked neatly on front-left
    const paleStone = makeMat(0xb4bcc2, 0.86, 0.04);
    place(group, new THREE.BoxGeometry(0.19, 0.12, 0.16), paleStone, -0.24, 0.12, 0.2);
    place(group, new THREE.BoxGeometry(0.19, 0.12, 0.16), paleStone, -0.03, 0.12, 0.22);
    place(group, new THREE.BoxGeometry(0.18, 0.12, 0.15), paleStone, -0.14, 0.24, 0.21);

    // Wooden quarry crane mast + jib arm suspending a cut stone block
    place(group, new THREE.CylinderGeometry(0.04, 0.05, 0.68, 8), darkWood, 0.24, 0.38, 0.02);
    const brace = place(group, new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6), wood, 0.24, 0.22, -0.1);
    brace.rotation.x = 0.6;
    const jib = place(group, new THREE.BoxGeometry(0.06, 0.06, 0.48), wood, 0.24, 0.66, 0.18);
    jib.rotation.x = -0.25;
    place(group, new THREE.CylinderGeometry(0.01, 0.01, 0.28, 6), iron, 0.24, 0.56, 0.36);
    place(group, new THREE.BoxGeometry(0.17, 0.14, 0.17), paleStone, 0.24, 0.38, 0.36);
    return group;
  }

  if (type === 'iron_mine') {
    const oreMat = makeMat(0xc8743c, 0.3, 0.8, { emissive: 0x4b1d07, emissiveIntensity: 0.3 });
    // Craggy rock hill housing the mine tunnel
    const hill = place(group, new THREE.DodecahedronGeometry(0.42, 0), darkStone, 0, 0.26, -0.14);
    hill.scale.set(1.15, 0.95, 0.88);
    place(group, new THREE.DodecahedronGeometry(0.22, 0), stone, -0.28, 0.15, -0.05);
    place(group, new THREE.OctahedronGeometry(0.09, 0), oreMat, 0.28, 0.28, -0.08);
    place(group, new THREE.OctahedronGeometry(0.08, 0), oreMat, -0.24, 0.33, -0.2);

    // Dark recessed tunnel opening + heavy timber portal frame
    const voidMat = makeMat(0x16181b, 0.95, 0.0);
    place(group, new THREE.BoxGeometry(0.3, 0.3, 0.12), voidMat, 0, 0.16, 0.14);
    place(group, new THREE.BoxGeometry(0.07, 0.34, 0.09), darkWood, -0.17, 0.17, 0.18);
    place(group, new THREE.BoxGeometry(0.07, 0.34, 0.09), darkWood, 0.17, 0.17, 0.18);
    place(group, new THREE.BoxGeometry(0.44, 0.08, 0.11), darkWood, 0, 0.35, 0.18);

    // Warm entrance lantern
    const lanternMat = makeMat(0xffc966, 0.3, 0.1, { emissive: 0xff9d2e, emissiveIntensity: 1.5 });
    place(group, new THREE.SphereGeometry(0.045, 8, 6), lanternMat, 0.17, 0.27, 0.24, false, false);
    animations.emberGlows.push({ material: lanternMat, baseIntensity: 1.5, phase: tile.row + tile.column });

    // Parallel iron rails + wooden sleepers coming out of tunnel
    place(group, new THREE.BoxGeometry(0.025, 0.02, 0.56), iron, -0.08, 0.025, 0.24);
    place(group, new THREE.BoxGeometry(0.025, 0.02, 0.56), iron, 0.08, 0.025, 0.24);
    for (let s = 0; s < 4; s += 1) {
      place(group, new THREE.BoxGeometry(0.24, 0.015, 0.035), darkWood, 0, 0.01, 0.15 + s * 0.11);
    }

    // Iron ore mine cart on the rails
    place(group, new THREE.BoxGeometry(0.22, 0.13, 0.24), iron, 0, 0.12, 0.34);
    place(group, new THREE.OctahedronGeometry(0.065, 0), oreMat, -0.04, 0.2, 0.33);
    place(group, new THREE.OctahedronGeometry(0.06, 0), oreMat, 0.05, 0.2, 0.36);
    [-0.1, 0.1].forEach((wx) => {
      [-0.08, 0.08].forEach((wz) => {
        const wheel = place(group, new THREE.CylinderGeometry(0.038, 0.038, 0.022, 8), iron, wx, 0.055, 0.34 + wz);
        wheel.rotation.z = Math.PI / 2;
      });
    });
    return group;
  }

  if (type === 'wheat_farm') {
    // Rich tilled soil base + raised furrow ridges (not a box building!)
    const soil = makeMat(0x725033, 0.96, 0.0);
    const furrow = makeMat(0x5b3d24, 0.98, 0.0);
    const wheatGold = makeMat(0xe0b443, 0.78, 0.02);
    const wheatHead = makeMat(0xf0cb62, 0.72, 0.02);

    place(group, new THREE.BoxGeometry(0.92, 0.05, 0.92), soil, 0, 0.025, 0);
    for (let r = 0; r < 4; r += 1) {
      const z = -0.28 + r * 0.18;
      place(group, new THREE.BoxGeometry(0.76, 0.04, 0.09), furrow, -0.04, 0.055, z);
      for (let c = 0; c < 6; c += 1) {
        const x = -0.34 + c * 0.12;
        const stalk = place(group, new THREE.CylinderGeometry(0.016, 0.026, 0.26, 5), wheatGold, x, 0.19, z);
        place(stalk, new THREE.SphereGeometry(0.032, 5, 5), wheatHead, 0, 0.13, 0, false);
        animations.cropStalks.push({ mesh: stalk, phase: r * 0.6 + c * 0.45 });
      }
    }

    // Rolled golden hay bale + wooden fence posts
    const bale = place(group, new THREE.CylinderGeometry(0.11, 0.11, 0.18, 10), wheatHead, 0.28, 0.16, 0.28);
    bale.rotation.z = Math.PI / 2;
    place(group, new THREE.BoxGeometry(0.84, 0.025, 0.025), wood, 0, 0.12, -0.43);
    place(group, new THREE.BoxGeometry(0.025, 0.025, 0.84), wood, -0.43, 0.12, 0);
    [-0.4, 0, 0.4].forEach((pos) => {
      place(group, new THREE.CylinderGeometry(0.024, 0.028, 0.18, 6), darkWood, pos, 0.1, -0.43);
      place(group, new THREE.CylinderGeometry(0.024, 0.028, 0.18, 6), darkWood, -0.43, 0.1, pos);
    });
    return group;
  }

  if (type === 'windmill') {
    // Stone octagonal base & whitewashed tapered tower
    place(group, new THREE.CylinderGeometry(0.28, 0.34, 0.18, 8), darkStone, 0, 0.09, 0);
    place(group, new THREE.CylinderGeometry(0.16, 0.26, 0.64, 8), plaster, 0, 0.5, 0);
    place(group, new THREE.ConeGeometry(0.21, 0.26, 8), darkWood, 0, 0.94, 0);
    place(group, new THREE.BoxGeometry(0.11, 0.18, 0.04), darkWood, 0, 0.14, 0.29);

    // Grain sacks piled beside entrance
    const sackMat = makeMat(0xcbb382, 0.9, 0.0);
    const sack1 = place(group, new THREE.SphereGeometry(0.085, 8, 6), sackMat, -0.26, 0.07, 0.22);
    sack1.scale.set(1, 0.78, 1.2);
    const sack2 = place(group, new THREE.SphereGeometry(0.075, 8, 6), sackMat, -0.17, 0.06, 0.28);
    sack2.scale.set(1, 0.78, 1.1);

    // Rotating 4-sail mill wheel with wooden lattice spars + canvas sails
    const sails = new THREE.Group();
    const sailCanvas = makeMat(0xf8f3e3, 0.75, 0.0);
    for (let index = 0; index < 4; index += 1) {
      const arm = new THREE.Group();
      arm.rotation.z = index * (Math.PI / 2);
      place(arm, new THREE.BoxGeometry(0.032, 0.52, 0.032), darkWood, 0, 0.28, 0);
      place(arm, new THREE.BoxGeometry(0.14, 0.4, 0.015), sailCanvas, 0.075, 0.33, 0.01);
      sails.add(arm);
    }
    place(sails, new THREE.SphereGeometry(0.075, 10, 8), gold, 0, 0, 0.03);
    sails.position.set(0, 0.72, 0.21);
    group.add(sails);
    animations.windmillRotors.push(sails);
    return group;
  }

  if (type === 'bakery') {
    const brick = makeMat(0xab533e, 0.88, 0.04);
    const breadMat = makeMat(0xd58a3b, 0.65, 0.02);
    const hearthGlow = makeMat(0xff7724, 0.3, 0.0, { emissive: 0xff5a12, emissiveIntensity: 1.45 });

    // Main plaster-and-timber bakery house
    place(group, new THREE.BoxGeometry(0.52, 0.34, 0.44), plaster, -0.1, 0.17, -0.06);
    const pitchedRoof = place(group, new THREE.ConeGeometry(0.42, 0.28, 4), redRoof, -0.1, 0.48, -0.06);
    pitchedRoof.rotation.y = Math.PI / 4;
    place(group, new THREE.BoxGeometry(0.11, 0.2, 0.04), darkWood, -0.1, 0.1, 0.17);

    // Side brick dome bread oven + glowing oven mouth + tall chimney
    place(group, new THREE.CylinderGeometry(0.18, 0.21, 0.2, 10), brick, 0.24, 0.1, -0.04);
    place(group, new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), brick, 0.24, 0.2, -0.04);
    place(group, new THREE.BoxGeometry(0.1, 0.09, 0.04), hearthGlow, 0.24, 0.09, 0.15, false, false);
    animations.emberGlows.push({ material: hearthGlow, baseIntensity: 1.45, phase: tile.row * 1.3 });
    place(group, new THREE.CylinderGeometry(0.055, 0.07, 0.38, 8), brick, 0.22, 0.42, -0.12);

    // Outdoor wooden display table with fresh golden bread loaves
    place(group, new THREE.BoxGeometry(0.36, 0.04, 0.16), plank, -0.1, 0.14, 0.29);
    place(group, new THREE.BoxGeometry(0.04, 0.12, 0.12), darkWood, -0.23, 0.06, 0.29);
    place(group, new THREE.BoxGeometry(0.04, 0.12, 0.12), darkWood, 0.03, 0.06, 0.29);
    [-0.19, -0.1, -0.01].forEach((lx) => {
      const loaf = place(group, new THREE.SphereGeometry(0.045, 8, 6), breadMat, lx, 0.18, 0.29);
      loaf.scale.set(1.2, 0.72, 0.85);
    });
    return group;
  }

  if (type === 'smithy') {
    const coalsMat = makeMat(0xff6020, 0.35, 0.0, { emissive: 0xff450d, emissiveIntensity: 1.6 });

    // Stone hearth + tall stone chimney at back
    place(group, new THREE.BoxGeometry(0.46, 0.34, 0.34), darkStone, -0.12, 0.17, -0.2);
    place(group, new THREE.BoxGeometry(0.18, 0.44, 0.18), stone, -0.16, 0.52, -0.24);
    // Glowing open forge firebox facing front
    place(group, new THREE.BoxGeometry(0.22, 0.14, 0.06), coalsMat, -0.12, 0.16, -0.02, false, false);
    animations.emberGlows.push({ material: coalsMat, baseIntensity: 1.6, phase: tile.column * 1.7 });

    // Timber posts supporting open-front slate smithy awning
    place(group, new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), darkWood, -0.34, 0.2, 0.12);
    place(group, new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), darkWood, 0.12, 0.2, 0.12);
    const awning = place(group, new THREE.BoxGeometry(0.58, 0.05, 0.48), slateRoof, -0.11, 0.42, -0.04);
    awning.rotation.x = 0.2;

    // Iron anvil on oak stump out front-right
    place(group, new THREE.CylinderGeometry(0.09, 0.1, 0.13, 8), wood, 0.24, 0.065, 0.16);
    place(group, new THREE.BoxGeometry(0.12, 0.05, 0.09), iron, 0.24, 0.155, 0.16);
    place(group, new THREE.BoxGeometry(0.2, 0.055, 0.095), iron, 0.24, 0.2, 0.16);
    const horn = place(group, new THREE.ConeGeometry(0.045, 0.12, 6), iron, 0.37, 0.2, 0.16);
    horn.rotation.z = -Math.PI / 2;

    // Water quench barrel
    place(group, new THREE.CylinderGeometry(0.085, 0.075, 0.18, 10), wood, -0.24, 0.09, 0.26);
    place(group, new THREE.CircleGeometry(0.072, 10), makeMat(0x4698a8, 0.2, 0.1), -0.24, 0.182, 0.26, false, false).rotation.x = -Math.PI / 2;
    return group;
  }

  if (type === 'harbor') {
    const sailMat = makeMat(0xfaf5e6, 0.72, 0.0);
    const hullMat = makeMat(0x7c4b2b, 0.78, 0.05);
    const crateMat = makeMat(0xc39457, 0.85, 0.02);

    // Timber pier deck + pilings
    place(group, new THREE.BoxGeometry(0.84, 0.07, 0.36), plank, 0, 0.14, -0.16);
    place(group, new THREE.BoxGeometry(0.32, 0.07, 0.46), plank, -0.22, 0.14, 0.18);
    [-0.36, 0, 0.36].forEach((px) => {
      place(group, new THREE.CylinderGeometry(0.035, 0.035, 0.26, 6), darkWood, px, 0.06, -0.3);
      place(group, new THREE.CylinderGeometry(0.035, 0.035, 0.26, 6), darkWood, px, 0.06, -0.02);
    });

    // Cargo crates & barrel on the pier
    place(group, new THREE.BoxGeometry(0.16, 0.14, 0.16), crateMat, -0.24, 0.24, -0.18);
    place(group, new THREE.BoxGeometry(0.14, 0.12, 0.14), wood, -0.06, 0.23, -0.2);
    place(group, new THREE.CylinderGeometry(0.065, 0.065, 0.15, 8), darkWood, -0.24, 0.24, 0.04);

    // Docked wooden sailboat beside the pier
    const boat = new THREE.Group();
    const hull = place(boat, new THREE.BoxGeometry(0.46, 0.11, 0.2), hullMat, 0, 0.05, 0);
    hull.scale.set(1, 1, 0.95);
    const bow = place(boat, new THREE.ConeGeometry(0.1, 0.18, 4), hullMat, 0.28, 0.06, 0);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.x = Math.PI / 4;
    place(boat, new THREE.CylinderGeometry(0.018, 0.022, 0.56, 6), darkWood, 0, 0.33, 0);
    // Triangular main sail
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(0.24, 0.04);
    sailShape.lineTo(0, 0.42);
    sailShape.closePath();
    const sailGeo = new THREE.ExtrudeGeometry(sailShape, { depth: 0.015, bevelEnabled: false });
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(0.02, 0.16, -0.007);
    sail.castShadow = true;
    boat.add(sail);

    const boatBaseY = 0.04;
    boat.position.set(0.16, boatBaseY, 0.24);
    boat.rotation.y = -0.18;
    group.add(boat);
    animations.harborBoats.push({ group: boat, baseY: boatBaseY, phase: tile.row * 0.9 + tile.column });
    return group;
  }

  if (type === 'library') {
    const navyRoof = makeMat(0x36546d, 0.68, 0.12);
    const warmWindow = makeMat(0xffdf8b, 0.25, 0.0, { emissive: 0xeaa93b, emissiveIntensity: 0.95 });

    // Stone steps + main archive hall
    place(group, new THREE.BoxGeometry(0.76, 0.08, 0.68), stone, 0, 0.04, 0);
    place(group, new THREE.BoxGeometry(0.64, 0.38, 0.5), plaster, 0, 0.27, -0.04);

    // Steep scholar's roof + central lantern cupola
    const roofMesh = place(group, new THREE.ConeGeometry(0.5, 0.3, 4), navyRoof, 0, 0.61, -0.04);
    roofMesh.rotation.y = Math.PI / 4;
    place(group, new THREE.CylinderGeometry(0.1, 0.1, 0.14, 6), plaster, 0, 0.72, -0.04);
    place(group, new THREE.ConeGeometry(0.13, 0.14, 6), copper, 0, 0.85, -0.04);

    // Columned front entrance portico
    [-0.18, 0, 0.18].forEach((cx) => {
      place(group, new THREE.CylinderGeometry(0.032, 0.038, 0.32, 8), plaster, cx, 0.24, 0.27);
    });
    place(group, new THREE.BoxGeometry(0.46, 0.06, 0.14), stone, 0, 0.42, 0.27);

    // Glowing tall arched study windows
    [-0.2, 0.2].forEach((wx) => {
      place(group, new THREE.BoxGeometry(0.09, 0.18, 0.03), warmWindow, wx, 0.28, 0.215, false, false);
    });
    return group;
  }

  if (type === 'bridge') {
    const isEastHalf = tile.column === 5;
    const dir = isEastHalf ? -1 : 1;
    const tileOwner = 'owner' in tile ? tile.owner : null;
    const ownerColor = tileOwner === 'cpu' ? 0xc45835 : 0x2d8a6d;
    const bannerMat = makeMat(ownerColor, 0.65, 0.08);
    const lanternMat = makeMat(0xffe194, 0.2, 0.0, { emissive: 0xffa830, emissiveIntensity: 0.2 });
    animations.nightEmissives.push({ material: lanternMat, dayIntensity: 0.2, nightIntensity: 2.2 });

    // Stone piers standing in the canal
    place(group, new THREE.BoxGeometry(0.24, 0.3, 0.68), darkStone, -0.34 * dir, 0.14, 0);
    place(group, new THREE.BoxGeometry(0.18, 0.34, 0.66), stone, 0.45 * dir, 0.16, 0);

    // Timber bridge deck spanning seamlessly to the center line
    place(group, new THREE.BoxGeometry(1.14, 0.08, 0.64), plank, 0, 0.31, 0);
    // Plank cross-ribs for tactile detail
    for (let i = -2; i <= 2; i += 1) {
      place(group, new THREE.BoxGeometry(0.12, 0.02, 0.6), wood, i * 0.22, 0.355, 0);
    }

    // Side railings & posts
    [-0.29, 0.29].forEach((rz) => {
      place(group, new THREE.BoxGeometry(1.14, 0.04, 0.045), darkWood, 0, 0.47, rz);
      [-0.45, 0, 0.45].forEach((rx) => {
        place(group, new THREE.BoxGeometry(0.05, 0.16, 0.05), darkWood, rx, 0.41, rz);
      });
    });

    // Shore lantern post + owner banner
    place(group, new THREE.CylinderGeometry(0.022, 0.026, 0.36, 6), darkWood, -0.44 * dir, 0.54, 0.29);
    place(group, new THREE.SphereGeometry(0.045, 8, 6), lanternMat, -0.44 * dir, 0.72, 0.29, false, false);
    place(group, new THREE.BoxGeometry(0.02, 0.14, 0.1), bannerMat, -0.44 * dir, 0.58, 0.23, false, false);
    return group;
  }

  // alchemy_tower
  const crystalMat = makeMat(0x5ff5e6, 0.16, 0.15, { emissive: 0x1fd9c8, emissiveIntensity: 1.35 });
  const potionViolet = makeMat(0xb96ff5, 0.2, 0.1, { emissive: 0x8939d1, emissiveIntensity: 1.0 });

  // Stone base + tall cylindrical tower + upper timber observatory deck
  place(group, new THREE.CylinderGeometry(0.32, 0.38, 0.16, 8), darkStone, 0, 0.08, 0);
  place(group, new THREE.CylinderGeometry(0.22, 0.28, 0.62, 8), stone, 0, 0.47, 0);
  place(group, new THREE.CylinderGeometry(0.27, 0.23, 0.12, 8), wood, 0, 0.82, 0);

  // Steep verdigris-copper conical turret roof
  place(group, new THREE.ConeGeometry(0.3, 0.44, 8), copper, 0, 1.1, 0);

  // Rotating brass armillary rings + floating glowing crystal at spire tip
  const ringGroup = new THREE.Group();
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.015, 6, 18), gold);
  ring1.rotation.x = 0.6;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 6, 18), gold);
  ring2.rotation.y = 0.8;
  ringGroup.add(ring1, ring2);
  ringGroup.position.set(0, 1.44, 0);
  group.add(ringGroup);
  animations.alchemyRings.push(ringGroup);

  const crystalBaseY = 1.44;
  const crystal = place(group, new THREE.OctahedronGeometry(0.1, 0), crystalMat, 0, crystalBaseY, 0, false, false);
  animations.alchemyCrystals.push({ mesh: crystal, baseY: crystalBaseY, phase: tile.row + tile.column });

  // Alchemist's glowing flasks on side stone ledge
  place(group, new THREE.BoxGeometry(0.26, 0.1, 0.16), darkStone, 0.24, 0.14, 0.24);
  place(group, new THREE.SphereGeometry(0.048, 8, 6), crystalMat, 0.19, 0.23, 0.24, false, false);
  place(group, new THREE.SphereGeometry(0.042, 8, 6), potionViolet, 0.29, 0.225, 0.24, false, false);
  return group;
}
