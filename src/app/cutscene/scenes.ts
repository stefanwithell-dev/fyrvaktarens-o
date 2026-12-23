import { ResearchAct } from '../game/duel.models';

/** How the camera treats a picture: creep closer, back away, tremble or get hit by the blast. */
export type CameraMove = 'in' | 'out' | 'quake' | 'blast';

/** Lettering on a panel: the narrator's yellow box, a speech bubble or a drawn sound effect. */
export interface Lettering {
  kind: 'box' | 'speech' | 'sfx';
  text: string;
  /** Where it sits, as CSS insets measured from the edges of the panel. */
  at: { left?: string; right?: string; top?: string; bottom?: string };
  /** The side of the bubble that points at the speaker. */
  tail?: 'left' | 'up';
}

export interface CutsceneFrame {
  /** Path under `public/`, 16:9. */
  image: string;
  texts: Lettering[];
  camera: CameraMove;
  /** The point that must stay in view: the camera moves around it and the panel is cropped towards it. */
  focus: string;
}

export interface Cutscene {
  title: string;
  frames: CutsceneFrame[];
}

/** The scene that ends each act of the research, three panels each on one comic page. */
export const CUTSCENES: Record<ResearchAct, Cutscene> = {
  1: {
    title: 'En gnista',
    frames: [
      { image: 'cutscenes/1-1.webp', texts: [{ kind: 'box', text: 'Allt är lugnt i fyren.', at: { left: '-2px', top: '-2px' } }, { kind: 'box', text: 'Men måsen har hittat en skruv.', at: { left: '-2px', bottom: '-2px' } }], camera: 'in', focus: '80% 40%' },
      { image: 'cutscenes/1-2.webp', texts: [{ kind: 'sfx', text: 'Pling!', at: { left: '14%', top: '12%' } }], camera: 'in', focus: '50% 5%' },
      { image: 'cutscenes/1-3.webp', texts: [{ kind: 'speech', text: 'Det där var ju … intressant!', at: { left: '52%', bottom: '7%' }, tail: 'left' }], camera: 'in', focus: '32% 45%' },
    ],
  },
  2: {
    title: 'Lite för mycket kaffe',
    frames: [
      { image: 'cutscenes/2-1.webp', texts: [{ kind: 'box', text: 'Kaffemaskin 3000 går varm.', at: { left: '-2px', top: '-2px' } }, { kind: 'box', text: 'Sjuttonde koppen.', at: { left: '-2px', bottom: '-2px' } }], camera: 'quake', focus: '50% 40%' },
      { image: 'cutscenes/2-2.webp', texts: [{ kind: 'sfx', text: 'KABOOM!', at: { left: '24%', bottom: '4%' } }], camera: 'blast', focus: '50% 50%' },
      { image: 'cutscenes/2-3.webp', texts: [{ kind: 'speech', text: 'JAG SER ALLT SÅ KLART NU!', at: { left: '64%', top: '15%' }, tail: 'left' }], camera: 'in', focus: '43% 28%' },
    ],
  },
  3: {
    title: 'Domedagsfyren',
    frames: [
      { image: 'cutscenes/3-1.webp', texts: [{ kind: 'box', text: 'Ön skakar. Fyren växer.', at: { left: '-2px', bottom: '-2px' } }], camera: 'quake', focus: '45% 10%' },
      { image: 'cutscenes/3-2.webp', texts: [{ kind: 'speech', text: 'Rör inte den röda knappen.', at: { left: '4%', bottom: '3%' }, tail: 'up' }, { kind: 'box', text: 'Måsen rör den röda knappen.', at: { right: '-2px', top: '-2px' } }], camera: 'in', focus: '60% 0%' },
      { image: 'cutscenes/3-3.webp', texts: [{ kind: 'box', text: 'God natt, grannar.', at: { left: '-2px', bottom: '-2px' } }], camera: 'out', focus: '72% 45%' },
    ],
  },
};
