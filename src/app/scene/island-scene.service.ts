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
  private readonly placementLayer = new THREE.Group();
  private readonly placementMarkers: THREE.LineLoop[] = [];
  private readonly buildingSignatures = new Map<number, string>();
  private readonly entranceAnimations: { group: THREE.Group; baseY: number; scale: number; startedAt: number }[] = [];
  private readonly windmillRotors: THREE.Group[] = [];
  private readonly cropStalks: { mesh: THREE.Mesh; phase: number }[] = [];
  private readonly waveRings: { mesh: THREE.Mesh; phase: number }[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private resizeObserver?: ResizeObserver;
  private onSelect?: (row: number, column: number) => void;
  private lastPointer = { x: 0, y: 0 };
  private lighthouseBeam?: THREE.Group;
  private previousFrameTime = 0;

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
    this.rememberBuildingSignatures(state);
    this.scene.add(this.buildingLayer);
    this.scene.add(this.placementLayer);
    this.sync(state, null, null);
    this.previousFrameTime = 0;
    this.renderer.setAnimationLoop((time) => {
      const deltaSeconds = this.previousFrameTime ? Math.min((time - this.previousFrameTime) / 1000, 0.05) : 0;
      this.previousFrameTime = time;
      this.controls?.update();
      if (this.lighthouseBeam) this.lighthouseBeam.rotation.y += deltaSeconds * 0.22;
      this.windmillRotors.forEach((rotor) => { rotor.rotation.z += deltaSeconds * 0.75; });
      this.cropStalks.forEach(({ mesh, phase }) => { mesh.rotation.z = Math.sin(time * 0.0015 + phase) * 0.07; });
      this.updateEntranceAnimations(time);
      this.updatePlacementMarkers(time);
      this.updateWaveRings(time);
      this.renderer?.render(this.scene!, this.camera!);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
  }

  sync(
    state: GameState,
    selected: { row: number; column: number } | null,
    cardType: BuildingType | null,
    canPlaceAt?: (row: number, column: number) => boolean,
  ): void {
    if (!this.scene) return;
    this.clearPlacementMarkers();
    state.grid.forEach((row) => row.forEach((tile) => {
      const mesh = this.tileMeshes[tile.row * GRID_SIZE + tile.column];
      const material = mesh.material as THREE.MeshStandardMaterial;
      const canPlace = !!cardType && !!canPlaceAt?.(tile.row, tile.column);
      const isSelected = selected?.row === tile.row && selected.column === tile.column;
      const color = isSelected ? 0xf0c66c : canPlace ? 0xd8bd79 : TERRAINS[tile.terrain].color;
      material.color.setHex(color);
      material.emissive.setHex(canPlace ? 0x705124 : 0x000000);
      material.emissiveIntensity = canPlace ? 0.3 : 0;
      if (canPlace) this.addPlacementMarker(tile, mesh);
    }));
    this.clearBuildings();
    for (const row of state.grid) for (const tile of row) {
      if (tile.building) {
        const key = tile.row * GRID_SIZE + tile.column;
        const signature = `${tile.building.type}:${tile.building.level}`;
        const animate = this.buildingSignatures.get(key) !== signature;
        this.addBuilding(tile, tile.building.type, tile.building.level, animate);
      }
      else if (tile.terrain === 'forest') this.addForest(tile);
    }
    this.rememberBuildingSignatures(state);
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
    this.clearPlacementMarkers();
    this.scene?.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.renderer?.dispose();
    this.tileMeshes.length = 0;
    this.placementMarkers.length = 0;
    this.buildingSignatures.clear();
    this.entranceAnimations.length = 0;
    this.windmillRotors.length = 0;
    this.cropStalks.length = 0;
    this.waveRings.length = 0;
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

    const shoreFoam = new THREE.Mesh(
      new THREE.RingGeometry(5.08, 5.16, 96),
      new THREE.MeshBasicMaterial({ color: 0xd8e9d8, transparent: true, opacity: 0.58, side: THREE.DoubleSide }),
    );
    shoreFoam.rotation.x = -Math.PI / 2;
    shoreFoam.position.y = 0.102;
    this.scene!.add(shoreFoam);

    for (let index = 0; index < 3; index += 1) {
      const ripple = new THREE.Mesh(
        new THREE.RingGeometry(5.78, 5.82, 96),
        new THREE.MeshBasicMaterial({ color: 0xb9e0d7, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false }),
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = -0.205 + index * 0.001;
      ripple.scale.setScalar(0.96 + index * 0.045);
      this.scene!.add(ripple);
      this.waveRings.push({ mesh: ripple, phase: index / 3 });
    }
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

  private addBuilding(tile: IslandTile, type: BuildingType, level: number, animate = false): void {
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
      beam.position.y = 1.23 + level * 0.06;
      beam.add(cone);
      group.add(beam);
      const beaconLight = new THREE.PointLight(0xffd579, 2.4, 6, 2);
      beaconLight.position.y = 1.23 + level * 0.06;
      group.add(beaconLight);
      this.lighthouseBeam = beam;
    } else if (type === 'windmill') {
      position(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.23, 0.7, 8), stone), 0, 0.38, 0);
      const sails = new THREE.Group();
      for (let index = 0; index < 4; index += 1) {
        const angle = index * Math.PI / 2;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.48, 0.045), mat(0xf0ead8));
        blade.position.set(Math.sin(angle) * 0.32, Math.cos(angle) * 0.32, 0);
        blade.rotation.z = -angle;
        sails.add(blade);
      }
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), mat(0xd8c391, 0.38));
      hub.position.z = 0.04;
      sails.add(hub);
      sails.position.set(0, 0.66, 0.14);
      group.add(sails);
      this.windmillRotors.push(sails);
    } else {
      const width = type === 'harbor' ? 0.75 : 0.56;
      position(new THREE.Mesh(new THREE.BoxGeometry(width, 0.42, 0.52), type === 'quarry' || type === 'alchemy_tower' ? stone : wood), 0, 0.25, 0);
      if (type === 'woodcutter') {
        position(new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.32, 4), mat(0x47754f)), 0, 0.61, 0);
      } else if (type === 'wheat_farm') {
        for (let index = 0; index < 5; index += 1) {
          const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.36, 5), mat(0xd9ae43));
          position(stalk, -0.2 + index * 0.1, 0.4, -0.07 + (index % 2) * 0.14);
          this.cropStalks.push({ mesh: stalk, phase: index * 0.82 });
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
    const scale = 1 + (level - 1) * 0.08;
    group.scale.setScalar(animate ? scale * 0.08 : scale);
    group.position.set((tile.column - CENTER_INDEX) * 1.12, baseY - (animate ? 0.42 : 0), (tile.row - CENTER_INDEX) * 1.12);
    this.buildingLayer.add(group);
    if (animate) this.entranceAnimations.push({ group, baseY, scale, startedAt: performance.now() });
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
    this.entranceAnimations.length = 0;
    this.windmillRotors.length = 0;
    this.cropStalks.length = 0;
  }

  private addPlacementMarker(tile: IslandTile, tileMesh: THREE.Mesh): void {
    const points = [
      new THREE.Vector3(-0.49, 0, -0.49),
      new THREE.Vector3(0.49, 0, -0.49),
      new THREE.Vector3(0.49, 0, 0.49),
      new THREE.Vector3(-0.49, 0, 0.49),
    ];
    const marker = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, depthTest: true }),
    );
    marker.position.set(
      tileMesh.position.x,
      tileMesh.position.y + TERRAINS[tile.terrain].height / 2 + 0.012,
      tileMesh.position.z,
    );
    marker.userData['phase'] = (tile.row * GRID_SIZE + tile.column) * 0.17;
    this.placementLayer.add(marker);
    this.placementMarkers.push(marker);
  }

  private clearPlacementMarkers(): void {
    this.placementMarkers.forEach((marker) => {
      marker.geometry.dispose();
      (marker.material as THREE.Material).dispose();
    });
    this.placementLayer.clear();
    this.placementMarkers.length = 0;
  }

  private updatePlacementMarkers(time: number): void {
    for (const marker of this.placementMarkers) {
      const material = marker.material as THREE.LineBasicMaterial;
      material.opacity = 0.58 + (Math.sin(time * 0.004 + marker.userData['phase']) + 1) * 0.18;
    }
  }

  private rememberBuildingSignatures(state: GameState): void {
    this.buildingSignatures.clear();
    for (const row of state.grid) for (const tile of row) {
      const signature = tile.building ? `${tile.building.type}:${tile.building.level}` : '';
      this.buildingSignatures.set(tile.row * GRID_SIZE + tile.column, signature);
    }
  }

  private updateEntranceAnimations(time: number): void {
    for (let index = this.entranceAnimations.length - 1; index >= 0; index -= 1) {
      const entrance = this.entranceAnimations[index];
      const progress = Math.min(1, (time - entrance.startedAt) / 520);
      const offset = progress - 1;
      const bounce = 1 + 2.70158 * offset ** 3 + 1.70158 * offset ** 2;
      entrance.group.scale.setScalar(entrance.scale * bounce);
      entrance.group.position.y = entrance.baseY - 0.42 * (1 - progress) + Math.sin(progress * Math.PI) * 0.09;
      entrance.group.rotation.y = (1 - progress) * 0.32;
      if (progress === 1) {
        entrance.group.scale.setScalar(entrance.scale);
        entrance.group.position.y = entrance.baseY;
        entrance.group.rotation.y = 0;
        this.entranceAnimations.splice(index, 1);
      }
    }
  }

  private updateWaveRings(time: number): void {
    for (const { mesh, phase } of this.waveRings) {
      const progress = (time / 4800 + phase) % 1;
      mesh.scale.setScalar(0.98 + progress * 0.16);
      (mesh.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.22;
    }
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
