/**
 * The drawing kit for the cutscenes: every shape is an SVG path with a thick outline and hard
 * two-tone shading. Characters are built from the same parts at three stages of madness.
 */

/** The black every outline is drawn with. */
export const INK = '#0d0610';
let clips = 0;

/** Which of the keeper's three selves: lighthouse keeper, inventor, mad scientist. */
type Act = 1 | 2 | 3;
type Pair = [string, string];
type Point = [number, number];
type Mouth = 'smile' | 'o' | 'grin' | 'mad';
interface Face {
  look?: Point;
  mouth?: Mouth;
  light?: number;
  wide?: number;
}
interface Pose {
  legs?: number;
  open?: number;
  behindR?: number;
  rL?: number;
  rR?: number;
  tilt?: number;
  hx?: number;
}

/** A part of the picture that moves. The names are the animations in cutscene.css. */
export const move = (how: string, parts: string): string =>
  `<g class="${how
    .split(' ')
    .map((name) => `cut-${name}`)
    .join(' ')}">${parts}</g>`;

// cel shading: shade colour, then the base shifted toward the light, clipped to the shape
export const shaded = (d: string, base: string, shade: string, dx = -9, dy = -5, hi: string | 0 = '', w = 2.5) => {
  const i = `cut-clip-${++clips}`;
  return `<clipPath id="${i}"><path d="${d}"/></clipPath><g clip-path="url(#${i})"><path d="${d}" fill="${shade}"/><path d="${d}" fill="${base}" transform="translate(${dx} ${dy})"/>${hi ? `<path d="${d}" fill="none" stroke="${hi}" stroke-width="7" transform="translate(${-dx * 0.9} ${-dy * 1.3})"/>` : ''}</g><path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
};
export const fill = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;
export const line = (d: string, w: number, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const limb = (d: string, w: number, c: string, s: string) => line(d, w + 5) + line(d, w, s) + `<g transform="translate(-2 -3)">${line(d, w * 0.55, c)}</g>`;
export const oval = (x: number, y: number, a: number, b: number) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0Z`;
export const at = (x: number, y: number, s: number, c: string, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${c}</g>`;
export const mirror = (c: string) => `<g transform="scale(-1 1)">${c}</g>`;
// pipe with metal bands
export const pipe = (d: string, w = 14, c = '#8d8a9c', s = '#4a4660', h = '#d3d0dd') =>
  line(d, w + 5) + line(d, w, s) + `<g transform="translate(-1 ${-w * 0.14})">${line(d, w * 0.6, c)}</g><g transform="translate(-1 ${-w * 0.26})">${line(d, w * 0.16, h)}</g>`;
export const gauge = (x: number, y: number, r: number, a: number, red = 1) =>
  shaded(oval(x, y, r, r), '#8d8a9c', '#4a4660', -3, -3) +
  fill(oval(x, y, r * 0.76, r * 0.76), '#f4ecd2') +
  (red ? `<path d="M${x} ${y}L${x + r * 0.7} ${y - r * 0.2}A${r * 0.72} ${r * 0.72} 0 0 1 ${x + r * 0.45} ${y + r * 0.55}Z" fill="#d8261c"/>` : '') +
  line(`M${x} ${y}L${x + Math.cos(a) * r * 0.6} ${y + Math.sin(a) * r * 0.6}`, 2.5);
export const head = (m: Act, o: Face = {}) => {
  const { look = [0, 0], mouth = 'smile', light = 0, wide = 1 } = o;
  const sk = light ? '#b9f27a' : '#f0a878',
    ss = light ? '#c0663f' : '#a8553a',
    W = '#f6f0e2',
    WS = light ? '#7fae7a' : '#9a93b0';
  let s = '';
  if (m === 3)
    s += shaded(
      'M-30 -40Q-78 -22 -96 -52Q-74 -54 -80 -74Q-108 -78 -100 -108Q-78 -92 -68 -104Q-76 -134 -44 -142Q-38 -118 -18 -126Q-6 -156 26 -142Q20 -118 42 -114Q68 -134 84 -104Q66 -92 80 -78Q106 -72 94 -42Q64 -28 36 -42Z',
      W,
      WS,
      -10,
      -8,
    );
  s += shaded('M34 -14Q54 -26 52 -4Q50 14 34 10Z', sk, ss, -4, -3) + shaded('M-34 -12Q-52 -22 -50 -2Q-48 14 -32 10Z', sk, ss, -4, -3);
  s += shaded('M-34 -52Q-42 6 -30 44Q-10 78 20 60Q44 30 37 -52Q0 -80 -34 -52Z', sk, ss, -13, -4);
  if (m === 3) s += shaded('M-38 0Q-58 34 -46 62Q-30 54 -28 28Z', W, WS, -5, -3) + shaded('M37 -2Q60 30 46 60Q32 52 29 26Z', W, WS, -5, -3);
  if (m < 3)
    s += shaded('M-38 4Q-52 66 -22 92Q-16 84 -10 104Q0 90 8 102Q14 86 24 90Q50 56 41 0Q22 24 2 22Q-20 26 -38 4Z', m === 1 ? W : '#d8b78c', m === 1 ? WS : '#7c5238', -13, -5);
  const M: Record<Mouth, () => string> = {
    smile: () => line('M-16 48Q4 60 24 42', 4),
    o: () => fill(oval(4, 50, 12, 15), INK) + fill(oval(4, 56, 8, 6), '#a82c3a'),
    grin: () =>
      shaded('M-24 38Q4 50 32 32Q28 68 4 70Q-18 66 -24 38Z', '#f8f2dc', '#b9ae94', -4, -3) +
      line('M-22 50Q4 60 30 46', 2) +
      [-10, 3, 16].map((x) => line(`M${x} 42L${x} 68`, 2)).join(''),
    mad: () =>
      shaded('M-30 26Q4 42 38 20Q38 78 6 80Q-26 74 -30 26Z', '#5a0f1e', INK, -6, -8) +
      fill('M-28 29Q4 45 37 23L36 38Q4 56 -26 42Z', '#f8f2dc') +
      [-14, 0, 14, 26].map((x) => line(`M${x} 34L${x} 50`, 1.8)).join('') +
      fill('M-14 72Q6 56 26 68Q8 84 -14 72Z', '#c9303f'),
  };
  if (m === 3) {
    const L = (x: number, y: number, r: number) =>
      shaded(oval(x, y, r, r), '#8d8a9c', '#3c3850', -3, -3) +
      shaded(oval(x, y, r * 0.76, r * 0.76), '#c9ff4a', '#5fae1e', -5, -5) +
      fill(oval(x - r * 0.28, y - r * 0.3, r * 0.2, r * 0.13), '#fff') +
      fill(oval(x + look[0], y + look[1], 3.5, 3.5), INK);
    s += line('M-36 -22L38 -26', 9) + L(-17, -18, 20) + L(19, -22, 24);
  } else {
    const e = (x: number, y: number, a: number, b: number) =>
      shaded(oval(x, y, a, b), '#fffdf0', '#b7a9b8', -4, -2) + fill(oval(x + look[0], y + look[1], m === 2 ? 2.8 : 4, m === 2 ? 2.8 : 4), INK);
    s += e(-14, -16, 11 * wide, 13 * wide) + e(14, -18, 12 * wide, 15 * wide);
    if (m === 1) s += line('M-30 -36L-8 -38', 6, WS) + line('M6 -40L30 -40', 6, WS);
    else s += line('M-32 -44L-8 -36', 5) + line('M4 -38L32 -50', 5);
  }
  s += M[mouth]();
  s += shaded('M-5 -6Q-26 24 -10 34Q8 42 17 28Q18 14 7 -8Z', light ? '#e6b06a' : '#e57a5c', '#8f3a34', -7, -4);
  if (m === 1) s += shaded('M-74 -34Q-46 -48 -42 -74Q-6 -118 40 -78Q46 -52 78 -36Q4 -66 -74 -34Z', '#f7b916', '#9c5a10', -10, -6);
  if (m === 2)
    s +=
      line('M-26 -66L-44 -96', 5, '#7c5238') +
      line('M-6 -74L-12 -108', 5, '#7c5238') +
      line('M16 -74L22 -106', 5, '#7c5238') +
      shaded('M-38 -50Q0 -72 40 -52L39 -66Q0 -86 -38 -64Z', '#7a4526', '#3a1c14') +
      shaded(oval(-14, -66, 14, 11), '#7fe3f2', '#1f7f9e', -4, -3) +
      shaded(oval(18, -68, 15, 12), '#7fe3f2', '#1f7f9e', -4, -3);
  return s;
};
export const COAT: Record<Act, Pair> = { 1: ['#f7b916', '#9c5a10'], 2: ['#c9752e', '#5e2a18'], 3: ['#f1eee4', '#8b86a8'] };
export const hand = (x: number, y: number, m: Act, r = 0, open = 0) => {
  const c: Pair = m === 3 ? ['#ef3f86', '#8a1450'] : ['#f0a878', '#a8553a'];
  return at(
    x,
    y,
    1,
    (open ? limb('M-3 -4L-12 -24', 7, ...c) + limb('M1 -6L0 -28', 7, ...c) + limb('M5 -4L13 -23', 7, ...c) + limb('M8 2L20 -6', 7, ...c) : '') +
      shaded(oval(0, 0, 12, 12), c[0], c[1], -4, -3),
    r,
  );
};
// neck at 0,0
export const body = (m: Act, aL: string, aR: string, o: Pose = {}) => {
  const [c, s] = COAT[m];
  const leg: Pair = m === 3 ? ['#3f3566', '#1b1433'] : ['#2d5d86', '#132a45'];
  const e = (d: string) => {
    const v = (d.match(/-?[\d.]+/g) ?? []).map(Number);
    return v.slice(-2) as Point;
  };
  const hL = e(aL),
    hR = e(aR);
  return (
    (o.legs === 0 ? '' : limb('M-16 140L-22 200L-40 204', 17, ...leg) + limb('M18 140L22 200L44 204', 17, ...leg)) +
    (o.behindR ? limb(aR, 20, c, s) + hand(...hR, m, o.rR || 0, o.open) : '') +
    shaded('M-22 0Q-60 84 -52 156Q0 172 56 152Q52 76 24 -2Z', c, s, -22, -4) +
    line('M2 8Q-4 80 2 160', 2.5) +
    (m === 1 ? [34, 66, 98].map((y) => shaded(oval(12, y, 5, 5), '#5b2f14', '#2a1208', -1, -1)).join('') : '') +
    (m === 2
      ? shaded('M-55 104L55 98L56 116L-55 122Z', '#5a2c18', '#2a1208') +
        shaded('M-40 112l0 26l15 0l0 -28Z', '#8a4a26', '#3a1c14') +
        line('M-34 110L-36 92', 5, '#cfcbd8') +
        line('M30 108L34 88', 6, '#d8261c')
      : '') +
    (m === 3 ? fill('M-12 0L4 44L16 -2Z', '#7fd02a') + shaded('M18 60h26v28h-24Z', c, s, -5, -3) + line('M26 60v-14', 4, '#d8261c') + line('M34 60v-10', 4, '#2f7fe0') : '') +
    limb(aL, 20, c, s) +
    hand(...hL, m, o.rL || 0, o.open) +
    (o.behindR ? '' : limb(aR, 20, c, s) + hand(...hR, m, o.rR || 0, o.open))
  );
};
export const man = (m: Act, h: Face, aL: string, aR: string, o: Pose = {}) => body(m, aL, aR, o) + at(o.hx || 0, -58, 1, head(m, h), o.tilt || 0);
export const gull = (m: Act, o: { open?: number; wing?: string } = {}) =>
  line('M-8 34L-10 58L-20 60', 5, '#c9681a') +
  line('M10 34L12 58L2 60', 5, '#c9681a') +
  shaded('M-70 10L-34 4Q-14 -10 2 -12Q6 -64 30 -64Q54 -62 48 -36Q40 -18 42 2Q36 40 0 40Q-30 38 -70 10Z', '#f3f0ea', '#8d88ab', -12, -6) +
  (o.wing ? shaded(o.wing, '#8f97b8', '#454a70', -6, -4) : shaded('M-48 8Q-14 -6 18 14Q0 36 -48 18Z', '#8f97b8', '#454a70', -6, -4)) +
  (o.open
    ? shaded('M46 -50L78 -56L48 -40Z', '#f79a1e', '#a84d0e', -2, -2) + shaded('M46 -38L70 -26L44 -30Z', '#f79a1e', '#a84d0e', -2, -2)
    : shaded('M46 -52Q70 -48 82 -30Q64 -34 44 -32Z', '#f79a1e', '#a84d0e', -3, -3)) +
  shaded(oval(32, -46, 11, 13), '#fffdf0', '#b7a9b8', -3, -2) +
  fill(oval(35, -44, 3.5, 3.5), INK) +
  (m < 3 ? line('M20 -58L42 -56', 4) : '') +
  (m >= 2 ? line('M12 -48L46 -48', 4) + `<path d="${oval(32, -46, 14, 14)}" fill="${m === 3 ? '#c9ff4a' : '#7fe3f2'}" fill-opacity=".55" stroke="${INK}" stroke-width="3"/>` : '');
// crooked lighthouse, base 0,0, height ~300
export const tower = (m: Act) => {
  const a: Pair = m === 3 ? ['#7a35b0', '#2d1050'] : ['#d8322a', '#5e0f1e'],
    b: Pair = m === 3 ? ['#cfe6a8', '#5d7a63'] : ['#f3e6c8', '#8a7690'];
  return (
    shaded('M-70 0Q-42 -130 -22 -232L40 -238Q46 -120 74 0Z', b[0], b[1], -34, 0) +
    shaded('M-59 -52Q-48 -94 -40 -132L58 -138Q60 -92 66 -58Z', a[0], a[1], -32, 0) +
    shaded('M-32 -180L-22 -232L40 -238L47 -186Z', a[0], a[1], -22, 0) +
    fill('M-14 -2Q-14 -44 6 -44Q26 -42 26 -2Z', INK) +
    fill(oval(4, -158, 8, 11), '#ffd84a') +
    shaded('M-42 -230L60 -242L64 -256L-46 -244Z', '#6b6880', '#2b2740', -20, 0)
  );
};
export const steel: Pair = ['#8d8a9c', '#3c3850'];
export const gear = (x: number, y: number, r: number, k: number, c: Pair = ['#d08a2a', '#6a3510'], rot = 0) => {
  let d = '';
  for (let i = 0; i < k; i++) {
    const t = (q: number) => rot + ((i + q) * 2 * Math.PI) / k;
    const P = (q: number, R: number) => `${(x + Math.cos(t(q)) * R).toFixed(1)} ${(y + Math.sin(t(q)) * R).toFixed(1)}`;
    d += `${i ? 'L' : 'M'}${P(0, r)}L${P(0.12, r * 1.22)}L${P(0.42, r * 1.22)}L${P(0.54, r)}`;
  }
  return shaded(d + 'Z', ...c, -10, -8) + shaded(oval(x, y, r * 0.5, r * 0.5), c[1], '#2a1208', -4, -4) + shaded(oval(x, y, r * 0.2, r * 0.2), ...steel, -3, -3);
};
export const burst = (x: number, y: number, r1: number, r2: number, k: number, c: string, ph = 0) => {
  let d = '';
  for (let i = 0; i < k * 2; i++) {
    const a = ph + (i * Math.PI) / k,
      j = 1 + 0.22 * Math.sin(i * 7.3);
    const r = (i % 2 ? r1 : r2) * j;
    d += `${i ? 'L' : 'M'}${(x + Math.cos(a) * r).toFixed(1)} ${(y + Math.sin(a) * r * 0.8).toFixed(1)}`;
  }
  return fill(d + 'Z', c);
};
export const cloud = (pts: number[][], c: string, s: string) =>
  pts.map(([x, y, r]) => fill(oval(x, y, r + 3, r + 3), INK)).join('') +
  pts.map(([x, y, r]) => fill(oval(x, y, r, r), s)).join('') +
  pts.map(([x, y, r]) => fill(oval(x - r * 0.18, y - r * 0.2, r * 0.76, r * 0.74), c)).join('');
