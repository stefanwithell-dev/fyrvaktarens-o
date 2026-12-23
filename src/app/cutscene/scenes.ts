import { ResearchAct } from '../game/duel.models';

/** How the camera treats a picture: creep closer, back away, tremble or get hit by the blast. */
export type CameraMove = 'in' | 'out' | 'quake' | 'blast';

export interface CutsceneFrame {
  /** Path under `public/`, 16:9. */
  image: string;
  caption: string;
  camera: CameraMove;
  /** The point the camera moves around, as a CSS transform origin. */
  focus: string;
}

export interface Cutscene {
  title: string;
  frames: CutsceneFrame[];
}

/** The scene that ends each act of the research, three pictures each. */
export const CUTSCENES: Record<ResearchAct, Cutscene> = {
  1: {
    title: 'En gnista',
    frames: [
      { image: 'cutscenes/1-1.webp', caption: 'Allt är lugnt i fyren. Men måsen har hittat en skruv.', camera: 'in', focus: '80% 36%' },
      { image: 'cutscenes/1-2.webp', caption: 'Pling.', camera: 'in', focus: '50% 60%' },
      { image: 'cutscenes/1-3.webp', caption: '”Det där var ju … intressant!”', camera: 'in', focus: '32% 45%' },
    ],
  },
  2: {
    title: 'Lite för mycket kaffe',
    frames: [
      { image: 'cutscenes/2-1.webp', caption: 'Kaffemaskin 3000 går varm. Sjuttonde koppen.', camera: 'quake', focus: '50% 45%' },
      { image: 'cutscenes/2-2.webp', caption: 'KABOOM!', camera: 'blast', focus: '50% 50%' },
      { image: 'cutscenes/2-3.webp', caption: '”JAG SER ALLT SÅ KLART NU!”', camera: 'in', focus: '43% 28%' },
    ],
  },
  3: {
    title: 'Domedagsfyren',
    frames: [
      { image: 'cutscenes/3-1.webp', caption: 'Ön skakar. Fyren växer.', camera: 'quake', focus: '50% 60%' },
      { image: 'cutscenes/3-2.webp', caption: '”Rör inte den röda knappen.” Måsen rör den röda knappen.', camera: 'in', focus: '60% 55%' },
      { image: 'cutscenes/3-3.webp', caption: 'God natt, grannar.', camera: 'out', focus: '72% 75%' },
    ],
  },
};
