import { ResearchAct } from '../game/duel.models';

/** The page is drawn in its own units and the camera scales it, so all measures below are page units. */
export type Point = readonly [x: number, y: number];

/** How the reader's eye meets a panel: calmly, with the ground trembling, or knocked back by a blast. */
export type CameraMove = 'read' | 'quake' | 'blast';

/** The small loop of a cut-out figure. */
export type Life = 'nod' | 'tremble' | 'panic';

/** A light that lives in a painted picture. */
export interface Light {
  beat: 'glow' | 'lightning';
  /** Middle and width as parts of the picture's width and height. */
  at: readonly [x: number, y: number, size: number];
  color: string;
  /** It sits on a figure that sticks out, so the frame must not cut it. */
  free?: boolean;
}

/** Lettering on the page: the narrator's yellow box, a speech bubble or a drawn sound effect. */
export interface Lettering {
  kind: 'box' | 'speech' | 'sfx';
  text: string;
  /** The side of the bubble that points at the speaker. */
  tail?: 'left' | 'up';
}

/** The flat, dotted and rayed background of a panel that has a cut-out figure and no painted room. */
export type Backdrop = 'sun' | 'alarm' | 'sea';

export interface CutscenePanel {
  /** Path under `public/`. A painted picture is 16:9; on a backdrop it is a transparent cut-out. */
  image: string;
  /** Height divided by width, when it is not 16:9. */
  ratio?: number;
  backdrop?: Backdrop;
  /** The part of the picture that may stick out over the frame: a transparent layer that fits exactly on top. */
  figure?: string;
  /** How much of the figure, from the top, may stick out. The rest stays inside the frame. */
  loose?: number;
  texts: Lettering[];
  camera: CameraMove;
  life?: Life;
  lights?: Light[];
  /** The number that `frameShown` reports when the panel comes up. A panel without one is silent. */
  sound?: number;
}

/** Where one panel lies on the page. */
export interface PanelPlace {
  shape: readonly Point[];
  /** Left, top and width of the picture. It must cover the shape. */
  art: readonly [x: number, y: number, width: number];
  /** How far the figure rises over the frame. The camera makes room for it. */
  over?: number;
  /** One spot per text: left, top and greatest width. */
  words: readonly (readonly [x: number, y: number, width: number])[];
}

export interface PageLayout {
  width: number;
  height: number;
  panels: PanelPlace[];
}

export interface Cutscene {
  title: string;
  panels: CutscenePanel[];
  /** The page for a wide screen and the page for an upright one. */
  wide: PageLayout;
  tall: PageLayout;
}

/** The scene that ends each act of the research, each on its own comic page. */
export const CUTSCENES: Record<ResearchAct, Cutscene> = {
  1: {
    title: 'En gnista',
    panels: [
      { image: 'cutscenes/1-1.webp', texts: [{ kind: 'box', text: 'Allt är lugnt i fyren.' }, { kind: 'box', text: 'Men måsen har hittat en skruv.' }], camera: 'read', lights: [{ beat: 'glow', at: [0.61, 0.42, 0.42], color: '#ffd76a' }], sound: 0 },
      { image: 'cutscenes/gull.webp', ratio: 856 / 900, backdrop: 'sun', figure: 'cutscenes/gull.webp', loose: 0.6, texts: [], camera: 'read', life: 'nod' },
      { image: 'cutscenes/1-2.webp', figure: 'cutscenes/1-2-figure.webp', texts: [{ kind: 'sfx', text: 'Pling!' }], camera: 'read', sound: 1 },
      { image: 'cutscenes/1-3.webp', figure: 'cutscenes/1-3-figure.webp', loose: 0.7, texts: [{ kind: 'speech', text: 'Det där var ju … intressant!', tail: 'left' }], camera: 'read', lights: [{ beat: 'glow', at: [0.68, 0.58, 0.5], color: '#ffe9a0' }], sound: 2 },
    ],
    wide: {
      width: 1600, height: 1000,
      panels: [
        { shape: [[30, 30], [930, 30], [865, 540], [30, 500]], art: [22, 28, 920], words: [[22, 22, 420], [22, 405, 300]] },
        { shape: [[950, 30], [1570, 30], [1570, 450], [884, 541]], art: [985, 70, 520], words: [] },
        { shape: [[30, 520], [722, 553], [642, 970], [30, 970]], art: [-130, 408, 1000], over: 105, words: [[70, 560, 400]] },
        { shape: [[742, 554], [880, 560], [1570, 468], [1570, 970], [662, 970]], art: [600, 392, 1040], over: 50, words: [[1180, 800, 330]] },
      ],
    },
    tall: {
      width: 1000, height: 1600,
      panels: [
        { shape: [[30, 30], [970, 30], [970, 480], [30, 540]], art: [25, 24, 950], words: [[20, 20, 560], [20, 392, 420]] },
        { shape: [[30, 560], [560, 526], [502, 962], [30, 932]], art: [20, 560, 480], words: [] },
        { shape: [[580, 525], [970, 500], [970, 985], [522, 963]], art: [73, 385, 1084], over: 95, words: [[535, 800, 400]] },
        { shape: [[30, 952], [502, 982], [970, 1005], [970, 1570], [30, 1570]], art: [-156, 815, 1350], over: 105, words: [[520, 1390, 450]] },
      ],
    },
  },
  2: {
    title: 'Lite för mycket kaffe',
    panels: [
      { image: 'cutscenes/2-1.webp', texts: [{ kind: 'box', text: 'Kaffemaskin 3000 går varm.' }, { kind: 'box', text: 'Sjuttonde koppen.' }], camera: 'read', lights: [{ beat: 'glow', at: [0.5, 0.17, 0.26], color: '#ff5a3c' }], sound: 0 },
      { image: 'cutscenes/gauge.webp', ratio: 831 / 900, backdrop: 'alarm', figure: 'cutscenes/gauge.webp', texts: [], camera: 'quake', life: 'tremble' },
      { image: 'cutscenes/2-2.webp', figure: 'cutscenes/2-2-figure.webp', texts: [{ kind: 'sfx', text: 'KABOOM!' }], camera: 'blast', sound: 1 },
      { image: 'cutscenes/2-3.webp', figure: 'cutscenes/2-3-figure.webp', loose: 0.6, texts: [{ kind: 'speech', text: 'JAG SER ALLT SÅ KLART NU!', tail: 'left' }], camera: 'read', lights: [{ beat: 'glow', at: [0.426, 0.245, 0.13], color: '#9dff4a', free: true }], sound: 2 },
    ],
    wide: {
      width: 1600, height: 1000,
      panels: [
        { shape: [[30, 30], [930, 30], [886, 506], [30, 470]], art: [25, 24, 912], words: [[22, 22, 520], [22, 414, 420]] },
        { shape: [[950, 30], [1570, 30], [1570, 430], [904, 506]], art: [1010, 15, 500], words: [] },
        { shape: [[30, 490], [890, 526], [1000, 514], [930, 970], [30, 970]], art: [-45, 400, 1100], over: 70, words: [[230, 770, 700]] },
        { shape: [[1020, 512], [1570, 450], [1570, 970], [950, 970]], art: [762, 364, 1138], over: 45, words: [[1300, 590, 260]] },
      ],
    },
    tall: {
      width: 1000, height: 1600,
      panels: [
        { shape: [[30, 30], [970, 30], [970, 500], [30, 555]], art: [20, 22, 960], words: [[20, 20, 415], [20, 486, 500]] },
        { shape: [[30, 575], [400, 553], [350, 1002], [30, 977]], art: [15, 600, 370], words: [] },
        { shape: [[420, 552], [970, 520], [970, 1040], [370, 1003]], art: [160, 460, 1040], over: 60, words: [[400, 790, 600]] },
        { shape: [[30, 997], [970, 1060], [970, 1570], [30, 1570]], art: [-72, 880, 1244], over: 75, words: [[630, 1190, 345]] },
      ],
    },
  },
  3: {
    title: 'Domedagsfyren',
    panels: [
      { image: 'cutscenes/3-1.webp', figure: 'cutscenes/3-1-figure.webp', loose: 0.4, texts: [{ kind: 'box', text: 'Ön skakar. Fyren växer.' }], camera: 'quake', lights: [{ beat: 'lightning', at: [0.19, 0.25, 0.7], color: '#d9b8ff' }, { beat: 'glow', at: [0.435, 0.14, 0.2], color: '#8dff3a', free: true }], sound: 0 },
      { image: 'cutscenes/3-2.webp', figure: 'cutscenes/3-2-figure.webp', loose: 0.5, texts: [{ kind: 'speech', text: 'Rör inte den röda knappen.', tail: 'up' }, { kind: 'box', text: 'Måsen rör den röda knappen.' }], camera: 'read', lights: [{ beat: 'glow', at: [0.31, 0.22, 0.24], color: '#9dff4a' }, { beat: 'glow', at: [0.6, 0.68, 0.3], color: '#ff6a5a' }], sound: 1 },
      { image: 'cutscenes/tower.webp', ratio: 900 / 542, backdrop: 'sea', figure: 'cutscenes/tower.webp', texts: [], camera: 'quake', life: 'panic' },
      { image: 'cutscenes/3-3.webp', figure: 'cutscenes/3-3-figure.webp', loose: 0.4, texts: [{ kind: 'box', text: 'God natt, grannar.' }], camera: 'read', lights: [{ beat: 'glow', at: [0.395, 0.15, 0.2], color: '#ff9be0', free: true }], sound: 2 },
    ],
    wide: {
      width: 1600, height: 1000,
      panels: [
        { shape: [[30, 110], [556, 80], [482, 970], [30, 970]], art: [-471, 20, 1707], over: 45, words: [[22, 912, 420]] },
        { shape: [[575, 30], [1570, 30], [1570, 485], [540, 445]], art: [533, -45, 1044], words: [[580, 340, 330], [1300, 22, 280]] },
        { shape: [[538, 465], [900, 479], [842, 970], [497, 970]], art: [560, 460, 285], words: [] },
        { shape: [[920, 480], [1570, 505], [1570, 970], [862, 970]], art: [720, 370, 1084], over: 70, words: [[854, 912, 400]] },
      ],
    },
    tall: {
      width: 1000, height: 1600,
      panels: [
        { shape: [[30, 90], [970, 60], [970, 520], [30, 580]], art: [-10, 22, 1020], over: 25, words: [[20, 474, 560]] },
        { shape: [[30, 600], [970, 540], [970, 1010], [30, 960]], art: [-60, 472, 1060], words: [[25, 872, 440], [700, 528, 290]] },
        { shape: [[30, 980], [400, 1000], [342, 1570], [30, 1570]], art: [62, 1035, 290], words: [] },
        { shape: [[420, 1001], [970, 1030], [970, 1570], [362, 1570]], art: [230, 890, 1227], over: 60, words: [[372, 1490, 500]] },
      ],
    },
  },
};
