import * as THREE from 'three';
import { lightningBolt } from './battle-effects';
import { getSmokeTexture } from './island-models';

const CLOUDS = 26;
/** Milliseconds between two flashes far away, at least, and how much longer it may take. */
const FLASH_EVERY = 2600;
const FLASH_SPREAD = 2400;
const FLASH_LASTS = 420;
/** A screen narrower than this has panels over the far shore, where the clouds are on a wide one. */
const NARROW = 0.85;
/** The part of the screen's height between the panels at the top and the cards at the bottom, from 1 at the top to -1. */
const OPEN_TOP = 0.45;
const OPEN_BOTTOM = -0.6;
const FLASH_COLOR = new THREE.Color(0xe6d4ff);

interface Cloud { sprite: THREE.Sprite; angle: number; reach: number; height: number; color: THREE.Color }

/** Purple clouds around the island, with lightning far out at sea, while doomsday weather is on its way. */
export class DoomSky {
  readonly layer = new THREE.Group();
  active = false;
  /** Set where flashes and drifting clouds are unwanted. */
  calm = false;
  /** How much light the far lightning throws on the island right now, 0 to 1. */
  flash = 0;
  private readonly clouds: Cloud[] = [];
  private bolt: { group: THREE.Group; cloud: Cloud; since: number } | null = null;
  private nextFlash = 0;
  private level = 0;
  private last = 0;
  private readonly spot = new THREE.Vector3();

  constructor() {
    this.layer.visible = false;
    const texture = getSmokeTexture();
    if (!texture) return;
    for (let index = 0; index < CLOUDS; index += 1) {
      const color = new THREE.Color([0x4a2f72, 0x6b4699, 0x352456][index % 3]);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: color.clone(), transparent: true, opacity: 0, depthWrite: false, fog: false }));
      sprite.renderOrder = 6;
      sprite.scale.set(7 + (index % 4) * 1.3, 4.2 + (index % 3) * 0.7, 1);
      this.layer.add(sprite);
      this.clouds.push({ sprite, angle: index / CLOUDS * Math.PI * 2, reach: (index % 3) * 1.5, height: 1.6 + (index % 4) * 0.7, color });
    }
  }

  /** The edge is how far from the middle of the island the shore is. */
  update(time: number, camera: THREE.PerspectiveCamera, edge: number): void {
    const delta = Math.min(80, Math.max(0, time - this.last));
    this.last = time;
    this.level += ((this.active ? 1 : 0) - this.level) * Math.min(1, delta * 0.002);
    this.layer.visible = this.active || this.level > 0.02;
    if (!this.layer.visible) { this.dropBolt(); return; }
    const flat = Math.hypot(camera.position.x, camera.position.z) || 1;
    const narrow = camera.aspect < NARROW;
    for (const cloud of this.clouds) {
      const angle = cloud.angle + (this.calm ? 0 : time * 0.00001);
      const reach = edge + 2.6 + cloud.reach;
      cloud.sprite.position.set(Math.cos(angle) * reach, cloud.height, Math.sin(angle) * reach);
      const behind = -(cloud.sprite.position.x * camera.position.x + cloud.sprite.position.z * camera.position.z) / (flat * reach);
      // Clouds between the camera and the island would hide the board. On a narrow screen that is where the open sea
      // is, so there they lie low over the water instead.
      const far = THREE.MathUtils.smoothstep(behind, -0.55, 0.1);
      if (narrow) {
        const near = edge + 0.9 + cloud.reach * 0.6;
        cloud.sprite.position.multiplyScalar(THREE.MathUtils.lerp(near / reach, 1, far));
        cloud.sprite.position.y = THREE.MathUtils.lerp(0.3, cloud.height, far);
      }
      // The sea would cut a low cloud off along a straight line.
      cloud.sprite.material.depthTest = !narrow || far > 0.5;
      cloud.sprite.material.opacity = this.level * 0.85 * (narrow ? 1 : far);
      cloud.sprite.material.color.copy(cloud.color);
    }
    this.thunder(time, camera, narrow);
  }

  private thunder(time: number, camera: THREE.Camera, narrow: boolean): void {
    if (this.calm || !this.active) { this.dropBolt(); return; }
    if (!this.nextFlash) this.nextFlash = time + 900;
    if (!this.bolt && time >= this.nextFlash) {
      const seen = this.clouds.filter(({ sprite }) => sprite.material.opacity > this.level * 0.7);
      const open = seen.filter(({ sprite }) => {
        const { x, y } = this.spot.copy(sprite.position).project(camera);
        return Math.abs(x) < 0.7 && y < OPEN_TOP && y > OPEN_BOTTOM;
      });
      const choice = open.length ? open : seen;
      const cloud = choice[Math.floor(Math.random() * choice.length)];
      this.nextFlash = time + FLASH_EVERY + Math.random() * FLASH_SPREAD;
      if (!cloud) return;
      const { x, z } = cloud.sprite.position;
      const group = lightningBolt(new THREE.Vector3(x, 0, z), 0xb48cff, narrow ? 4.6 : cloud.height + 0.6, narrow ? 1.1 : 0.7);
      // In front of its own cloud, which may lie between it and the camera.
      group.traverse((child) => { child.renderOrder = 7; });
      this.layer.add(group);
      this.bolt = { group, cloud, since: time };
    }
    if (!this.bolt) return;
    const progress = (time - this.bolt.since) / FLASH_LASTS;
    if (progress >= 1) { this.dropBolt(); return; }
    this.bolt.group.visible = progress < 0.5;
    this.flash = 1 - progress;
    this.bolt.cloud.sprite.material.color.lerp(FLASH_COLOR, this.flash);
  }

  private dropBolt(): void {
    this.flash = 0;
    if (!this.bolt) return;
    this.bolt.group.removeFromParent();
    this.bolt.group.traverse((child) => {
      if (child instanceof THREE.Mesh) { child.geometry.dispose(); (child.material as THREE.Material).dispose(); }
    });
    this.bolt = null;
  }
}
