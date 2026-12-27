import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TERRAINS } from '../game/game-data';
import { BuildingType, GameState, IslandTile } from '../game/game.models';
import { chargesLeft, fogLeft, researchAct, lighthouseHearts } from '../game/duel-data';
import { AttackShot, BoardSpot, CanalIslet, DoomHit, DuelGameState, DuelPlayerId, IsletStation } from '../game/duel.models';
import { BattleEffects, BattleShot, firstStop } from './battle-effects';
import { DoomSky } from './doom-sky';
import { BoardDie, DiceCues } from './dice-roller';
import { CameraView, LaserCues, LaserScene } from './laser-scene';
import { waterRoute } from './water-route';
import { isWinter } from '../season';
import { groundColor, iceFloes, snowOn, Snowfall, WINTER_SEA, WINTER_SKIES } from './winter';
type SceneState = GameState | DuelGameState;
import { addDamage, getTargetSign,
  NightGlow,
  SceneModelAnimations,
  buildBuildingModel,
  buildStationModel,
  buildTerrainProps,
  createModelAnimations,
  getSmokeTexture,
  ModelPlacement,
  SEAT_COLORS,
} from './island-models';

/** Ground tint under each seat's buildings. */
const SEAT_TINTS: Record<string, number> = { player: 0x2d7657, cpu: 0xb35e3e, cpu2: 0x3b6aa8, cpu3: 0x7a4f9e };

type EntranceKind = 'build' | 'upgrade' | 'refresh';

interface EntranceAnimation {
  group: THREE.Group;
  baseY: number;
  scale: number;
  /** The model's own facing (bridges on the round island), kept while it twists into place. */
  baseRotation: number;
  startedAt: number;
  kind: EntranceKind;
  row: number;
  column: number;
  scaffold?: THREE.Group;
  dust: { sprite: THREE.Sprite; angle: number }[];
  burst: boolean;
}

/** Side colour of each terrain block: earth under grass, rock under stone, darker sand under the beach. */
const TERRAIN_SIDES: Record<string, number> = {
  meadow: 0x6e5035, forest: 0x5a4230, fertile: 0x7a5a36, coast: 0xb09a68, mountain: 0x5d6570, iron_vein: 0x6b5848, canal: 0x56656c,
};

/** Map key for a tile. Boards are at most 100 tiles wide; the building models use the same key. */
const KEY_STRIDE = 100;
const tileKey = (row: number, column: number) => row * KEY_STRIDE + column;

interface PlacementBeacon {
  mesh: THREE.Mesh;
  baseY: number;
  phase: number;
}

interface PlacementPad {
  mesh: THREE.Mesh;
  phase: number;
}

interface EffectBurst {
  ring: THREE.Mesh;
  motes: { mesh: THREE.Mesh; angle: number; radius: number; baseY: number; speed: number }[];
  startedAt: number;
  duration: number;
}

/** How many pixels from a crosshair a tap may land. */
const TARGET_REACH = 30;

/** From the ground to the lantern of a lighthouse. */
const lanternHeight = (level: number): number => (1.35 + level * 0.06) * (1 + (level - 1) * 0.08);

@Injectable({ providedIn: 'root' })
export class IslandSceneService {
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private renderer?: THREE.WebGLRenderer;
  private controls?: OrbitControls;
  private portraitView = false;
  private scaffold?: THREE.Group;
  private canvas?: HTMLCanvasElement;
  private envTexture?: THREE.Texture;
  /** Tile meshes by tileKey. Sea tiles have none, so the array has holes. */
  private readonly tileMeshes: THREE.Mesh[] = [];
  /** Size of the current board and its middle, in tiles. */
  private gridSize = 10;
  private center = 4.5;
  private readonly buildingLayer = new THREE.Group();
  /** Island bed, terrain tiles, water tiles, quays and islets. Rebuilt when a new match brings a new board. */
  private readonly boardLayer = new THREE.Group();
  private boardSignature = '';
  /** On the round island: unit vector (scene x, z) from the centre towards the human's lighthouse. */
  private homeDirection: { x: number; z: number } | null = null;
  private readonly placementLayer = new THREE.Group();
  private readonly hoverLayer = new THREE.Group();
  private readonly lightLayer = new THREE.Group();
  private lightSignature = '';
  private paused = false;
  private onHover?: (tile: { row: number; column: number } | null) => void;
  private readonly effectLayer = new THREE.Group();
  private readonly battle = new BattleEffects();
  private doomSky?: DoomSky;
  /** Snow, ice and colder light during the winter months. */
  private readonly winter = isWinter();
  private snowfall?: Snowfall;
  /** The storm sky last asked for. It may be asked for before the scene exists, as when a saved match is opened at night. */
  private doomWanted = { active: false, calm: false };
  /** The close-up of the lighthouse as it fires. Made the first time it is needed. */
  private laser?: LaserScene;
  /** The die lying or rolling on top of the board. */
  private die?: BoardDie;
  private readonly placementPads: PlacementPad[] = [];
  private readonly placementBeacons: PlacementBeacon[] = [];
  /** The crosshairs over buildings while a weapon aims. */
  private readonly targetSights: { sprite: THREE.Sprite; row: number; column: number; phase: number }[] = [];
  private readonly buildingSignatures = new Map<number, string>();
  private readonly entranceAnimations: EntranceAnimation[] = [];
  private readonly tileGeometries = new Map<string, THREE.BufferGeometry>();
  private nightActive: (row: number, column: number) => boolean = () => false;
  private glowByKey = new Map<number, NightGlow>();
  private readonly nightActiveCache = new Map<number, boolean>();
  private readonly effectBursts: EffectBurst[] = [];
  private readonly waveRings: { mesh: THREE.Mesh; phase: number }[] = [];
  private readonly waterTiles: { mesh: THREE.Mesh; baseX: number; baseZ: number; baseY: number }[] = [];
  private shoreFoamGroup?: THREE.Group;
  /** Owner flags on the contested canal islets. */
  private readonly isletFlags: { name: string; flag: THREE.Mesh; material: THREE.MeshStandardMaterial; phase: number; group: THREE.Group; station: string }[] = [];
  private modelAnimations: SceneModelAnimations = createModelAnimations();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private resizeObserver?: ResizeObserver;
  private onSelect?: (row: number, column: number) => void;
  private lastPointer = { x: 0, y: 0 };
  private previousFrameTime = 0;

  private hoveredTile: { row: number; column: number } | null = null;
  private lastGridSignature = '';
  private latestState?: SceneState;
  private latestCardType: BuildingType | null = null;
  private latestCanPlaceAt?: (row: number, column: number) => boolean;
  private latestMatchesTerrain?: (row: number, column: number) => boolean;
  private hemisphereLight?: THREE.HemisphereLight;
  private sunLight?: THREE.DirectionalLight;
  private readonly targetBackground = new THREE.Color('#a6d1d2');
  private readonly targetFog = new THREE.Color('#a6d1d2');
  private readonly targetSky = new THREE.Color(0xe4f6f1);
  private readonly targetGround = new THREE.Color(0x42594e);
  private targetSunIntensity = 3;
  private targetHemisphereIntensity = 1.9;
  private targetNightFactor = 0;
  private currentNightFactor = 0;

  initialize(canvas: HTMLCanvasElement, state: SceneState, onSelect: (row: number, column: number) => void): void {
    this.dispose();
    this.canvas = canvas;
    this.onSelect = onSelect;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a6d1d2');
    this.scene.fog = new THREE.Fog('#a6d1d2', 30, 58);

    const bounds = canvas.getBoundingClientRect();
    this.camera = new THREE.PerspectiveCamera(36, Math.max(bounds.width, 1) / Math.max(bounds.height, 1), 0.1, 100);
    this.camera.position.set(12, 14, 16);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(Math.max(bounds.width, 1), Math.max(bounds.height, 1), false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.45;
    roomEnv.dispose();
    pmremGenerator.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.2, 0.2);
    this.controls.enableDamping = true;
    // Dragging with the left button moves the view and the right button turns it. Touch is unaffected.
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.minDistance = 11;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.hemisphereLight = new THREE.HemisphereLight(0xe4f6f1, 0x42594e, 1.9);
    this.scene.add(this.hemisphereLight);
    const sun = new THREE.DirectionalLight(0xffedc4, 3.0);
    this.sunLight = sun;
    sun.position.set(-5, 12, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    this.addWater();
    this.scene.add(this.boardLayer);
    this.createBoard(state);
    this.rememberBuildingSignatures(state);
    this.scene.add(this.buildingLayer);
    this.scene.add(this.placementLayer);
    this.scene.add(this.hoverLayer);
    this.scene.add(this.lightLayer);
    this.scene.add(this.effectLayer);
    this.scene.add(this.battle.layer);
    this.doomSky = new DoomSky();
    Object.assign(this.doomSky, this.doomWanted);
    this.scene.add(this.doomSky.layer);
    if (this.winter && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.snowfall = new Snowfall();
      this.scene.add(this.snowfall.layer);
    }
    this.sync(state, null, null);
    this.resetView();
    this.previousFrameTime = 0;
    this.renderer.setAnimationLoop((time) => {
      if (this.paused) return;
      const deltaSeconds = this.previousFrameTime ? Math.min((time - this.previousFrameTime) / 1000, 0.05) : 0;
      this.previousFrameTime = time;
      this.controls?.update();
      this.animateSceneObjects(time, deltaSeconds);
      this.updateEntranceAnimations(time);
      this.updateEffectBursts(time);
      this.battle.update(performance.now(), this.camera!);
      this.doomSky?.update(performance.now(), this.camera!, this.gridSize * 0.56);
      this.snowfall?.update(time, this.gridSize * 0.75, this.currentNightFactor);
      this.updatePlacementMarkers(time);
      this.updateWaveRings(time);
      this.laser?.update(performance.now());
      if (this.scaffold) this.scaffold.scale.setScalar(1 + Math.sin(time * 0.006) * 0.025);
      this.renderer?.render(this.scene!, this.camera!);
      this.die?.draw(performance.now(), this.renderer!, this.camera!);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
  }

  sync(
    state: SceneState,
    selected: { row: number; column: number } | null,
    cardType: BuildingType | null,
    canPlaceAt?: (row: number, column: number) => boolean,
    matchesTerrain?: (row: number, column: number) => boolean,
  ): void {
    if (!this.scene) return;
    if (this.computeBoardSignature(state) !== this.boardSignature) {
      // A new match on another board: lay out the new island and frame it.
      const previousHome = JSON.stringify(this.homeDirection);
      const previousSize = this.gridSize;
      this.clearBoard();
      this.dropLaserScene();
      this.battle.clear();
      this.createBoard(state);
      this.lastGridSignature = '';
      this.buildingSignatures.clear();
      this.lightSignature = '';
      if (previousSize !== this.gridSize || previousHome !== JSON.stringify(this.homeDirection)) this.resetView();
    }
    this.updateHighlights(state, selected, cardType, canPlaceAt, matchesTerrain);
    const gridSignature = this.computeGridSignature(state);
    if (gridSignature === this.lastGridSignature) return;
    this.lastGridSignature = gridSignature;
    this.clearBuildings();
    for (const row of state.grid) for (const tile of row) {
      if (tile.building) {
        const key = tileKey(tile.row, tile.column);
        const signature = this.buildingSignature(state, tile);
        const previous = this.buildingSignatures.get(key) ?? '';
        let kind: EntranceKind | null = null;
        if (previous !== signature) {
          const [prevType, prevLevel, , prevAct] = previous.split(':');
          if (!previous || prevType !== tile.building.type) kind = 'build';
          else if (Number(prevLevel) < tile.building.level || Number(prevAct) < this.actOf(state, tile)) kind = 'upgrade';
          else kind = 'refresh';
        }
        this.addBuilding(tile, tile.building.type, tile.building.level, kind, !!tile.building.damaged);
      } else {
        this.addTerrainDetails(tile);
      }
    }
    this.rememberBuildingSignatures(state);
    this.glowByKey = new Map(this.modelAnimations.nightGlows.map((glow) => [glow.key, glow]));
    this.nightActiveCache.clear();
    for (const glow of this.modelAnimations.nightGlows) glow.level = this.isNightActive(glow.key) ? 1 : 0;
  }

  updateHighlights(
    state: SceneState,
    selected: { row: number; column: number } | null,
    cardType: BuildingType | null,
    canPlaceAt?: (row: number, column: number) => boolean,
    matchesTerrain?: (row: number, column: number) => boolean,
  ): void {
    if (!this.scene) return;
    this.latestState = state;
    this.updateCycleTheme(state);
    this.latestCardType = cardType;
    this.latestCanPlaceAt = canPlaceAt;
    this.latestMatchesTerrain = matchesTerrain;

    if ('islets' in state) for (const islet of state.islets) {
      const entry = this.isletFlags.find((candidate) => candidate.name === islet.name);
      if (!entry) continue;
      entry.material.color.setHex(islet.owner ? SEAT_COLORS[islet.owner] : 0xf1ead8);
      this.showStation(entry, islet.station, !islet.spent);
    }
    this.showBombShips(state);
    this.showFogs(state);
    this.clearPlacementMarkers();
    const dimColor = new THREE.Color(0x4b6366);
    // Pale gold would drown in the snow.
    const validTint = new THREE.Color(this.winter ? 0xf2a81d : 0xf6e086);

    state.grid.forEach((row) => row.forEach((tile) => {
      const mesh = this.tileMeshes[tileKey(tile.row, tile.column)];
      if (!mesh) return;
      const material = mesh.material as THREE.MeshStandardMaterial;
      const canPlace = !!cardType && !!canPlaceAt?.(tile.row, tile.column);
      const terrainMatch = !!cardType && !canPlace && !!matchesTerrain?.(tile.row, tile.column);
      const isSelected = selected?.row === tile.row && selected.column === tile.column;
      const baseColor = new THREE.Color(groundColor(tile.terrain, this.winter)).multiplyScalar(mesh.userData['tint'] ?? 1);

      if (cardType) {
        if (canPlace) {
          baseColor.lerp(validTint, this.winter ? 0.8 : 0.58);
          material.color.copy(baseColor);
          material.emissive.setHex(0xb8861e);
          material.emissiveIntensity = 0.42;
          this.addPlacementMarker(tile, mesh, true);
        } else if (terrainMatch) {
          baseColor.lerp(dimColor, 0.16);
          material.color.copy(baseColor);
          material.emissive.setHex(0x6b4b22);
          material.emissiveIntensity = 0.14;
          this.addPlacementMarker(tile, mesh, false);
        } else {
          baseColor.lerp(dimColor, this.winter ? 0.62 : 0.48);
          material.color.copy(baseColor);
          material.emissive.setHex(0x000000);
          material.emissiveIntensity = 0;
        }
      } else {
        const owner = 'owner' in tile ? tile.owner as string | null : null;
        const zone = 'zone' in tile ? tile.zone : null;
        const ownerTint = owner ? new THREE.Color(SEAT_TINTS[owner] ?? 0xb35e3e) : null;
        baseColor.copy(new THREE.Color(groundColor(tile.terrain, this.winter))).multiplyScalar(mesh.userData['tint'] ?? 1);
        if (tile.terrain === 'canal') {
          material.roughness = 0.22;
          material.metalness = 0.16;
        }
        if (ownerTint && tile.terrain !== 'canal') baseColor.lerp(ownerTint, 0.2);
        else if (zone === 'canal' && !ownerTint) baseColor.lerp(new THREE.Color(0x1f6b7d), 0.22);
        material.color.copy(isSelected ? new THREE.Color(0xf0c66c) : baseColor);
        material.emissive.setHex(isSelected ? 0x614c1c : 0x000000);
        material.emissiveIntensity = isSelected ? 0.22 : 0;
      }
    }));

    this.updateHoverMarker();
  }

  /** Stops drawing while something covers the whole board. */
  setPaused(paused: boolean): void { this.paused = paused; }

  /** Listens to which tile the pointer is over while a card is selected. */
  setHoverListener(listener: (tile: { row: number; column: number } | null) => void): void {
    this.onHover = listener;
  }

  /**
   * Shows the player's night light as warm pads on every lit tile. Pass null to hide it.
   * Rebuilt only when the set of lit tiles changes.
   */
  showLight(isLit: ((row: number, column: number) => boolean) | null): void {
    if (!this.scene) return;
    const lit: number[] = [];
    if (isLit) for (let row = 0; row < this.gridSize; row += 1) for (let column = 0; column < this.gridSize; column += 1) if (isLit(row, column)) lit.push(tileKey(row, column));
    const signature = lit.join(',');
    if (signature === this.lightSignature) return;
    this.lightSignature = signature;
    this.lightLayer.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.lightLayer.clear();
    if (!lit.length) return;
    const geometry = new THREE.PlaneGeometry(1.1, 1.1);
    const material = new THREE.MeshBasicMaterial({ color: 0xffd877, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const key of lit) {
      const mesh = this.tileMeshes[key];
      if (!mesh) continue;
      const pad = new THREE.Mesh(geometry, material);
      pad.rotation.x = -Math.PI / 2;
      const top = new THREE.Box3().setFromObject(mesh).max.y;
      pad.position.set(mesh.position.x, top + 0.012, mesh.position.z);
      pad.renderOrder = 2;
      this.lightLayer.add(pad);
    }
  }

  resetView(): void {
    if (!this.camera || !this.controls) return;
    this.controls.maxDistance = this.homeDirection ? 46 : 30;
    const { position, look } = this.defaultView();
    this.camera.position.copy(position);
    this.controls.target.copy(look);
    this.controls.update();
    this.laser?.setHome(this.defaultView());
  }

  private defaultView(): CameraView {
    if (this.homeDirection) {
      // Round island: look in over the human's own wedge from outside the shore, with the rest of the island beyond it.
      const { x, z } = this.homeDirection;
      const [lift, back, ahead] = this.portraitView ? [24, 15, 3.2] : [21, 22, 1.2];
      return { position: new THREE.Vector3(x * (ahead + back), lift, z * (ahead + back)), look: new THREE.Vector3(x * ahead, 0.2, z * ahead) };
    }
    // Portrait: look across the canal from behind the player's island, so
    // the player's own tiles are closest and the board fits the narrow screen.
    return this.portraitView
      ? { position: new THREE.Vector3(-15.5, 15.5, 0.6), look: new THREE.Vector3(-0.8, 0.2, 0) }
      : { position: new THREE.Vector3(12, 14, 16), look: new THREE.Vector3(0, 0.2, 0.2) };
  }

  /** Where a tile is on the screen, or a point the given height above it. */
  projectTile(row: number, column: number, lift = 0.28): { x: number; y: number } | null {
    const mesh = this.tileMeshes[tileKey(row, column)];
    if (!mesh || !this.camera || !this.canvas) return null;
    const point = new THREE.Vector3(mesh.position.x, mesh.position.y + lift, mesh.position.z);
    point.project(this.camera);
    const bounds = this.canvas.getBoundingClientRect();
    return {
      x: bounds.left + (point.x * 0.5 + 0.5) * bounds.width,
      y: bounds.top + (-point.y * 0.5 + 0.5) * bounds.height,
    };
  }

  triggerPlacementEffect(
    row: number,
    column: number,
    colorHex: string,
    synergyTiles: { row: number; column: number }[] = [],
  ): void {
    if (!this.scene) return;
    this.spawnBurstOnTile(row, column, colorHex, true);
    for (const neighbor of synergyTiles) {
      this.spawnBurstOnTile(neighbor.row, neighbor.column, '#e2b13c', false);
    }
  }

  /**
   * Plays a laser shot, a launch, a landing bomb or a flask of fog. Returns how many milliseconds pass until the
   * board should show the damage. With calm on, nothing sails, flies or shakes.
   */
  playShot(shot: AttackShot, pace = 1, calm = false): number {
    const battleShot = this.placeShot(shot);
    return battleShot ? this.battle.play(battleShot, pace, calm) : 0;
  }

  /**
   * Zooms in on the lighthouse as it charges and fires, and out to the default view while the beam flies. The impact
   * cue tells how many milliseconds pass until the board should show the damage. Returns false when it cannot be shown.
   */
  playLaserScene(shot: AttackShot, cues: Omit<LaserCues, 'impact'> & { impact(delay: number): void }): boolean {
    const placed = this.placeShot(shot);
    const tile = this.latestState?.grid.flat().find((candidate) => 'owner' in candidate && candidate.owner === shot.by && candidate.building?.type === 'lighthouse');
    if (!placed || !tile || !this.scene || !this.camera || !this.renderer || !this.controls) return false;
    const spot = this.spotTop(tile);
    const { lighthouseBeams, alchemyCrystals, alchemyRings } = this.modelAnimations;
    const sweep = lighthouseBeams.find(({ parent }) => parent?.position.x === spot.x && parent.position.z === spot.z);
    const lighthouse = sweep?.parent;
    if (!sweep || !lighthouse) return false;
    this.dropLaserScene();
    this.laser = new LaserScene();
    this.scene.add(this.laser.layer);
    const { controls } = this;
    controls.enabled = false;
    this.laser.play({
      scene: this.scene, camera: this.camera, renderer: this.renderer, look: controls.target, lighthouse, sweep,
      knobs: alchemyCrystals.map(({ mesh }) => mesh).filter(({ parent }) => parent === lighthouse),
      ring: alchemyRings.find(({ parent }) => parent === lighthouse) ?? null,
      home: this.defaultView(), sky: this.targetBackground,
    }, firstStop(placed), {
      ...cues,
      impact: () => cues.impact(this.battle.strike(placed)),
      done: () => { controls.enabled = true; cues.done(); },
    });
    return true;
  }

  /** Throws the battle die on top of the board, which stays as it is. Returns false when it cannot be shown. */
  throwDie(won: boolean, cues: DiceCues, calm = false): boolean {
    this.dropDie();
    if (!this.camera || !this.controls) return false;
    this.die = new BoardDie(won, this.camera, this.controls.target, cues, calm);
    return true;
  }

  /** Takes the die off the board. */
  dropDie(): void {
    this.die?.dispose();
    this.die = undefined;
  }

  /** Goes straight to where the beam hits. */
  skipLaserScene(): void { this.laser?.skip(); }

  /** Ends the close-up without the hit, when the board moves on to something else. */
  dropLaserScene(): void {
    this.laser?.dispose();
    this.laser = undefined;
  }

  /** Works out where everything in an attack is on the board. */
  private placeShot(shot: AttackShot): BattleShot | null {
    const state = this.latestState;
    if (!this.scene || !state || !('players' in state)) return null;
    const lighthouse = state.grid.flat().find((tile) => tile.owner === shot.by && tile.building?.type === 'lighthouse');
    const lantern = lighthouse ? this.spotTop(lighthouse) : null;
    if (lantern) {
      const level = lighthouse!.building!.level;
      lantern.y += lanternHeight(level);
    }
    const lifted = (spot: BoardSpot, height: number) => {
      const point = this.spotTop(spot);
      point.y += height;
      return point;
    };
    const beam = shot.kind === 'laser';
    const overLand = beam || shot.kind === 'fog';
    return {
      by: shot.by, kind: shot.kind, outcome: shot.outcome, lantern,
      at: lifted(shot.at, beam ? 0.25 : 0.1),
      shield: shot.shield ? lifted(shot.shield, 0.45) : null,
      via: shot.via ? new THREE.Vector3((shot.via.column - this.center) * 1.12, beam ? 0.95 : 0.2, (shot.via.row - this.center) * 1.12) : null,
      hits: shot.hits.map((spot) => lifted(spot, 0.05)),
      razed: (shot.razed ?? []).map((spot) => lifted(spot, 0.05)),
      handed: (shot.handed ?? []).map((spot) => ({ at: lifted(spot, 0.05), color: SEAT_COLORS[spot.to] })),
      route: overLand ? [] : this.shipRoute(state, shot.by, shot.at),
      color: SEAT_COLORS[shot.by],
    };
  }

  /** Lightning over the buildings the storm has damaged. */
  playStorm(spots: BoardSpot[], calm = false): void {
    this.battle.playStorm(spots.map((spot) => this.spotTop(spot)), calm);
  }

  /** The bomb ships lying at sea, one for each seat that has sent one. */
  private showBombShips(state: SceneState): void {
    if (!('players' in state)) return;
    this.battle.showShips(state.seats.flatMap((id) => {
      const ship = state.players[id]?.bombShip;
      return ship ? [{ id, route: this.shipRoute(state, id, ship), color: SEAT_COLORS[id] }] : [];
    }));
  }

  /** The fog over every lighthouse whose laser is out. */
  private showFogs(state: SceneState): void {
    if (!('players' in state)) return;
    this.battle.showFogs(state.grid.flat().flatMap((tile) => tile.owner && tile.building?.type === 'lighthouse' && fogLeft(state.players[tile.owner]?.foggedUntil, state) > 0
      ? [{ id: tile.owner, at: this.spotTop(tile), height: lanternHeight(tile.building.level) }] : []));
  }

  private shipRoute(state: DuelGameState, by: DuelPlayerId, target: BoardSpot): THREE.Vector3[] {
    return waterRoute(state, by, target).map(({ row, column }) => new THREE.Vector3((column - this.center) * 1.12, 0.13, (row - this.center) * 1.12));
  }

  /** The middle of a tile's surface, in scene coordinates. */
  /** Strikes the lighthouses with doomsday weather. Returns the milliseconds until each one is hit. */
  playDoom(strikes: DoomHit[], calm = false): number[] {
    return this.battle.playDoom(strikes.map((hit) => this.spotTop(hit)), calm);
  }

  /** Turns on the purple storm sky of the nights when doomsday weather is coming. */
  setDoomSky(active: boolean, calm = false): void {
    this.doomWanted = { active, calm };
    if (!this.doomSky) return;
    this.doomSky.calm = calm;
    if (this.doomSky.active === active) return;
    this.doomSky.active = active;
    if (this.latestState) this.updateCycleTheme(this.latestState);
  }

  private spotTop({ row, column }: BoardSpot): THREE.Vector3 {
    const terrain = this.latestState?.grid[row]?.[column]?.terrain ?? 'canal';
    return new THREE.Vector3((column - this.center) * 1.12, TERRAINS[terrain].height + 0.1, (row - this.center) * 1.12);
  }

  /** Shows golden scaffolding around a building while the player considers renovating it. */
  showScaffold(tile: { row: number; column: number } | null): void {
    if (this.scaffold) {
      this.scene?.remove(this.scaffold);
      this.scaffold.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      });
      this.scaffold = undefined;
    }
    const mesh = tile ? this.tileMeshes[tileKey(tile.row, tile.column)] : undefined;
    const state = tile ? this.latestState?.grid[tile.row]?.[tile.column] : undefined;
    if (!tile || !mesh || !state || !this.scene) return;
    const topY = mesh.position.y + TERRAINS[state.terrain].height / 2;
    const group = new THREE.Group();
    const gold = new THREE.LineBasicMaterial({ color: 0xf6d891, transparent: true, opacity: 0.9 });
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.92, 1.25, 0.92)), gold);
    frame.position.y = 0.625;
    group.add(frame);
    for (const y of [0.42, 0.84]) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.035, 0.96), new THREE.MeshStandardMaterial({ color: 0xb9894c, transparent: true, opacity: 0.55, roughness: 0.9 }));
      plank.position.y = y;
      group.add(plank);
    }
    group.position.set(mesh.position.x, topY, mesh.position.z);
    this.scene.add(group);
    this.scaffold = group;
  }

  dispose(): void {
    this.dropLaserScene();
    this.dropDie();
    this.snowfall?.dispose();
    this.snowfall = undefined;
    this.showScaffold(null);
    this.resizeObserver?.disconnect();
    if (this.canvas) {
      this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
      this.canvas.removeEventListener('pointerup', this.handlePointerUp);
      this.canvas.removeEventListener('pointermove', this.handlePointerMove);
      this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
      this.canvas.style.cursor = '';
    }
    this.renderer?.setAnimationLoop(null);
    this.controls?.dispose();
    this.clearPlacementMarkers();
    this.clearHoverMarker();
    this.clearEffectBursts();
    this.battle.clear();
    this.envTexture?.dispose();
    this.envTexture = undefined;
    this.scene?.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      } else if (object instanceof THREE.Sprite) {
        object.material.dispose();
      }
    });
    this.renderer?.dispose();
    this.lightLayer.clear();
    this.boardLayer.clear();
    this.boardSignature = '';
    this.lightSignature = '';
    this.tileMeshes.length = 0;
    this.placementPads.length = 0;
    this.placementBeacons.length = 0;
    this.targetSights.length = 0;
    this.buildingSignatures.clear();
    this.entranceAnimations.length = 0;
    this.effectBursts.length = 0;
    this.waveRings.length = 0;
    this.waterTiles.length = 0;
    this.shoreFoamGroup = undefined;
    this.isletFlags.length = 0;
    this.modelAnimations = createModelAnimations();
    this.hoveredTile = null;
    this.lastGridSignature = '';
    this.latestState = undefined;
    this.latestCardType = null;
    this.latestCanPlaceAt = undefined;
    this.latestMatchesTerrain = undefined;
    this.doomSky = undefined;
    this.scene = undefined;
    this.renderer = undefined;
    this.camera = undefined;
    this.controls = undefined;
    this.canvas = undefined;
  }

  private animateSceneObjects(time: number, deltaSeconds: number): void {
    if (this.scene?.background instanceof THREE.Color) this.scene.background.lerp(this.targetBackground, deltaSeconds * 1.8);
    if (this.scene?.fog instanceof THREE.Fog) this.scene.fog.color.lerp(this.targetFog, deltaSeconds * 1.8);
    if (this.hemisphereLight) {
      this.hemisphereLight.color.lerp(this.targetSky, deltaSeconds * 1.8);
      this.hemisphereLight.groundColor.lerp(this.targetGround, deltaSeconds * 1.8);
      this.hemisphereLight.intensity += (this.targetHemisphereIntensity - this.hemisphereLight.intensity) * deltaSeconds * 1.8;
    }
    if (this.sunLight) {
      this.sunLight.intensity += (this.targetSunIntensity - this.sunLight.intensity) * deltaSeconds * 1.8;
      this.sunLight.color.lerp(this.targetSky, deltaSeconds * 1.8);
    }
    const anim = this.modelAnimations;
    this.currentNightFactor += (this.targetNightFactor - this.currentNightFactor) * Math.min(1, deltaSeconds * 2.4);
    for (const beam of anim.lighthouseBeams) {
      beam.rotation.y += deltaSeconds * 0.24;
    }
    for (const entry of anim.nightEmissives) {
      entry.material.emissiveIntensity = entry.dayIntensity + (entry.nightIntensity - entry.dayIntensity) * this.currentNightFactor;
    }
    for (const entry of anim.nightLights) {
      entry.light.intensity = entry.nightIntensity * this.currentNightFactor;
    }
    const night = this.currentNightFactor;
    // Dim the ambient environment at night so lit windows and doors stand out.
    // Far lightning lights the island up for a moment.
    if (this.scene) this.scene.environmentIntensity = 0.45 - night * 0.33 + (this.doomSky?.flash ?? 0) * 0.35;
    if (this.renderer) this.renderer.toneMappingExposure = 1.12 - night * 0.22;
    for (const glow of anim.nightGlows) {
      const target = this.isNightActive(glow.key) ? 1 : 0;
      glow.level += (target - glow.level) * Math.min(1, deltaSeconds * 2.5);
      const flicker = 1 + Math.sin(time * 0.009 + glow.key) * 0.06 + Math.sin(time * 0.023 + glow.key * 3) * 0.04;
      for (const entry of glow.materials) {
        const lit = entry.off + (entry.night - entry.off) * glow.level;
        entry.material.emissiveIntensity = (entry.day * (1 - night) + lit * night) * (entry.day > 0 ? flicker : 1);
      }
      for (const entry of glow.spills) entry.material.opacity = Math.min(1, entry.opacity * 1.5 * night * glow.level * flicker);
      for (const entry of glow.lights) entry.light.intensity = entry.night * night * glow.level;
    }
    for (const { mesh, phase } of anim.pennants) {
      mesh.rotation.y = Math.sin(time * 0.004 + phase) * 0.35;
    }
    for (const { sprite, baseY, phase } of anim.damageSigns) {
      sprite.position.y = baseY + Math.sin(time * 0.0035 + phase) * 0.07;
    }
    for (const puff of anim.smokePuffs) {
      const working = puff.glowKey === undefined ? 1 : (this.glowByKey.get(puff.glowKey)?.level ?? 1);
      const nightShare = this.currentNightFactor;
      const activeFactor = puff.nightOnly
        ? nightShare * working
        : Math.max(0.28, nightShare) * (1 - nightShare + nightShare * working);
      if (activeFactor < 0.05) {
        puff.sprite.visible = false;
        continue;
      }
      puff.sprite.visible = true;
      const t = (time * 0.00024 + puff.phase) % 1;
      const curl = Math.sin(t * Math.PI * 2.6 + puff.phase * 7.5);
      const drift = Math.cos(t * Math.PI * 2.0 + puff.phase * 5.2);
      puff.sprite.position.set(
        puff.baseX + curl * (0.03 + t * puff.spread),
        puff.baseY + t * puff.height,
        puff.baseZ + drift * (0.02 + t * puff.spread * 0.75) - t * 0.06,
      );
      const size = 0.14 + t * 0.42;
      puff.sprite.scale.set(size * (1 + Math.sin(t * 4) * 0.12), size * (1.18 + t * 0.25), 1);
      puff.sprite.material.rotation += deltaSeconds * (0.35 + (puff.phase % 0.4));
      puff.sprite.material.opacity = Math.sin(t * Math.PI) * puff.maxOpacity * activeFactor;
    }
    for (const tile of this.waterTiles) {
      const wave = Math.sin(tile.baseX * 0.62 + tile.baseZ * 0.48 + time * 0.0022)
        + Math.cos(tile.baseZ * 0.55 - time * 0.0017) * 0.6;
      tile.mesh.position.y = tile.baseY + wave * 0.035;
      tile.mesh.rotation.x = Math.cos(tile.baseZ * 0.55 - time * 0.0017) * 0.038;
      tile.mesh.rotation.z = -Math.cos(tile.baseX * 0.62 + time * 0.0022) * 0.038;
    }
    if (this.shoreFoamGroup) {
      this.shoreFoamGroup.position.y = 0.145 + Math.sin(time * 0.0024) * 0.015;
    }
    for (const rotor of anim.windmillRotors) {
      rotor.rotation.z += deltaSeconds * 0.85;
    }
    for (const { mesh, phase } of anim.cropStalks) {
      mesh.rotation.z = Math.sin(time * 0.0018 + phase) * 0.08;
    }
    for (const boat of anim.harborBoats) {
      boat.group.position.y = boat.baseY + Math.sin(time * 0.0024 + boat.phase) * 0.018;
      boat.group.rotation.z = Math.sin(time * 0.002 + boat.phase) * 0.04;
    }
    for (const islet of this.isletFlags) islet.flag.rotation.y = Math.sin(time * 0.0026 + islet.phase) * 0.3;
    for (const voyage of anim.harborVoyages) {
      // One trip takes about 26 s. The time warp makes the ship slow down and lie at the pier head between trips.
      const t = (time / 26000 + voyage.phase) % 1;
      const theta = (t - Math.sin(Math.PI * 2 * t) / (Math.PI * 2) * 0.88) * Math.PI * 2;
      const x = voyage.dockX + voyage.reachX * Math.sin(theta);
      const z = voyage.dockZ + voyage.reachZ * (1 - Math.cos(theta));
      voyage.ship.position.set(x, voyage.baseY + Math.sin(time * 0.0024 + voyage.phase * 9) * 0.012, z);
      voyage.ship.rotation.y = Math.atan2(-voyage.reachZ * Math.sin(theta), voyage.reachX * Math.cos(theta));
      voyage.ship.rotation.x = Math.sin(time * 0.002 + voyage.phase * 7) * 0.05;
    }
    for (const ring of anim.alchemyRings) {
      ring.rotation.y += deltaSeconds * 0.6;
      ring.rotation.x += deltaSeconds * 0.28;
    }
    for (const dome of anim.shieldDomes) dome.rotation.y += deltaSeconds * 0.25;
    for (const crystal of anim.alchemyCrystals) {
      crystal.mesh.position.y = crystal.baseY + Math.sin(time * 0.003 + crystal.phase) * 0.035;
      crystal.mesh.rotation.y += deltaSeconds * 0.9;
    }
    for (const ember of anim.emberGlows) {
      ember.material.emissiveIntensity = ember.baseIntensity + Math.sin(time * 0.007 + ember.phase) * 0.25;
    }
  }

  private updateCycleTheme(state: SceneState): void {
    const cycleStep = 'cycleStep' in state ? state.cycleStep : 1;
    if (this.doomSky?.active) {
      this.targetBackground.set('#2b1a45');
      this.targetFog.set('#2b1a45');
      this.targetSky.set('#a283d6');
      this.targetGround.set('#24183a');
      this.targetSunIntensity = 0.5;
      this.targetHemisphereIntensity = 0.85;
      this.targetNightFactor = 1;
    } else if (cycleStep >= 5) {
      this.targetBackground.set('#142433');
      this.targetFog.set('#142433');
      this.targetSky.set('#71899a');
      this.targetGround.set('#172633');
      this.targetSunIntensity = 0.45;
      this.targetHemisphereIntensity = 0.7;
      this.targetNightFactor = 1;
    } else if (cycleStep === 4) {
      this.targetBackground.set('#c98c63');
      this.targetFog.set('#c98c63');
      this.targetSky.set('#f1bd86');
      this.targetGround.set('#5b4b42');
      this.targetSunIntensity = 1.5;
      this.targetHemisphereIntensity = 1.15;
      this.targetNightFactor = 0.4;
    } else {
      this.targetBackground.set('#a6d1d2');
      this.targetFog.set('#a6d1d2');
      this.targetSky.set('#e4f6f1');
      this.targetGround.set('#42594e');
      this.targetSunIntensity = 3;
      this.targetHemisphereIntensity = 1.9;
      this.targetNightFactor = 0;
    }
    if (!this.winter || this.doomSky?.active) return;
    const winter = WINTER_SKIES[cycleStep >= 5 ? 'night' : cycleStep === 4 ? 'dusk' : 'day'];
    this.targetBackground.set(winter.sky);
    this.targetFog.set(winter.sky);
    this.targetSky.set(winter.light);
    this.targetGround.set(winter.ground);
    this.targetSunIntensity = winter.sun;
    this.targetHemisphereIntensity = winter.ambient;
  }

  private addWater(): void {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: this.winter ? WINTER_SEA.open : 0x2b8295, roughness: 0.28, metalness: 0.14 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.14;
    water.receiveShadow = true;
    this.scene!.add(water);

    const foamGroup = new THREE.Group();
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xd9efe8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    const sideLen = 11.34;
    const foamHalf = 5.65;
    const northFoam = new THREE.Mesh(new THREE.PlaneGeometry(sideLen, 0.12), foamMat);
    northFoam.rotation.x = -Math.PI / 2;
    northFoam.position.set(0, 0, -foamHalf);
    const southFoam = northFoam.clone();
    southFoam.position.set(0, 0, foamHalf);
    const westFoam = new THREE.Mesh(new THREE.PlaneGeometry(0.12, sideLen), foamMat);
    westFoam.rotation.x = -Math.PI / 2;
    westFoam.position.set(-foamHalf, 0, 0);
    const eastFoam = westFoam.clone();
    eastFoam.position.set(foamHalf, 0, 0);
    foamGroup.add(northFoam, southFoam, westFoam, eastFoam);
    foamGroup.position.y = 0.145;
    this.scene!.add(foamGroup);
    this.shoreFoamGroup = foamGroup;

    for (let index = 0; index < 3; index += 1) {
      const ripple = new THREE.Mesh(
        new THREE.RingGeometry(8.05, 8.12, 96),
        new THREE.MeshBasicMaterial({ color: 0xb9e0d7, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false }),
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = -0.125 + index * 0.001;
      ripple.scale.setScalar(0.96 + index * 0.055);
      this.scene!.add(ripple);
      this.waveRings.push({ mesh: ripple, phase: index / 3 });
    }
  }

  private createBoard(state: SceneState): void {
    this.tileMeshes.length = 0;
    this.waterTiles.length = 0;
    this.gridSize = state.grid.length;
    this.center = (this.gridSize - 1) / 2;
    this.boardSignature = this.computeBoardSignature(state);
    const ring = 'layout' in state && state.layout === 'ring';
    const home = ring ? state.grid.flat().find((tile) => tile.owner === 'player' && tile.building?.type === 'lighthouse') : undefined;
    const length = home ? Math.hypot(home.column - this.center, home.row - this.center) : 0;
    this.homeDirection = home && length ? { x: (home.column - this.center) / length, z: (home.row - this.center) / length } : null;
    const isWater = (row: number, column: number) => {
      const tile = state.grid[row]?.[column];
      return !tile || ('zone' in tile && tile.zone === 'sea');
    };
    // The square foam line belongs to the square duel island only.
    if (this.shoreFoamGroup) this.shoreFoamGroup.visible = !ring;

    // Island base tucked underneath the land so water surrounds it cleanly: square for a duel, round for the ring.
    // The round bed lies under the sea tiles too, so it sits below them in a deep-water colour:
    // the grey rock would otherwise show through the gaps between water tiles and flicker against them.
    const bedMaterial = new THREE.MeshStandardMaterial({ color: ring ? (this.winter ? WINTER_SEA.bed : 0x23687a) : 0x5c645a, roughness: ring ? 0.3 : 0.92 });
    const islandBed = ring
      ? new THREE.Mesh(new THREE.CylinderGeometry(this.ringRadius(state) * 1.12 + 0.5, this.ringRadius(state) * 1.12 + 0.62, 0.2, 64), bedMaterial)
      : new THREE.Mesh(new THREE.BoxGeometry(11.16, 0.28, 11.16), bedMaterial);
    islandBed.position.y = ring ? -0.08 : -0.04;
    islandBed.receiveShadow = true;
    this.boardLayer.add(islandBed);
    if (ring) {
      const foam = new THREE.Mesh(
        new THREE.RingGeometry(this.ringRadius(state) * 1.12 + 0.6, this.ringRadius(state) * 1.12 + 0.72, 96),
        new THREE.MeshBasicMaterial({ color: 0xd9efe8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
      );
      foam.rotation.x = -Math.PI / 2;
      foam.position.y = 0.145;
      this.boardLayer.add(foam);
    }

    // Animated water tiles in a circular apron around the island, and on the open sea inside the ring board.
    const waterTileGeo = new THREE.BoxGeometry(1.04, 0.07, 1.04);
    const waterTileMatA = new THREE.MeshStandardMaterial({ color: this.winter ? WINTER_SEA.tileA : 0x2a7f91, roughness: 0.22, metalness: 0.16 });
    const waterTileMatB = new THREE.MeshStandardMaterial({ color: this.winter ? WINTER_SEA.tileB : 0x31899c, roughness: 0.22, metalness: 0.16 });
    const apron = ring ? this.ringRadius(state) + 2.6 : 7.15;
    if (this.winter) this.boardLayer.add(iceFloes((apron + 0.6) * 1.12));
    const margin = Math.ceil(apron - this.center);
    for (let row = -margin; row < this.gridSize + margin; row += 1) {
      for (let col = -margin; col < this.gridSize + margin; col += 1) {
        if (!isWater(row, col)) continue;
        if (Math.hypot(col - this.center, row - this.center) > apron) continue;
        const baseX = (col - this.center) * 1.12;
        const baseZ = (row - this.center) * 1.12;
        const baseY = 0.08;
        const mesh = new THREE.Mesh(waterTileGeo, (row + col) % 2 === 0 ? waterTileMatA : waterTileMatB);
        mesh.position.set(baseX, baseY, baseZ);
        mesh.receiveShadow = true;
        this.boardLayer.add(mesh);
        this.waterTiles.push({ mesh, baseX, baseZ, baseY });
      }
    }
    for (const row of state.grid) for (const tile of row) {
      if (isWater(tile.row, tile.column)) continue;
      const height = TERRAINS[tile.terrain].height;
      const mesh = new THREE.Mesh(
        this.tileGeometry(tile.terrain, height),
        new THREE.MeshStandardMaterial({ color: groundColor(tile.terrain, this.winter), roughness: 0.88, vertexColors: true, flatShading: true }),
      );
      mesh.position.set((tile.column - this.center) * 1.12, height / 2 + 0.1, (tile.row - this.center) * 1.12);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // A small per-tile shade shift so large fields don't look like one flat sheet.
      const tint = 0.95 + (((tile.row * 37 + tile.column * 61) % 11) / 10) * 0.1;
      (mesh.material as THREE.MeshStandardMaterial).color.multiplyScalar(tint);
      mesh.userData = { row: tile.row, column: tile.column, tint };
      this.tileMeshes[tileKey(tile.row, tile.column)] = mesh;
      this.boardLayer.add(mesh);
    }
    const canalQuayMaterial = new THREE.MeshStandardMaterial({ color: 0x76828a, roughness: 0.88 });
    const canalCapMaterial = new THREE.MeshStandardMaterial({ color: this.winter ? 0xdce8ef : 0x9aa4aa, roughness: 0.8 });
    if (ring) {
      // A quay wall on every land edge that faces the canal.
      for (const tile of state.grid.flat()) {
        if (!('zone' in tile) || tile.zone !== 'land') continue;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const next = state.grid[tile.row + dr]?.[tile.column + dc];
          if (!next || !('zone' in next) || next.zone !== 'canal') continue;
          const x = (tile.column - this.center + dc * 0.5) * 1.12;
          const z = (tile.row - this.center + dr * 0.5) * 1.12;
          const along = dr !== 0;
          const wall = new THREE.Mesh(new THREE.BoxGeometry(along ? 1.16 : 0.11, 0.22, along ? 0.11 : 1.16), canalQuayMaterial);
          wall.position.set(x, 0.21, z);
          wall.castShadow = true;
          wall.receiveShadow = true;
          const cap = new THREE.Mesh(new THREE.BoxGeometry(along ? 1.2 : 0.14, 0.04, along ? 0.14 : 1.2), canalCapMaterial);
          cap.position.set(x, 0.32, z);
          cap.receiveShadow = true;
          this.boardLayer.add(wall, cap);
        }
      }
    } else {
      for (const boundary of [-1.12, 1.12]) {
        const quayWall = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 11.2), canalQuayMaterial);
        quayWall.position.set(boundary, 0.21, 0);
        quayWall.castShadow = true;
        quayWall.receiveShadow = true;
        this.boardLayer.add(quayWall);

        const capstone = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 11.24), canalCapMaterial);
        capstone.position.set(boundary, 0.32, 0);
        capstone.receiveShadow = true;
        this.boardLayer.add(capstone);
      }
    }
    if ('islets' in state) for (const islet of state.islets) this.addIslet(islet);
  }

  /** Radius of the round island in tiles: the farthest land tile from the centre. */
  private ringRadius(state: SceneState): number {
    return Math.max(...state.grid.flat().filter((tile) => !('zone' in tile) || tile.zone !== 'sea')
      .map((tile) => Math.hypot(tile.row - this.center, tile.column - this.center))) + 0.5;
  }

  /** Changes only when a new match brings a different board: its size, zones or terrain. */
  private computeBoardSignature(state: SceneState): string {
    return state.grid.map((row) => row.map((tile) => `${'zone' in tile ? tile.zone : ''}${tile.terrain}`).join(',')).join(';');
  }

  /** Throws away the board meshes so a new match can lay out its own. */
  private clearBoard(): void {
    this.boardLayer.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        if (!this.isSharedTileGeometry(object.geometry)) object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.boardLayer.clear();
    this.tileMeshes.length = 0;
    this.waterTiles.length = 0;
    this.isletFlags.length = 0;
  }

  private isSharedTileGeometry(geometry: THREE.BufferGeometry): boolean {
    return Array.from(this.tileGeometries.values()).includes(geometry);
  }

  /** A small rocky islet in the middle of the canal with a flag that shows who holds it. */
  private addIslet(islet: CanalIslet): void {
    const { row, name } = islet;
    const group = new THREE.Group();
    group.position.set(((islet.column ?? 4.5) - this.center) * 1.12, 0.16, (row - this.center) * 1.12);
    // Kungsholmen is bigger and wears a gilded crown on its cairn.
    if (islet.king) {
      group.scale.setScalar(1.45);
      const gold = new THREE.MeshStandardMaterial({ color: 0xe2b13c, roughness: 0.35, metalness: 0.6, flatShading: true });
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.07, 6, 1, true), gold);
      crown.position.set(-0.1, 0.39, 0.05);
      group.add(crown);
      for (let point = 0; point < 6; point += 1) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 4), gold);
        const angle = point / 6 * Math.PI * 2;
        spike.position.set(-0.1 + Math.cos(angle) * 0.085, 0.45, 0.05 + Math.sin(angle) * 0.085);
        group.add(spike);
      }
    }
    const mat = (color: number, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
    const rockMat = mat(0x7f8a90);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), rockMat);
    rock.scale.set(1.15, 0.32, 0.95);
    rock.position.y = 0.02;
    const grass = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 0.07, 7), mat(0x6fae5a));
    grass.position.y = 0.12;
    const foam = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 18), new THREE.MeshBasicMaterial({ color: 0xd9efe8, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    foam.rotation.x = -Math.PI / 2;
    foam.position.y = 0.005;
    group.add(rock, grass, foam);
    [[0.3, 0.12, 0.09], [-0.28, -0.16, 0.07], [0.12, -0.3, 0.06]].forEach(([x, z, r]) => {
      const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rockMat);
      pebble.position.set(x, 0.03, z);
      group.add(pebble);
    });
    // A stone cairn with a beacon bowl, and the flag pole beside it.
    const cairn = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.16, 6), mat(0x9aa4aa));
    cairn.position.set(-0.1, 0.23, 0.05);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.05, 6), mat(0x3a4046, 0.4));
    bowl.position.set(-0.1, 0.33, 0.05);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.7, 5), mat(0x5a3a22));
    pole.position.set(0.1, 0.5, -0.04);
    group.add(cairn, bowl, pole);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.3, -0.06);
    shape.lineTo(0, -0.15);
    shape.closePath();
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.7, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), flagMat);
    flag.position.set(0.1, 0.84, -0.04);
    flag.castShadow = true;
    group.add(flag);
    group.traverse((object) => { if (object instanceof THREE.Mesh && object !== foam) { object.castShadow = true; object.receiveShadow = true; } });
    if (this.winter) snowOn(group);
    this.boardLayer.add(group);
    this.isletFlags.push({ name, flag, material: flagMat, phase: row * 1.7 + (islet.column ?? 0), group, station: '' });
  }

  /** Swaps the station standing on an islet when it changes, or when it has done its work for the dygn. */
  private showStation(entry: { group: THREE.Group; station: string }, station: IsletStation | undefined, ready: boolean): void {
    const wanted = station ? `${station}:${ready}` : '';
    if (entry.station === wanted) return;
    entry.station = wanted;
    const old = entry.group.getObjectByName('station');
    old?.removeFromParent();
    old?.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    if (!station) return;
    const model = buildStationModel(station, ready);
    if (this.winter) snowOn(model);
    entry.group.add(model);
  }

  /**
   * A chamfered low-poly block. Vertex colours keep the top in the terrain colour
   * (the material colour, which highlights change) and turn the sides into earth or rock.
   */
  private tileGeometry(terrain: string, height: number): THREE.BufferGeometry {
    const cached = this.tileGeometries.get(terrain);
    if (cached) return cached;
    const size = 1.04;
    const bevel = Math.min(0.045, height / 3);
    const half = size / 2 - bevel;
    const shape = new THREE.Shape();
    shape.moveTo(-half, -half);
    shape.lineTo(half, -half);
    shape.lineTo(half, half);
    shape.lineTo(-half, half);
    shape.closePath();
    const depth = Math.max(0.005, height - bevel * 2);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, -depth / 2, 0);
    const top = new THREE.Color(groundColor(terrain as keyof typeof TERRAINS, this.winter));
    const side = new THREE.Color(TERRAIN_SIDES[terrain] ?? 0x6e5035);
    const ratio = new THREE.Color(side.r / Math.max(top.r, 0.02), side.g / Math.max(top.g, 0.02), side.b / Math.max(top.b, 0.02));
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    const topY = height / 2;
    for (let index = 0; index < position.count; index += 1) {
      const y = position.getY(index);
      let color: THREE.Color;
      if (y > topY - 0.002) color = new THREE.Color(1, 1, 1);
      else if (y > topY - bevel - 0.002) color = new THREE.Color(0.86, 0.86, 0.86);
      else {
        const down = Math.min(1, (topY - bevel - y) / Math.max(height - bevel, 0.01));
        color = new THREE.Color(0.78, 0.78, 0.78).lerp(ratio, 0.55 + down * 0.45).multiplyScalar(1 - down * 0.25);
      }
      colors.set([color.r, color.g, color.b], index * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    this.tileGeometries.set(terrain, geometry);
    return geometry;
  }

  /** Which buildings still work at night, so their windows and doors light up. */
  setNightActivity(isActive: (row: number, column: number) => boolean): void {
    this.nightActive = isActive;
    this.nightActiveCache.clear();
  }

  private isNightActive(key: number): boolean {
    let value = this.nightActiveCache.get(key);
    if (value === undefined) {
      value = this.nightActive(Math.floor(key / KEY_STRIDE), key % KEY_STRIDE);
      this.nightActiveCache.set(key, value);
    }
    return value;
  }

  private addBuilding(tile: IslandTile, type: BuildingType, level: number, animate: EntranceKind | null = null, damaged = false): void {
    const group = buildBuildingModel(tile, type, level, this.modelAnimations, {
      ...this.placementOnRing(tile, type),
      ...(this.latestState ? { act: this.actOf(this.latestState, tile), charges: this.chargesOf(this.latestState, tile) } : {}),
      net: tile.building?.net,
      ...(type === 'lighthouse' ? { hearts: this.heartsOf(tile) } : {}),
    });
    if (this.winter) snowOn(group);
    if (damaged) {
      addDamage(group, this.modelAnimations, tile.building?.damagedBy, tile.row * 1.3 + tile.column);
    }
    const baseY = TERRAINS[tile.terrain].height + 0.1;
    const scale = 1 + (level - 1) * 0.08;
    group.scale.setScalar(scale);
    group.position.set((tile.column - this.center) * 1.12, baseY, (tile.row - this.center) * 1.12);
    this.buildingLayer.add(group);
    if (animate) this.startEntrance(group, tile, baseY, scale, animate);
  }

  /** On the round island, harbours and bridges face their water by looking at the tiles around them. */
  private placementOnRing(tile: IslandTile, type: BuildingType): ModelPlacement {
    const state = this.latestState;
    if (!state || !('layout' in state) || state.layout !== 'ring' || (type !== 'harbor' && type !== 'bridge')) return {};
    const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
    const at = (dr: number, dc: number) => state.grid[tile.row + dr]?.[tile.column + dc];
    if (type === 'harbor') {
      const canal = sides.find(([dr, dc]) => at(dr, dc)?.zone === 'canal');
      const sea = sides.find(([dr, dc]) => { const next = at(dr, dc); return !next || next.zone === 'sea'; });
      const [dr, dc] = canal ?? sea ?? [1, 0];
      return { waterAngle: Math.atan2(dc, dr), canalSide: !!canal };
    }
    const owner = 'owner' in tile ? tile.owner : null;
    const partner = sides.find(([dr, dc]) => { const next = at(dr, dc); return next?.building?.type === 'bridge' && next.owner === owner; });
    // A one-tile bridge lies on the axis with land at both ends; a diagonal canal can have land on a third side too.
    const isLand = (dr: number, dc: number) => at(dr, dc)?.zone === 'land';
    const across = sides.find(([dr, dc]) => isLand(dr, dc) && isLand(-dr, -dc));
    const shore = sides.find(([dr, dc]) => isLand(dr, dc));
    const [dr, dc] = partner ?? across ?? (shore ? [-shore[0], -shore[1]] : [0, 1]);
    return { bridgeAngle: Math.atan2(-dr, dc) };
  }

  private addTerrainDetails(tile: IslandTile): void {
    const group = buildTerrainProps(tile, this.winter);
    if (!group) return;
    if (this.winter) snowOn(group);
    group.position.set(
      (tile.column - this.center) * 1.12,
      TERRAINS[tile.terrain].height + 0.1,
      (tile.row - this.center) * 1.12,
    );
    this.buildingLayer.add(group);
  }

  private clearBuildings(): void {
    this.buildingLayer.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      } else if (object instanceof THREE.Sprite) {
        object.material.dispose();
      }
    });
    this.buildingLayer.clear();
    this.entranceAnimations.length = 0;
    this.modelAnimations = createModelAnimations();
  }

  private addPlacementMarker(tile: IslandTile, tileMesh: THREE.Mesh, affordableNow: boolean): void {
    const topY = tileMesh.position.y + TERRAINS[tile.terrain].height / 2;
    const phase = (tile.row * this.gridSize + tile.column) * 0.22;

    if (affordableNow) {
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.95),
        new THREE.MeshBasicMaterial({
          color: this.winter ? 0xffc42e : 0xfff1a6,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(tileMesh.position.x, topY + 0.015, tileMesh.position.z);
      this.placementLayer.add(pad);
      this.placementPads.push({ mesh: pad, phase });

      const frame = this.createTileFrame(0.99, 0.055, 0.026, 0xfff6cf, 0xffd564, 0.85);
      frame.position.set(tileMesh.position.x, topY + 0.024, tileMesh.position.z);
      this.placementLayer.add(frame);

      if (tile.building) {
        // A crosshair on a building is a target. It lies on top of everything, so no roof or tower hides it.
        const material = new THREE.SpriteMaterial({ map: getTargetSign() ?? undefined, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
        const sight = new THREE.Sprite(material);
        sight.scale.set(0.95, 0.95, 1);
        sight.renderOrder = 9;
        sight.position.set(tileMesh.position.x, topY + 0.4, tileMesh.position.z);
        this.placementLayer.add(sight);
        this.targetSights.push({ sprite: sight, row: tile.row, column: tile.column, phase });
        return;
      }
      const heightOffset = tile.terrain === 'forest'
        ? 0.98
        : tile.terrain === 'mountain' || tile.terrain === 'iron_vein'
          ? 0.72
          : 0.36;
      const beaconBaseY = topY + heightOffset;
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.115, 0),
        new THREE.MeshStandardMaterial({
          color: 0xfff2a8,
          emissive: 0xf4b63f,
          emissiveIntensity: 0.9,
          roughness: 0.25,
          transparent: true,
          opacity: 0.94,
        }),
      );
      beacon.position.set(tileMesh.position.x, beaconBaseY, tileMesh.position.z);
      this.placementLayer.add(beacon);
      this.placementBeacons.push({ mesh: beacon, baseY: beaconBaseY, phase });
    } else {
      const mutedFrame = this.createTileFrame(0.98, 0.036, 0.018, 0xe8ab5c, 0xa86c25, 0.45, 0.55);
      mutedFrame.position.set(tileMesh.position.x, topY + 0.018, tileMesh.position.z);
      this.placementLayer.add(mutedFrame);
    }
  }

  private createTileFrame(
    size: number,
    thickness: number,
    height: number,
    color: number,
    emissive: number,
    emissiveIntensity: number,
    opacity = 1,
  ): THREE.Group {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity,
      roughness: 0.3,
      transparent: opacity < 1,
      opacity,
    });
    const half = size / 2 - thickness / 2;
    const horizontalGeo = new THREE.BoxGeometry(size, height, thickness);
    const verticalGeo = new THREE.BoxGeometry(thickness, height, size - thickness * 2);

    const north = new THREE.Mesh(horizontalGeo, material);
    north.position.z = -half;
    const south = new THREE.Mesh(horizontalGeo, material);
    south.position.z = half;
    const west = new THREE.Mesh(verticalGeo, material);
    west.position.x = -half;
    const east = new THREE.Mesh(verticalGeo, material);
    east.position.x = half;

    group.add(north, south, west, east);
    return group;
  }

  private clearPlacementMarkers(): void {
    this.placementLayer.traverse((object) => {
      if (object instanceof THREE.Sprite) object.material.dispose();
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material.dispose());
    });
    this.placementLayer.clear();
    this.placementPads.length = 0;
    this.placementBeacons.length = 0;
    this.targetSights.length = 0;
  }

  private clearHoverMarker(): void {
    this.hoverLayer.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material.dispose());
    });
    this.hoverLayer.clear();
  }

  private updateHoverMarker(): void {
    this.clearHoverMarker();
    if (!this.canvas || !this.latestCardType || !this.hoveredTile || !this.latestState) {
      if (this.canvas) this.canvas.style.cursor = '';
      return;
    }

    const { row, column } = this.hoveredTile;
    const tile = this.latestState.grid[row]?.[column];
    const tileMesh = this.tileMeshes[tileKey(row, column)];
    if (!tile || !tileMesh) {
      this.canvas.style.cursor = '';
      return;
    }

    const canPlace = !!this.latestCanPlaceAt?.(row, column);
    this.canvas.style.cursor = canPlace ? 'pointer' : 'not-allowed';

    const topY = tileMesh.position.y + TERRAINS[tile.terrain].height / 2;
    if (canPlace) {
      const hoverPad = new THREE.Mesh(
        new THREE.PlaneGeometry(1.02, 1.02),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      hoverPad.rotation.x = -Math.PI / 2;
      hoverPad.position.set(tileMesh.position.x, topY + 0.022, tileMesh.position.z);
      this.hoverLayer.add(hoverPad);

      const hoverFrame = this.createTileFrame(1.06, 0.075, 0.042, 0xffffff, 0xffec9c, 1.15);
      hoverFrame.position.set(tileMesh.position.x, topY + 0.042, tileMesh.position.z);
      this.hoverLayer.add(hoverFrame);
    } else {
      const invalidFrame = this.createTileFrame(1.03, 0.06, 0.03, 0xeb6e5b, 0x992e22, 0.75, 0.9);
      invalidFrame.position.set(tileMesh.position.x, topY + 0.032, tileMesh.position.z);
      this.hoverLayer.add(invalidFrame);
    }
  }

  private updatePlacementMarkers(time: number): void {
    for (const pad of this.placementPads) {
      const material = pad.mesh.material as THREE.MeshBasicMaterial;
      material.opacity = 0.24 + (Math.sin(time * 0.0045 + pad.phase) + 1) * 0.11;
    }
    for (const { sprite, phase } of this.targetSights) {
      const size = 0.95 + Math.sin(time * 0.006 + phase) * 0.1;
      sprite.scale.set(size, size, 1);
    }
    for (const beacon of this.placementBeacons) {
      const wave = Math.sin(time * 0.0045 + beacon.phase);
      beacon.mesh.position.y = beacon.baseY + wave * 0.07;
      beacon.mesh.rotation.y = time * 0.0018 + beacon.phase;
    }
  }

  private computeGridSignature(state: SceneState): string {
    const cycle = 'cycleStep' in state ? state.cycleStep : state.day;
    return `${cycle}:${state.grid.map((row) => row.map((tile) => `${'owner' in tile ? tile.owner ?? 'open' : 'open'}:${tile.building ? `${this.buildingSignature(state, tile)}:${tile.building.net ?? 0}:${this.heartsOf(tile)?.left ?? ''}:${this.heartsOf(tile)?.gone ?? ''}:${this.chargesOf(state, tile)}` : tile.terrain}`).join(',')).join(';')}`;
  }

  /** A lighthouse's hearts, once anyone at the table can be shot at. */
  private heartsOf(tile: IslandTile): { left: number; most: number; gone: number } | undefined {
    const state = this.latestState;
    const building = tile.building;
    if (building?.type !== 'lighthouse' || !state || !('players' in state)) return undefined;
    if (!building.wounds && !state.seats.some((seat) => state.players[seat]?.techs.beacon_laser)) return undefined;
    const most = lighthouseHearts(building.level);
    return { left: Math.max(0, most - (building.wounds ?? 0)), most, gone: building.weathered ?? 0 };
  }

  /** What makes a building look new. A change starts a small construction scene. */
  private buildingSignature(state: SceneState, tile: IslandTile): string {
    return `${tile.building!.type}:${tile.building!.level}:${tile.building!.damaged ? 1 : 0}:${this.actOf(state, tile)}`;
  }

  private techsOf(state: SceneState, tile: IslandTile) {
    const owner = 'owner' in tile ? tile.owner as DuelPlayerId | null : null;
    return ('players' in state && owner && state.players[owner]?.techs) || {};
  }

  private actOf(state: SceneState, tile: IslandTile) {
    return tile.building?.type === 'lighthouse' ? researchAct(this.techsOf(state, tile)) : 1;
  }

  private chargesOf(state: SceneState, tile: IslandTile): number {
    return tile.building?.type === 'mirror_shield' ? chargesLeft(tile.building, this.techsOf(state, tile)) : 0;
  }

  private rememberBuildingSignatures(state: SceneState): void {
    this.buildingSignatures.clear();
    for (const row of state.grid) for (const tile of row) {
      const signature = tile.building ? this.buildingSignature(state, tile) : '';
      this.buildingSignatures.set(tileKey(tile.row, tile.column), signature);
    }
  }

  /** Starts a little construction scene: scaffolding, dust and a building that rises or stretches. */
  private startEntrance(group: THREE.Group, tile: IslandTile, baseY: number, scale: number, kind: EntranceKind): void {
    const entrance: EntranceAnimation = { group, baseY, scale, baseRotation: group.rotation.y, startedAt: performance.now(), kind, row: tile.row, column: tile.column, dust: [], burst: false };
    if (kind !== 'refresh') {
      const scaffold = new THREE.Group();
      const timber = new THREE.MeshStandardMaterial({ color: 0xb98a52, roughness: 0.9, transparent: true, opacity: 1, flatShading: true });
      const height = kind === 'build' ? 0.75 : 0.9;
      for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, height, 0.035), timber);
        post.position.set(x, height / 2, z);
        scaffold.add(post);
      }
      for (const y of [height * 0.45, height * 0.92]) {
        for (const [w, d, x, z] of [[0.88, 0.05, 0, -0.42], [0.88, 0.05, 0, 0.42], [0.05, 0.88, -0.42, 0], [0.05, 0.88, 0.42, 0]]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, d), timber);
          plank.position.set(x, y, z);
          scaffold.add(plank);
        }
      }
      scaffold.position.set(group.position.x, baseY, group.position.z);
      scaffold.scale.set(1, 0.01, 1);
      this.buildingLayer.add(scaffold);
      entrance.scaffold = scaffold;
      const texture = getSmokeTexture();
      for (let index = 0; index < 8; index += 1) {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture ?? undefined, color: 0xe6d6b8, transparent: true, opacity: 0, depthWrite: false }));
        sprite.position.set(group.position.x, baseY + 0.06, group.position.z);
        this.buildingLayer.add(sprite);
        entrance.dust.push({ sprite, angle: (index / 8) * Math.PI * 2 + tile.row });
      }
    }
    if (kind === 'build') group.scale.set(scale * 0.86, scale * 0.02, scale * 0.86);
    this.entranceAnimations.push(entrance);
  }

  private updateEntranceAnimations(time: number): void {
    const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
    for (let index = this.entranceAnimations.length - 1; index >= 0; index -= 1) {
      const entry = this.entranceAnimations[index];
      const duration = entry.kind === 'build' ? 1250 : entry.kind === 'upgrade' ? 1000 : 420;
      const t = Math.min(1, Math.max(0, (time - entry.startedAt) / duration));
      const { group, scale } = entry;
      if (entry.kind === 'build') {
        const grow = Math.min(1, Math.max(0, (t - 0.18) / 0.55));
        const y = grow <= 0 ? 0.02 : easeOutBack(grow);
        const xz = 0.86 + 0.14 * Math.min(1, grow * 1.4);
        group.scale.set(scale * xz, scale * Math.max(0.02, y), scale * xz);
        group.rotation.y = entry.baseRotation + (1 - grow) * 0.25;
      } else if (entry.kind === 'upgrade') {
        // Anticipation squash, stretch up past the new size, then settle.
        const squash = t < 0.22 ? Math.sin((t / 0.22) * Math.PI / 2) * -0.16 : Math.sin(Math.min(1, (t - 0.22) / 0.5) * Math.PI) * 0.2 * (1 - t);
        group.scale.set(scale * (1 - squash * 0.5), scale * (1 + squash), scale * (1 - squash * 0.5));
        group.position.y = entry.baseY + Math.max(0, squash) * 0.25;
      } else {
        group.rotation.z = Math.sin(t * Math.PI * 3) * 0.06 * (1 - t);
      }
      if (entry.scaffold) {
        const rise = Math.min(1, t / 0.2);
        const fall = t > 0.72 ? (t - 0.72) / 0.28 : 0;
        entry.scaffold.scale.y = Math.max(0.01, rise * (1 - fall));
        entry.scaffold.children.forEach((child) => {
          ((child as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 1 - fall;
        });
      }
      entry.dust.forEach(({ sprite, angle }) => {
        const puff = Math.min(1, t / 0.6);
        const distance = 0.2 + puff * 0.45;
        sprite.position.x = group.position.x + Math.cos(angle) * distance;
        sprite.position.z = group.position.z + Math.sin(angle) * distance;
        sprite.position.y = entry.baseY + 0.05 + puff * 0.12;
        sprite.scale.setScalar(0.18 + puff * 0.32);
        sprite.material.opacity = Math.sin(puff * Math.PI) * 0.7;
      });
      if (!entry.burst && t > (entry.kind === 'build' ? 0.7 : 0.45)) {
        entry.burst = true;
        if (entry.kind !== 'refresh') this.spawnBurstOnTile(entry.row, entry.column, '#f6d891', true);
      }
      if (t === 1) {
        group.scale.setScalar(scale);
        group.position.y = entry.baseY;
        group.rotation.set(group.rotation.x, 0, entry.kind === 'refresh' ? 0 : group.rotation.z);
        if (entry.scaffold) {
          this.buildingLayer.remove(entry.scaffold);
          entry.scaffold.traverse((child) => {
            if (child instanceof THREE.Mesh) { child.geometry.dispose(); (child.material as THREE.Material).dispose(); }
          });
        }
        entry.dust.forEach(({ sprite }) => { this.buildingLayer.remove(sprite); sprite.material.dispose(); });
        this.entranceAnimations.splice(index, 1);
      }
    }
  }

  private spawnBurstOnTile(row: number, column: number, colorHex: string, includeMotes: boolean): void {
    const tile = this.latestState?.grid[row]?.[column];
    const tileMesh = this.tileMeshes[tileKey(row, column)];
    if (!tile || !tileMesh) return;

    const topY = tileMesh.position.y + TERRAINS[tile.terrain].height / 2;
    const color = new THREE.Color(colorHex);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(tileMesh.position.x, topY + 0.035, tileMesh.position.z);
    this.effectLayer.add(ring);

    const motes: EffectBurst['motes'] = [];
    if (includeMotes) {
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * Math.PI * 2;
        const mote = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.055, 0),
          new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.85,
            transparent: true,
            opacity: 0.95,
            roughness: 0.2,
          }),
        );
        const baseY = topY + 0.24 + (i % 2) * 0.1;
        mote.position.set(tileMesh.position.x, baseY, tileMesh.position.z);
        this.effectLayer.add(mote);
        motes.push({
          mesh: mote,
          angle,
          radius: 0.22 + (i % 3) * 0.09,
          baseY,
          speed: 0.72 + (i % 3) * 0.18,
        });
      }
    }

    this.effectBursts.push({
      ring,
      motes,
      startedAt: performance.now(),
      duration: includeMotes ? 960 : 780,
    });
  }

  private updateEffectBursts(time: number): void {
    for (let index = this.effectBursts.length - 1; index >= 0; index -= 1) {
      const burst = this.effectBursts[index];
      const progress = Math.min(1, (time - burst.startedAt) / burst.duration);
      const eased = 1 - (1 - progress) ** 3;

      burst.ring.scale.setScalar(0.6 + eased * 2.25);
      (burst.ring.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.85;

      for (const mote of burst.motes) {
        const offsetAngle = mote.angle + progress * 1.4;
        const spread = mote.radius * (0.4 + eased * 1.15);
        mote.mesh.position.x = burst.ring.position.x + Math.cos(offsetAngle) * spread;
        mote.mesh.position.z = burst.ring.position.z + Math.sin(offsetAngle) * spread;
        mote.mesh.position.y = mote.baseY + eased * mote.speed;
        mote.mesh.rotation.y = progress * 4.2;
        mote.mesh.scale.setScalar(Math.max(0.01, 1 - progress * 0.65));
        (mote.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 1 - progress ** 1.6);
      }

      if (progress === 1) {
        this.disposeBurst(burst);
        this.effectBursts.splice(index, 1);
      }
    }
  }

  private disposeBurst(burst: EffectBurst): void {
    this.effectLayer.remove(burst.ring);
    burst.ring.geometry.dispose();
    (burst.ring.material as THREE.Material).dispose();
    for (const mote of burst.motes) {
      this.effectLayer.remove(mote.mesh);
      mote.mesh.geometry.dispose();
      (mote.mesh.material as THREE.Material).dispose();
    }
  }

  private clearEffectBursts(): void {
    while (this.effectBursts.length > 0) {
      const burst = this.effectBursts.pop();
      if (burst) this.disposeBurst(burst);
    }
    this.effectLayer.clear();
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
    const portrait = this.camera.aspect < 0.85;
    // Narrow screens keep the board filling the width instead of shrinking it.
    this.camera.zoom = portrait
      ? Math.min(1, Math.max(0.56, this.camera.aspect / 0.74))
      : height < 520 ? 1.3 : Math.min(1, Math.max(0.6, this.camera.aspect / 1.15));
    this.camera.updateProjectionMatrix();
    if (portrait !== this.portraitView) {
      this.portraitView = portrait;
      this.resetView();
    }
    this.renderer.setSize(width, height, false);
  }

  /** The crosshair nearest a tap, within a fingertip. The far shore is small on a phone. */
  private pickTarget(clientX: number, clientY: number): { row: number; column: number } | null {
    if (!this.canvas || !this.camera) return null;
    const rect = this.canvas.getBoundingClientRect();
    let best: { row: number; column: number; distance: number } | null = null;
    for (const { sprite, row, column } of this.targetSights) {
      const point = sprite.position.clone().project(this.camera);
      const distance = Math.hypot(rect.left + (point.x * 0.5 + 0.5) * rect.width - clientX, rect.top + (0.5 - point.y * 0.5) * rect.height - clientY);
      if (distance < TARGET_REACH && (!best || distance < best.distance)) best = { row, column, distance };
    }
    return best;
  }

  private pickTile(clientX: number, clientY: number): { row: number; column: number } | null {
    if (!this.canvas || !this.camera) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.tileMeshes.filter(Boolean), false)[0];
    if (!hit) return null;
    return {
      row: hit.object.userData['row'] as number,
      column: hit.object.userData['column'] as number,
    };
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.lastPointer = { x: event.clientX, y: event.clientY };
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.latestCardType) {
      if (this.hoveredTile) {
        this.hoveredTile = null;
        this.updateHoverMarker();
        this.onHover?.(null);
      }
      return;
    }
    const next = this.pickTile(event.clientX, event.clientY);
    if (next?.row === this.hoveredTile?.row && next?.column === this.hoveredTile?.column) return;
    this.hoveredTile = next;
    this.updateHoverMarker();
    this.onHover?.(next ? { row: next.row, column: next.column } : null);
  };

  private handlePointerLeave = (): void => {
    if (!this.hoveredTile) return;
    this.hoveredTile = null;
    this.updateHoverMarker();
    this.onHover?.(null);
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.canvas || !this.camera || Math.hypot(event.clientX - this.lastPointer.x, event.clientY - this.lastPointer.y) > 5) return;
    const hit = this.pickTarget(event.clientX, event.clientY) ?? this.pickTile(event.clientX, event.clientY);
    if (hit) this.onSelect?.(hit.row, hit.column);
  };
}
