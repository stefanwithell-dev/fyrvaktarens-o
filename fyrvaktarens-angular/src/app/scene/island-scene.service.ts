import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BUILDINGS, CENTER_INDEX, GRID_SIZE, TERRAINS } from '../game/game-data';
import { BuildingType, GameState, IslandTile, TerrainKey } from '../game/game.models';

@Injectable({ providedIn: 'root' })
export class IslandSceneService {
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private renderer?: THREE.WebGLRenderer;
  private controls?: OrbitControls;
  private canvas?: HTMLCanvasElement;
  private readonly tileMeshes: THREE.Mesh[] = [];
  private readonly buildingLayer = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private resizeObserver?: ResizeObserver;
  private onSelect?: (row: number, column: number) => void;
  private lastPointer = { x: 0, y: 0 };
  private lighthouseBeam?: THREE.Group;

  initialize(canvas: HTMLCanvasElement, state: GameState, onSelect: (row: number, column: number) => void): void {
    this.dispose();
    this.canvas = canvas;
    this.onSelect = onSelect;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a6d1d2');
    this.scene.fog = new THREE.Fog('#a6d1d2', 17, 34);

    const bounds = canvas.getBoundingClientRect();
    this.camera = new THREE.PerspectiveCamera(36, Math.max(bounds.width, 1) / Math.max(bounds.height, 1), 0.1, 100);
    this.camera.position.set(8.6, 9.2, 10.4);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(Math.max(bounds.width, 1), Math.max(bounds.height, 1), false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.2, 0.2);
    this.controls.enableDamping = true;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 18;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.scene.add(new THREE.HemisphereLight(0xe4f6f1, 0x42594e, 2.2));
    const sun = new THREE.DirectionalLight(0xffedc4, 3.2);
    sun.position.set(-5, 12, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    this.scene.add(sun);
    this.addWater();
    this.createBoard(state);
    this.scene.add(this.buildingLayer);
    this.sync(state, null, null);
    this.renderer.setAnimationLoop(() => {
      this.controls?.update();
      if (this.lighthouseBeam) this.lighthouseBeam.rotation.y += 0.004;
      this.renderer?.render(this.scene!, this.camera!);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
  }

  sync(state: GameState, selected: { row: number; column: number } | null, cardType: BuildingType | null): void {
    if (!this.scene) return;
    state.grid.forEach((row) => row.forEach((tile) => {
      const mesh = this.tileMeshes[tile.row * GRID_SIZE + tile.column];
      const material = mesh.material as THREE.MeshStandardMaterial;
      const matching = cardType ? BUILDINGS[cardType].terrains.includes(tile.terrain) : false;
      const isSelected = selected?.row === tile.row && selected.column === tile.column;
      const color = isSelected ? 0xf0c66c : matching && !tile.building ? 0x84c8a4 : TERRAINS[tile.terrain].color;
      material.color.setHex(color);
      material.emissive.setHex(matching && !tile.building ? 0x123522 : 0x000000);
      material.emissiveIntensity = matching && !tile.building ? 0.18 : 0;
    }));
    this.clearBuildings();
    for (const row of state.grid) for (const tile of row) {
      if (tile.building) this.addBuilding(tile, tile.building.type, tile.building.level);
      else if (tile.terrain === 'forest') this.addForest(tile);
    }
  }

  resetView(): void {
    this.camera?.position.set(8.6, 9.2, 10.4);
    this.controls?.target.set(0, 0.2, 0.2);
    this.controls?.update();
  }

  projectTile(row: number, column: number): { x: number; y: number } | null {
    const mesh = this.tileMeshes[row * GRID_SIZE + column];
    if (!mesh || !this.camera || !this.canvas) return null;
    const point = new THREE.Vector3(mesh.position.x, mesh.position.y + 0.28, mesh.position.z);
    point.project(this.camera);
    const bounds = this.canvas.getBoundingClientRect();
    return {
      x: bounds.left + (point.x * 0.5 + 0.5) * bounds.width,
      y: bounds.top + (-point.y * 0.5 + 0.5) * bounds.height,
    };
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    if (this.canvas) {
      this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
      this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    }
    this.renderer?.setAnimationLoop(null);
    this.controls?.dispose();
    this.scene?.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.renderer?.dispose();
    this.tileMeshes.length = 0;
    this.scene = undefined;
    this.renderer = undefined;
    this.camera = undefined;
    this.controls = undefined;
    this.canvas = undefined;
    this.lighthouseBeam = undefined;
  }

  private addWater(): void {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: 0x398f9e, roughness: 0.34, metalness: 0.12 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.22;
    water.receiveShadow = true;
    this.scene!.add(water);
  }

  private createBoard(state: GameState): void {
    this.tileMeshes.length = 0;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(5.55, 5.78, 0.32, 64),
      new THREE.MeshStandardMaterial({ color: 0x655f4c, roughness: 0.92 }),
    );
    base.position.y = -0.06;
    base.receiveShadow = true;
    this.scene!.add(base);
    for (const row of state.grid) for (const tile of row) {
      const height = TERRAINS[tile.terrain].height;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.04, height, 1.04),
        new THREE.MeshStandardMaterial({ color: TERRAINS[tile.terrain].color, roughness: 0.88 }),
      );
      mesh.position.set((tile.column - CENTER_INDEX) * 1.12, height / 2 + 0.1, (tile.row - CENTER_INDEX) * 1.12);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { row: tile.row, column: tile.column };
      this.tileMeshes.push(mesh);
      this.scene!.add(mesh);
    }
  }

  private addBuilding(tile: IslandTile, type: BuildingType, level: number): void {
    const group = new THREE.Group();
    const baseY = TERRAINS[tile.terrain].height + 0.1;
    const mat = (color: number, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
    const wood = mat(0x875a37);
    const stone = mat(0x89949a);
    const roof = mat(0x873f36);
    const position = (mesh: THREE.Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      group.add(mesh);
    };

    if (type === 'lighthouse') {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 1.05 + level * 0.06, 12), mat(0xf1e8d2));
      position(tower, 0, 0.62, 0);
      for (let stripe = 0; stripe < 3; stripe += 1) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.23 - stripe * 0.025, 0.25 - stripe * 0.025, 0.14, 12), mat(0xb94338));
        position(band, 0, 0.3 + stripe * 0.27, 0);
      }
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.2, 12), new THREE.MeshStandardMaterial({ color: 0xffdf83, emissive: 0xe7a83d, emissiveIntensity: 1.3 }));
      position(lantern, 0, 1.23 + level * 0.06, 0);
      const beam = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 2.8, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe6a1, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
      cone.rotation.x = Math.PI / 2;
      cone.position.z = 1.25;
      beam.position.y = 1.23 + level * 0.06;
      beam.add(cone);
      group.add(beam);
      this.lighthouseBeam = beam;
    } else if (type === 'windmill') {
      position(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.23, 0.7, 8), stone), 0, 0.38, 0);
      const sails = new THREE.Group();
      for (let index = 0; index < 4; index += 1) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 0.035), mat(0xf0ead8));
        blade.position.y = 0.31;
        blade.rotation.z = index * Math.PI / 2;
        sails.add(blade);
      }
      sails.position.set(0, 0.66, 0.14);
      group.add(sails);
    } else {
      const width = type === 'harbor' ? 0.75 : 0.56;
      position(new THREE.Mesh(new THREE.BoxGeometry(width, 0.42, 0.52), type === 'quarry' || type === 'alchemy_tower' ? stone : wood), 0, 0.25, 0);
      if (type === 'woodcutter') {
        position(new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.32, 4), mat(0x47754f)), 0, 0.61, 0);
      } else if (type === 'wheat_farm') {
        for (let index = 0; index < 5; index += 1) {
          position(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.36, 5), mat(0xd9ae43)), -0.2 + index * 0.1, 0.4, -0.07 + (index % 2) * 0.14);
        }
      } else if (type === 'iron_mine') {
        position(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.06), mat(0x332f2c)), 0, 0.36, 0.27);
      } else if (type === 'harbor') {
        position(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), wood), 0.25, 0.55, 0);
      } else if (type === 'alchemy_tower') {
        position(new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.44, 6), mat(0x4a8790)), 0, 0.7, 0);
      } else {
        position(new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.3, 4), roof), 0, 0.6, 0);
      }
    }
    group.scale.setScalar(1 + (level - 1) * 0.08);
    group.position.set((tile.column - CENTER_INDEX) * 1.12, baseY, (tile.row - CENTER_INDEX) * 1.12);
    this.buildingLayer.add(group);
  }

  private addForest(tile: IslandTile): void {
    const group = new THREE.Group();
    const green = new THREE.MeshStandardMaterial({ color: 0x235b43, roughness: 0.9 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.25, 6), new THREE.MeshStandardMaterial({ color: 0x755338 }));
    trunk.position.y = 0.2;
    group.add(trunk);
    for (let level = 0; level < 2; level += 1) {
      const leaves = new THREE.Mesh(new THREE.ConeGeometry(0.19 - level * 0.035, 0.42, 7), green);
      leaves.position.y = 0.43 + level * 0.2;
      leaves.castShadow = true;
      group.add(leaves);
    }
    group.position.set((tile.column - CENTER_INDEX) * 1.12 - 0.2, TERRAINS[tile.terrain].height + 0.1, (tile.row - CENTER_INDEX) * 1.12 - 0.18);
    this.buildingLayer.add(group);
  }

  private clearBuildings(): void {
    this.buildingLayer.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material.dispose());
    });
    this.buildingLayer.clear();
    this.lighthouseBeam = undefined;
  }

  private resize(): void {
    if (!this.canvas || !this.camera || !this.renderer) return;
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.lastPointer = { x: event.clientX, y: event.clientY };
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.canvas || !this.camera || Math.hypot(event.clientX - this.lastPointer.x, event.clientY - this.lastPointer.y) > 5) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.tileMeshes, false)[0];
    if (hit) this.onSelect?.(hit.object.userData['row'] as number, hit.object.userData['column'] as number);
  };
}
