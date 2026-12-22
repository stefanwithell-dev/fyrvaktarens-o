import { ResearchAct } from '../game/duel.models';
import { INK, burst, body, cloud, fill, gauge, gear, gull, head, line, man, mirror, move, at, oval, pipe, shaded, steel, tower } from './art';

/** The three cutscenes, three frames each, drawn on a 640 × 360 stage. */
const backdrop = (c: string) => fill('M0 0H640V360H0Z', c);
// crooked plank walls of the room under the lamp, swallowed by black at the edges
const room = (w1: string, w2: string, fl: string, fl2: string) =>
  backdrop(w2) +
  [0, 1, 2, 3, 4, 5, 6, 7].map((i) => fill(`M${60 + i * 70} -10L${130 + i * 70 - (i % 2) * 6} -10L${120 + i * 62} 250L${66 + i * 62} 250Z`, i % 2 ? w1 : w2)).join('') +
  [0, 1, 2, 3, 4, 5, 6].map((i) => line(`M${130 + i * 70} 0L${122 + i * 62} 250`, 3)).join('') +
  fill('M-10 262L120 232L540 232L650 268V370H-10Z', fl) +
  fill('M150 370L240 232L420 232L520 370Z', fl2) +
  [
    [60, 248, -40, 300],
    [200, 232, 110, 370],
    [330, 232, 330, 370],
    [450, 232, 540, 370],
  ]
    .map((p) => line(`M${p[0]} ${p[1]}L${p[2]} ${p[3]}`, 2.5))
    .join('') +
  line('M10 300L640 292', 2);
const beams = fill('M-10 -10H650V14L470 34L300 20L120 40L-10 22Z', INK) + fill('M-10 -10H70L34 130L52 250L-10 380Z', INK) + fill('M650 -10H586L616 120L596 240L650 380Z', INK);
const dark = (d: string) => fill(d, INK);
const tools =
  dark('M-10 370V322Q40 300 74 326L92 314Q104 298 120 312L112 330Q150 322 176 342L190 370Z') + dark('M470 370Q480 336 520 340L528 300L546 298L548 338Q600 318 650 326V370Z');
const lens = (on: number) =>
  shaded('M250 238L262 200H378L392 238Z', ...steel, -20, 0) +
  shaded('M268 200Q236 130 272 66Q320 40 368 66Q404 130 372 200Z', on ? '#fff6b8' : '#f7c93a', on ? '#ffc92e' : '#b0601a', -22, -4, on ? 0 : '#ffe99a') +
  [90, 112, 134, 156, 178].map((y) => line(`M${256 + Math.abs(134 - y) * 0.12} ${y}Q320 ${y + 12} ${385 - Math.abs(134 - y) * 0.12} ${y}`, 2.5)).join('') +
  shaded('M258 70Q320 6 382 70Q320 48 258 70Z', ...['#c9752e', '#5e2a18'], -14, -4);

const scene1A = (): string =>
  backdrop('#1c1230') +
  fill('M90 40L560 30L590 240H70Z', '#e8703a') +
  fill('M90 40L560 30L566 90Q320 130 84 100Z', '#8a2f5c') +
  fill(oval(470, 168, 30, 30), '#ffd84a') +
  fill('M74 190Q330 176 586 188L590 244H70Z', '#3b2a6a') +
  fill('M410 190h120l-20 8h-70ZM430 206h80l-20 6h-40Z', '#f2a13c') +
  [84, 205, 440, 570].map((x, i) => shaded(`M${x - 8} 24L${x + 9} 24L${x + (i < 2 ? 4 : 20)} 246L${x - (i < 2 ? 18 : 0)} 246Z`, '#7a4526', '#2a1016', -7, 0)).join('') +
  fill('M-10 250L70 238H590L650 252V370H-10Z', '#4a2238') +
  fill('M180 238H470L560 370H90Z', '#c9753a') +
  fill('M250 238H400L440 370H210Z', '#e89a4c') +
  line('M-10 296H650', 2.5) +
  line('M220 238L160 370M330 238V370M430 238L500 370', 2.5) +
  pipe('M390 226H500V262H640', 14) +
  move('warm', lens(0)) +
  gauge(404, 214, 15, -2) +
  move(
    'rub',
    at(196, 160, 0.86, man(1, { look: [4, -2] }, 'M-24 16Q-70 60 -52 104', 'M20 18Q60 34 84 -14')) +
      fill('M258 128q22 -14 30 6q-4 22 -28 18Z', '#f3e6c8') +
      line('M258 128q22 -14 30 6q-4 22 -28 18Z', 2.5),
  ) +
  move('bob', at(506, 190, 0.8, mirror(gull(1))) + line('M446 160l-8 14', 5, '#cfcbd8')) +
  beams +
  tools;
const scene1B = (): string =>
  backdrop('#24101e') +
  fill('M150 -10H470L560 370H60Z', '#5e2a20') +
  fill('M250 -10H400L440 370H170Z', '#8a4426') +
  shaded('M40 210L120 176H560L620 216V380H20Z', '#2f6fd0', '#122c66', -60, -4, '#7db4f6') +
  fill('M150 206H500L530 380H120Z', INK) +
  move('spin', gear(240, 300, 62, 10)) +
  move('spin back', gear(368, 262, 46, 9, steel, 0.2)) +
  move('spin', gear(444, 340, 54, 10, ['#d8322a', '#5e0f1e'], 0.3)) +
  move('spin back', gear(150, 370, 40, 8, steel)) +
  [
    [136, 196],
    [330, 190],
    [520, 196],
  ]
    .map(([x, y]) => shaded(oval(x, y, 7, 6), ...steel, -2, -2))
    .join('') +
  gauge(574, 270, 28, -1.2) +
  pipe('M30 250Q-10 180 40 120V-10', 20) +
  move('bob', at(300, 118, 1.4, gull(1, { open: 1 }))) +
  move(
    'drop',
    at(
      424,
      186,
      1.15,
      shaded('M-9 -18L9 -14L6 -4L-11 -8Z', '#d3d0dd', '#5a5670', -3, -2) +
        shaded('M-7 -7L3 -5L-4 28L-8 26Z', '#d3d0dd', '#5a5670', -2, 0) +
        line('M-7 2L1 4M-8 10L-1 12M-9 18L-2 20', 2),
      18,
    ) + line('M422 146l-3 -22M440 150l3 -24', 3, '#ffd84a'),
  ) +
  dark('M-10 -10H110L60 60L-10 90Z') +
  dark('M650 -10H520L590 70L650 100Z') +
  dark('M-10 370V330Q50 336 70 370Z');
const scene1C = (): string =>
  backdrop('#f08a1c') +
  move('pulse', burst(400, 150, 170, 520, 15, '#ffd84a')) +
  move('pulse late', burst(400, 150, 110, 300, 13, '#fff6c8', 0.2)) +
  at(440, 30, 0.8, `<g transform="translate(-320 0)">${lens(1)}</g>`) +
  fill('M-10 300Q300 262 650 300V370H-10Z', '#5e1f28') +
  move(
    'bolt',
    [
      [330, 60, 360, 100, 344, 104, 384, 150],
      [520, 40, 500, 90, 520, 92, 492, 150],
    ]
      .map(
        (p) =>
          line(`M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}L${p[6]} ${p[7]}`, 9, '#3aa8ff') +
          line(`M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}L${p[6]} ${p[7]}`, 3, '#fff'),
      )
      .join(''),
  ) +
  move('lunge', at(168, 300, 1.9, body(2, 'M-24 16Q-60 50 -76 80', 'M20 18Q50 40 70 60', { legs: 0 }) + at(0, -58, 1, head(2, { look: [3, -1], mouth: 'grin', wide: 1.25 }), -6))) +
  move('hop', at(560, 262, 0.95, mirror(gull(1, { open: 1, wing: 'M-10 6Q-50 -50 -84 -58Q-60 -20 -50 14Q-20 30 -10 6Z' })))) +
  dark('M-10 -10H60L20 90L-10 130Z') +
  dark('M650 370H470Q540 330 650 322Z');
const coffee = (hot: number) =>
  shaded('M250 262L236 230H470L456 262Z', ...steel, -30, 0) +
  shaded('M250 236Q216 150 262 92Q350 44 440 92Q490 150 456 236Z', '#2f7fe0', '#0f2a66', -40, -4, '#9ccbff') +
  shaded('M300 74Q350 -14 404 74Q352 54 300 74Z', '#d8322a', '#5e0f1e', -14, -4) +
  gauge(300, 130, 24, hot ? 0.5 : -2) +
  gauge(404, 126, 20, hot ? 0.7 : -1.4) +
  gauge(352, 112, 15, hot ? 0.3 : -2) +
  shaded('M318 164H388V230H318Z', '#1a1230', INK, -4, -3) +
  shaded('M334 158H372V176H362V186H344V176H334Z', ...steel, -6, -2) +
  fill('M350 186h6v20h-6Z', '#6a3510') +
  shaded('M334 204H372L368 230H340Z', '#f3e6c8', '#8a7690', -9, 0) +
  [262, 280, 428, 446].map((x, i) => shaded(oval(x, 196 + (i % 2) * 4, 6, 6), i % 2 ? '#f7b916' : '#d8322a', '#5e0f1e', -2, -2)).join('');
const scene2A = (): string =>
  room('#6a2a26', '#431824', '#5e3a3a', '#c9a878') +
  fill('M150 -10L240 -10L380 250H60Z', '#ffffff14') +
  pipe('M250 170H150V60H90V-10', 16) +
  pipe('M460 150H540V50H610', 18) +
  pipe('M456 220Q520 230 520 300H640', 14) +
  move('shake', coffee(1)) +
  move(
    'steam',
    [
      [262, 60],
      [446, 64],
    ]
      .map(([x, y], i) =>
        cloud(
          [
            [x, y, 12],
            [x + (i ? 16 : -16), y - 18, 16],
            [x + (i ? 6 : -6), y - 40, 12],
          ],
          '#e9e4ee',
          '#8b86a8',
        ),
      )
      .join(''),
  ) +
  move(
    'jitter',
    at(156, 176, 0.84, man(2, { look: [3, 1], mouth: 'grin', wide: 1.2 }, 'M-24 16Q-74 44 -66 -12', 'M20 18Q58 60 84 24', { tilt: 5 })) +
      shaded('M88 150L122 146L118 174L96 176Z', '#f3e6c8', '#8a7690', -7, 0) +
      line('M88 152q-14 2 -8 14q4 6 12 2', 4, '#f3e6c8') +
      line('M76 128l-8 -8M66 146l-10 -2M132 128l8 -8', 3, '#ffd84a'),
  ) +
  [0, 1, 2, 3, 4].map((i) => shaded(`M${498 - (i % 2) * 7} ${262 - i * 17}h32l-4 17h-24Z`, '#f3e6c8', '#8a7690', -9, 0)).join('') +
  move('bob', at(548, 240, 0.62, mirror(gull(2)))) +
  beams +
  tools;
const scene2B = (): string =>
  backdrop('#1b0b2a') +
  move(
    'boom',
    burst(340, 190, 190, 520, 13, '#6b1f5c') +
      burst(340, 190, 130, 330, 12, '#d8322a', 0.2) +
      burst(340, 190, 96, 230, 12, '#f7a516', 0.1) +
      burst(340, 190, 60, 140, 11, '#fff6c8'),
  ) +
  move(
    'scatter',
    at(196, 120, 1, shaded('M-50 30Q-64 -30 -10 -56Q0 -20 26 -16L10 30L-14 14Z', '#2f7fe0', '#0f2a66', -10, -4, '#9ccbff'), -24) +
      at(478, 92, 1, shaded('M-30 40L-46 -10Q-10 -60 44 -30Q56 20 30 34L6 10Z', '#2f7fe0', '#0f2a66', -12, -4, '#9ccbff'), 20) +
      at(350, 52, 1, shaded('M-46 14Q0 -70 48 14Q0 -6 -46 14Z', '#d8322a', '#5e0f1e', -12, -4), -14) +
      at(520, 214, 1, gauge(0, 0, 24, 0.6) + line('M-20 14l-14 18l14 4', 5, '#cfcbd8'), 30) +
      at(118, 216, 1, shaded('M-16 -14L18 -14L12 16L-10 16Z', '#f3e6c8', '#8a7690', -7, 0), -40),
  ) +
  move(
    'billow',
    cloud(
      [
        [60, 330, 56],
        [140, 342, 48],
        [220, 330, 54],
        [310, 346, 50],
        [400, 334, 56],
        [490, 344, 50],
        [580, 328, 60],
      ],
      '#7fd02a',
      '#2c6a1e',
    ),
  ) +
  move(
    'scatter',
    at(
      96,
      150,
      0.7,
      at(
        0,
        0,
        1,
        fill('M-24 0Q-60 80 -40 130L-80 170L-66 180L-20 146L20 150L60 176L70 164L40 126Q40 60 22 0Z', INK) +
          line('M-20 14L-80 -30M20 14L84 -20', 22) +
          fill(oval(0, -44, 38, 48), INK) +
          line('M-24 -70L-60 -110M-6 -80L-14 -130M16 -80L40 -126', 7),
        -28,
      ),
    ),
  ) +
  move('scatter', at(576, 140, 0.8, fill('M-70 10Q-20 -10 2 -12Q6 -64 40 -60L70 -50L46 -36Q50 40 0 40Z', INK) + fill('M-10 0Q-10 -70 -50 -90Q-40 -40 -40 10Z', INK), 24));
const scene2C = (): string =>
  backdrop('#0f1a24') +
  fill('M200 -10H440L600 370H40Z', '#1f4a34') +
  fill('M270 -10H380L470 370H170Z', '#3f8a2e') +
  pipe('M60 -10V120H-10', 18) +
  pipe('M640 90H560V-10', 18) +
  line('M430 40Q470 90 520 60', 5) +
  cloud(
    [
      [120, 300, 50],
      [200, 280, 46],
      [440, 284, 48],
      [520, 300, 54],
      [320, 300, 60],
    ],
    '#4f9e24',
    '#1c4a1c',
  ) +
  move(
    'rise',
    at(
      320,
      218,
      0.98,
      body(3, 'M-22 14Q-92 14 -100 -62', 'M22 14Q92 10 104 -66', { open: 1, rL: -14, rR: 14, legs: 0 }) + at(0, -56, 1, head(3, { mouth: 'mad', light: 1, look: [3, 2] }), 4),
    ),
  ) +
  move(
    'billow',
    cloud(
      [
        [30, 350, 56],
        [110, 356, 44],
        [190, 352, 42],
        [270, 364, 40],
        [360, 360, 44],
        [450, 352, 46],
        [540, 356, 44],
        [620, 346, 56],
      ],
      '#a6ee3a',
      '#3f8a2e',
    ),
  ) +
  move('hop', at(510, 254, 0.85, mirror(gull(3, { open: 1 })))) +
  move('bolt', line('M236 40l14 26l-12 2l16 28M418 30l-10 26l12 0l-14 30', 4, '#c9ff4a')) +
  dark('M-10 -10H80L30 80L44 200L-10 260Z') +
  dark('M650 -10H570L612 90L600 210L650 270Z');
const stars = [
  [60, 40],
  [130, 90],
  [210, 30],
  [520, 60],
  [590, 120],
  [470, 24],
  [40, 150],
  [560, 30],
]
  .map(([x, y]) => fill(oval(x, y, 2, 2), '#e9d8ff'))
  .join('');
const scene3A = (): string =>
  backdrop('#160a34') +
  fill('M-10 -10H650V120Q420 60 330 130Q200 50 -10 140Z', '#2c1460') +
  fill('M-10 -10H650V50Q430 10 320 70Q190 10 -10 70Z', '#4a1f86') +
  stars +
  fill('M-10 262Q320 246 650 262V370H-10Z', '#123a5a') +
  fill('M250 270h160l-30 8h-100ZM230 290h200l-40 8h-130Z', '#7fd02a') +
  fill('M60 380Q130 262 250 258L420 256Q540 270 600 380Z', INK) +
  fill('M84 380Q150 274 250 266L330 264Q330 330 290 380Z', '#3b2a5c') +
  move(
    'grow',
    `<g transform="translate(334 268) scale(.8) translate(-334 -268)">` +
      at(
        334,
        268,
        1,
        tower(3) +
          pipe('M66 -60Q120 -60 112 -120Q104 -160 54 -150', 12) +
          pipe('M-58 -40Q-110 -40 -100 -100Q-92 -124 -44 -122', 12) +
          shaded(oval(112, -110, 17, 17), '#c9ff4a', '#3f8a2e', -5, -5) +
          shaded(oval(-100, -86, 14, 14), '#ef3f86', '#8a1450', -5, -5),
      ) +
      `<g transform="translate(334 268) translate(6 -250)">` +
      shaded('M-44 0Q-54 -56 6 -64Q64 -58 56 -6Z', '#7fd02a', '#1f5a1e', -14, -6, '#d8ff8a') +
      '</g></g>',
  ) +
  line('M300 266L276 300L296 318L262 372M370 262L400 296L382 316L424 372', 8) +
  move('bolt', line('M300 266L276 300L296 318L262 372M370 262L400 296L382 316L424 372', 3, '#c9ff4a')) +
  move(
    'bolt late',
    [
      [90, 0, 130, 60, 108, 64, 160, 130],
      [560, 0, 520, 54, 546, 58, 490, 120],
    ]
      .map(
        (p) =>
          line(`M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}L${p[6]} ${p[7]}`, 8, '#b06cff') +
          line(`M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}L${p[6]} ${p[7]}`, 3, '#fff'),
      )
      .join(''),
  ) +
  move(
    'rubble',
    shaded('M150 300l24 -10l14 18l-22 14Z', '#6b6880', '#2b2740') +
      shaded('M470 296l26 4l-6 22l-24 -6Z', '#6b6880', '#2b2740') +
      shaded('M200 230l14 -6l8 12l-12 8Z', '#6b6880', '#2b2740'),
  ) +
  dark('M-10 370V300Q50 320 96 370Z') +
  dark('M650 370V290Q580 316 540 370Z');
const scene3B = (): string =>
  backdrop('#24081e') +
  fill('M120 -10H520L640 370H0Z', '#4a1030') +
  pipe('M40 -10V90Q40 130 -10 130', 20) +
  pipe('M600 -10V60Q600 100 650 100', 20) +
  move('jitter', at(186, 196, 1.7, body(3, 'M-22 14Q-70 60 -90 100', 'M22 14Q60 60 70 120', { legs: 0 }) + at(0, -52, 1, head(3, { mouth: 'grin', look: [8, 7] }), 7))) +
  shaded('M-10 300L90 250H650V380H-10Z', '#2f9e3a', '#0f4a26', 0, -40, '#9cf07a') +
  line('M-10 336L650 330', 3) +
  shaded(oval(430, 276, 96, 34), ...steel, -26, -6) +
  move('throb', shaded('M352 268Q352 206 430 204Q508 206 508 268Q430 300 352 268Z', '#ff2f22', '#7a0a14', -26, -8, '#ff9a7a') + fill(oval(396, 226, 18, 8), '#ffd0c0')) +
  [
    [120, 300],
    [160, 296],
    [590, 290],
    [230, 318],
  ]
    .map(([x, y], i) => shaded(oval(x, y, 12, 8), ['#f7b916', '#2f7fe0', '#f7b916', '#ef3f86'][i], INK, -3, -2))
    .join('') +
  move('stomp', at(476, 122, 1.45, mirror(gull(3, { open: 1 })))) +
  line('M372 194l-14 -10M384 178l-8 -14M524 214l16 -8', 4, '#ffd84a') +
  dark('M-10 -10H100L30 60L-10 90Z') +
  dark('M650 370V318Q560 336 500 370Z') +
  dark('M-10 370V340Q80 340 130 370Z');
const scene3C = (): string =>
  backdrop('#12082c') +
  fill('M-10 -10H650V90Q320 170 -10 60Z', '#3a1670') +
  stars +
  fill('M-10 214H650V370H-10Z', '#12325a') +
  fill('M-10 214H650V226Q300 240 -10 226Z', '#ef3f86') +
  move('ray', fill('M168 120L650 -10V190Z', '#ef3f86') + fill('M168 122L650 30V150Z', '#ff9ac4') + fill('M168 124L650 62V118Z', '#fff')) +
  move(
    'shake',
    [
      [420, 216, 0.2],
      [520, 220, 0.26],
      [598, 216, 0.18],
    ]
      .map(
        ([x, y, s]) => fill(`M${x - 44} ${y + 4}Q${x} ${y - 14} ${x + 46} ${y + 4}Z`, INK) + at(x, y - 4, s, tower(1) + shaded('M-30 -254Q8 -310 50 -262Z', '#d8322a', '#5e0f1e')),
      )
      .join(''),
  ) +
  line('M512 128l-8 -12M530 124l2 -14M588 150l12 -8', 3, '#ffd84a') +
  fill('M-10 380V250Q60 214 190 262Q260 300 280 380Z', INK) +
  fill('M-10 380V262Q50 232 110 250Q90 320 60 380Z', '#3f7a2a') +
  at(110, 262, 0.62, tower(3) + pipe('M66 -60Q120 -60 112 -120Q104 -160 54 -150', 12) + shaded(oval(112, -110, 17, 17), '#c9ff4a', '#3f8a2e', -5, -5)) +
  at(
    114,
    106,
    0.62,
    shaded('M-40 2Q-60 -60 0 -72Q62 -60 56 -4Z', '#7fd02a', '#1f5a1e', -14, -6, '#d8ff8a') +
      shaded('M10 -34L92 -20L96 40L14 6Z', ...steel, -8, -6) +
      shaded('M88 -32L108 -30L112 52L92 48Z', '#ef3f86', '#8a1450', -5, -4),
  ) +
  move('laugh', at(396, 316, 0.92, man(3, { mouth: 'mad', look: [4, -3] }, 'M-22 14Q-88 0 -86 -66', 'M22 14Q80 -6 100 -70', { open: 1, rL: -10, rR: 16, legs: 0, tilt: -6 }))) +
  move('hop', at(548, 318, 0.9, gull(3, { open: 1, wing: 'M-10 6Q-46 -40 -90 -44Q-66 -10 -54 16Q-20 30 -10 6Z' }))) +
  dark('M260 380Q400 346 650 356V380Z') +
  dark('M-10 -10H70L20 40L-10 60Z');

export interface Cutscene {
  title: string;
  frames: { draw: () => string; caption: string }[];
}

/** The scene that ends each act of the research. */
export const CUTSCENES: Record<ResearchAct, Cutscene> = {
  1: {
    title: 'En gnista',
    frames: [
      { draw: scene1A, caption: 'Allt är lugnt i fyren. Men måsen har hittat en skruv.' },
      { draw: scene1B, caption: 'Pling.' },
      { draw: scene1C, caption: '”Det där var ju … intressant!”' },
    ],
  },
  2: {
    title: 'Lite för mycket kaffe',
    frames: [
      { draw: scene2A, caption: 'Kaffemaskin 3000 går varm. Sjuttonde koppen.' },
      { draw: scene2B, caption: 'KABOOM!' },
      { draw: scene2C, caption: '”JAG SER ALLT SÅ KLART NU!”' },
    ],
  },
  3: {
    title: 'Domedagsfyren',
    frames: [
      { draw: scene3A, caption: 'Ön skakar. Fyren växer.' },
      { draw: scene3B, caption: '”Rör inte den röda knappen.” Måsen rör den röda knappen.' },
      { draw: scene3C, caption: 'God natt, grannar.' },
    ],
  },
};
