import * as THREE from 'three';
import { TERRAINS } from '../game/game-data';
import { TerrainKey } from '../game/game.models';

/** The ground under snow. Each terrain keeps a hint of its own colour, so it still tells where a card can go. */
const WINTER_GROUND: Record<TerrainKey, number> = {
  coast: 0xcfb98a, meadow: 0xdfeef0, forest: 0x6fa594, mountain: 0x8c9cb0, iron_vein: 0xb39a80, fertile: 0xe2c06a, canal: 0x3f8fae,
};

export function groundColor(terrain: TerrainKey, winter: boolean): number {
  return winter ? WINTER_GROUND[terrain] : TERRAINS[terrain].color;
}

export interface Atmosphere { sky: string; light: string; ground: string; sun: number; ambient: number }

/** Colder skies, and less light than in summer, since snow throws most of it back. */
export const WINTER_SKIES: Record<'day' | 'dusk' | 'night', Atmosphere> = {
  day: { sky: '#bcd3e2', light: '#e6f0fb', ground: '#5d7080', sun: 2.3, ambient: 1.45 },
  dusk: { sky: '#b98fa6', light: '#f3c3ae', ground: '#57506a', sun: 1.35, ambient: 1.05 },
  night: { sky: '#13233c', light: '#7f9cc4', ground: '#1b2b44', sun: 0.45, ambient: 0.7 },
};

export const WINTER_SEA = { open: 0x2f7590, tileA: 0x30809c, tileB: 0x3a8ba7, bed: 0x265f7a };

/** Lays snow on whatever faces upwards, wherever the model stands or turns. */
function laySnow(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    float snowUp = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 0.97), smoothstep(0.4, 0.72, snowUp) * 0.82);`);
}

/**
 * Lays snow on the upper part of every tier of branches, with an uneven lower edge. Branches are too steep for laySnow.
 * It reads the cone's own texture coordinates: around the tree, and up from the hem to the tip.
 */
function laySnowOnBranches(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vBranch;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBranch = uv;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vBranch;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    float snowHem = 0.4 + 0.13 * sin(vBranch.x * 37.7);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.95, 0.99), smoothstep(snowHem - 0.04, snowHem + 0.04, vBranch.y) * 0.95);`);
}

/** Puts snow on a model. Lit windows, glass and polished metal stay clean. */
export function snowOn(model: THREE.Object3D): void {
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material;
    if (!(material instanceof THREE.MeshStandardMaterial) || material.transparent || material.metalness >= 0.5 || material.emissive.getHex()) return;
    material.onBeforeCompile = material.userData['branches'] ? laySnowOnBranches : laySnow;
  });
}

/** Ice floes on the open sea around the island. The edge is how far out the sea is clear of the board. */
export function iceFloes(edge: number): THREE.Group {
  const group = new THREE.Group();
  const ice = new THREE.MeshStandardMaterial({ color: 0xe4f1f8, roughness: 0.6, flatShading: true });
  for (let index = 0; index < 34; index += 1) {
    const size = 0.22 + ((index * 7) % 10) * 0.05;
    const floe = new THREE.Mesh(new THREE.CylinderGeometry(size, size * 1.08, 0.09, 5 + (index % 3)), ice);
    const angle = index * 2.4;
    const reach = edge + size + ((index * 13) % 17) * 0.28;
    floe.position.set(Math.cos(angle) * reach, -0.12, Math.sin(angle) * reach);
    floe.rotation.y = index;
    floe.scale.z = 0.65 + (index % 4) * 0.1;
    floe.receiveShadow = true;
    group.add(floe);
  }
  return group;
}

const FLAKES = 420;
const CEILING = 12;

/** Snow falling over the island. */
export class Snowfall {
  readonly layer: THREE.Points;
  private readonly spots = new Float32Array(FLAKES * 3);
  private readonly material: THREE.PointsMaterial;
  private readonly day = new THREE.Color(0xffffff);
  private readonly night = new THREE.Color(0x9fb4d4);

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.spots, 3));
    this.material = new THREE.PointsMaterial({ map: flakeTexture(), size: 0.2, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
    this.layer = new THREE.Points(geometry, this.material);
    // The flakes move without the geometry's bounds following them.
    this.layer.frustumCulled = false;
    this.layer.renderOrder = 5;
  }

  /** The reach is how far out from the middle of the island it snows; night goes from 0 to 1. */
  update(time: number, reach: number, night: number): void {
    const seconds = time / 1000;
    for (let index = 0; index < FLAKES; index += 1) {
      // Golden-ratio steps spread the flakes evenly without any pattern showing.
      const across = (index * 0.618034) % 1;
      const along = (index * 0.754878) % 1;
      const fall = (index * 0.569840 + seconds * (0.055 + (index % 7) * 0.007)) % 1;
      this.spots[index * 3] = (across * 2 - 1) * reach + Math.sin(seconds * 0.6 + index) * 0.35;
      this.spots[index * 3 + 1] = CEILING * (1 - fall);
      this.spots[index * 3 + 2] = (along * 2 - 1) * reach + Math.cos(seconds * 0.45 + index * 1.7) * 0.35;
    }
    this.layer.geometry.getAttribute('position').needsUpdate = true;
    this.material.color.lerpColors(this.day, this.night, night);
  }

  dispose(): void {
    this.layer.removeFromParent();
    this.layer.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}

function flakeTexture(): THREE.Texture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const soft = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  soft.addColorStop(0, 'rgba(255, 255, 255, 1)');
  soft.addColorStop(0.45, 'rgba(255, 255, 255, 0.85)');
  soft.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = soft;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}
