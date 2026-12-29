import type { EmojiId } from '../shared/emoji';
import { EMOJI_ART } from './emojiData';

/**
 * Frame-by-frame pixel animation for each reaction. Every animation is FRAMES frames of FRAME_MS each
 * (2 seconds in all) on a 16 x 16 canvas; the 12 x 12 face is drawn inside it, with room around it for
 * steam, sparks, tears and the "!". Frames are built from the still art in emojiArt.ts plus small
 * per-frame changes (an offset, a swapped row or two, and a few extra pixels).
 */
export const FRAMES = 16;
export const FRAME_MS = 125;
export const ANIM_MS = FRAMES * FRAME_MS;
export const CANVAS = 16;

type Px = [x: number, y: number, ch: string];
interface Spec {
  /** The 12 rows of the face this frame. */
  face: string[];
  /** Where the face's top-left sits on the canvas. */
  ox: number;
  oy: number;
  /** Extra pixels in canvas coordinates, drawn over the face. */
  over?: Px[];
  /** Extra pixels drawn behind the face. */
  under?: Px[];
  /** Swap one face colour letter for another (the angry blush). */
  swap?: [from: string, to: string];
}

const art = (id: EmojiId) => EMOJI_ART[id];
const withRows = (rows: string[], from: number, repl: string[]) => rows.map((r, i) => (i >= from && i < from + repl.length ? repl[i - from]! : r));
const blank = () => Array.from({ length: CANVAS }, () => '.'.repeat(CANVAS));
const put = (g: string[], x: number, y: number, ch: string) => {
  if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) return;
  const r = g[y]!;
  g[y] = r.slice(0, x) + ch + r.slice(x + 1);
};

function render(s: Spec): string[] {
  const g = blank();
  for (const [x, y, c] of s.under ?? []) put(g, x, y, c);
  s.face.forEach((row, ry) =>
    [...row].forEach((ch, rx) => {
      if (ch === '.') return;
      put(g, s.ox + rx, s.oy + ry, s.swap && ch === s.swap[0] ? s.swap[1] : ch);
    }),
  );
  for (const [x, y, c] of s.over ?? []) put(g, x, y, c);
  return g;
}

const I = Array.from({ length: FRAMES }, (_, i) => i);

// ---------- laugh: shakes up and down, mouth opens and closes ----------
const laughOpen = art('laugh');
const laughShut = withRows(laughOpen, 5, ['KYYYYYYYYYYK', 'KYKKKKKKKKYK', 'KYYKEEEEKYYK', '.KYYKKKKYYK.']);
const laugh = I.map((i): Spec => ({
  face: i % 4 < 2 ? laughOpen : laughShut,
  ox: 2,
  oy: 3 + [0, -1, 0, -2, -1, 0, -2, -1][i % 8]!,
  // tears of joy fly off on every other bounce
  over: i % 4 === 1 ? [[2, 6, 'B'], [13, 6, 'B']] : i % 4 === 3 ? [[1, 4, 'B'], [14, 4, 'B']] : [],
}));

// ---------- cool: sunglasses slide down, a glint, a smirk ----------
const coolBare = withRows(art('cool'), 4, ['KYYKYYYYKYYK', 'KYYYYYYYYYYK']);
const shadesTop = 'KKKWKKKKWKKK';
const shadesLow = 'KYKKYYYYKKYK';
const coolSlide = [-4, -3, -1, 1, 2, 2]; // rows above/below the final spot, per early frame
const cool = I.map((i): Spec => {
  const o: Px[] = [];
  const row = i < coolSlide.length ? coolSlide[i]! : 2;
  if (i >= 1) {
    const y = 3 + 2 + row; // canvas row of the shades' top
    [...shadesTop].forEach((c, x) => c !== 'Y' && put0(o, 2 + x, y, c));
    [...shadesLow].forEach((c, x) => c !== 'Y' && put0(o, 2 + x, y + 1, c));
  }
  // the glint: a little star twinkles at the top right
  const star: Px[][] = [[[13, 3, 'W']], [[13, 2, 'W'], [12, 3, 'W'], [13, 3, 'W'], [14, 3, 'W'], [13, 4, 'W']], [[13, 1, 'W'], [13, 2, 'W'], [11, 3, 'W'], [12, 3, 'W'], [13, 3, 'W'], [14, 3, 'W'], [15, 3, 'W'], [13, 4, 'W'], [13, 5, 'W']], [[13, 2, 'W'], [12, 3, 'W'], [13, 3, 'W'], [14, 3, 'W'], [13, 4, 'W']]];
  if (i >= 8 && i <= 11) o.push(...star[i - 8]!);
  return { face: coolBare, ox: 2, oy: 3, over: o };
});
function put0(o: Px[], x: number, y: number, c: string) {
  o.push([x, y, c]);
}

// ---------- angry: trembles, turns red, steam puffs ----------
const angryFace = art('angry');
const shake = [0, 1, -1, 1, -1, 1, 0, -1, 1, -1, 1, -1, 1, 0, -1, 1];
const angry = I.map((i): Spec => {
  const o: Px[] = [];
  // steam: grey puffs rise from both sides of the head, two at a time
  for (const k of [0, 1]) {
    const t = (i + k * 3) % 6;
    const y = 4 - t;
    if (i >= 3 && y >= 0) {
      const lx = 1 + (k === 0 ? 0 : 1);
      const rx = 13 - (k === 0 ? 0 : 1);
      for (const x of [lx, rx]) {
        o.push([x, y, 'G'], [x + 1, y, 'G'], [x, y + 1, 'G'], [x + 1, y + 1, 'G']);
      }
    }
  }
  return {
    face: angryFace,
    ox: 2 + shake[i]!,
    oy: 4,
    over: o,
    swap: ['R', i < 4 ? 'Y' : i < 8 ? 'Q' : 'R'],
  };
});

// ---------- cry: tears stream down, the face wobbles ----------
const cryBare = art('cry').map((r) => r.replace(/B/g, 'Y'));
const cryWobble = [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1];
const cry = I.map((i): Spec => {
  const o: Px[] = [];
  // two streams, one a little behind the other; each drop falls from the eye past the chin
  for (const [col, lag] of [[4, 0], [11, 3]] as [number, number][]) {
    const head = 7 + ((i + lag) % 8); // 7..14
    o.push([col, head, 'B'], [col, head - 1, 'B']);
    if (head - 2 >= 7) o.push([col, head - 2, 'B']);
  }
  // fixed wet streaks on the cheeks while crying
  o.push([4, 7, 'B'], [11, 7, 'B']);
  return { face: cryBare, ox: 2, oy: 3 + cryWobble[i]!, over: o };
});

// ---------- shocked: a jump, eyes widen, "!" appears ----------
const shockedWide = art('shocked');
const shockedSmall = withRows(shockedWide, 4, ['KYYYYYYYYYYK', 'KYYYKYYKYYYK', 'KYYYYYYYYYYK', 'KYYYYYYYYYYK', '.KYYYKKYYYK.', '.KYYYYYYYYK.']);
const jump = [0, 0, -1, -3, -3, -2, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0];
const shocked = I.map((i): Spec => {
  const o: Px[] = [];
  if (i >= 3) {
    // the "!"
    for (const y of [0, 1, 2, 3]) o.push([14, y, 'E'], [15, y, 'E']);
    o.push([14, 5, 'E'], [15, 5, 'E']);
  }
  return { face: i < 3 ? shockedSmall : shockedWide, ox: 2, oy: 4 + jump[i]!, over: o };
});

// ---------- clap: hands meet three times with sparks ----------
const leftHalf = ['N.N.N.', 'NYNYN.', 'NYNYN.', 'NYYYYN', 'NYYYYN', 'NYYYYN', 'NYYYYN', '.NYYYN', '..NNNN'];
const rightHalf = leftHalf.map((r) => [...r].reverse().join(''));
/** How far apart each hand sits from touching, per frame; 0 = a clap. */
const gap = [3, 2, 0, 2, 3, 0, 2, 3, 0, 1, 2, 2, 2, 2, 2, 2];
const SPARKS: [number, number][][] = [
  [[8, 1], [5, 2], [11, 2], [3, 4], [13, 4]],
  [[8, 0], [6, 1], [10, 1], [4, 3], [12, 3], [8, 3]],
  [[8, 1], [4, 1], [12, 1], [3, 3], [13, 3], [6, 0], [10, 0], [8, 3]],
];
const AFTER: [number, number][] = [[5, 1], [11, 1], [3, 3], [13, 3]];
const clap = I.map((i): Spec => {
  const g = gap[i]!;
  const face = Array.from({ length: 12 }, () => '............');
  const o: Px[] = [];
  const oy = 4;
  const L = 2 - g;
  const R = 8 + g;
  leftHalf.forEach((row, ry) => [...row].forEach((c, rx) => c !== '.' && o.push([L + rx, oy + ry, c])));
  rightHalf.forEach((row, ry) => [...row].forEach((c, rx) => c !== '.' && o.push([R + rx, oy + ry, c])));
  if (g === 0) {
    // sparks burst out of the clap
    const k = gap.slice(0, i).filter((v) => v === 0).length; // which clap this is: 0, 1 or 2
    for (const [x, y] of SPARKS[k]!) o.push([x, y, 'S']);
  } else if (gap[i - 1] === 0 && i > 0) {
    for (const [x, y] of AFTER) o.push([x, y, 'S']);
  }
  return { face, ox: 2, oy: 2, over: o };
});

const SPECS: Record<EmojiId, Spec[]> = { laugh, cool, angry, cry, shocked, clap };

const cache = new Map<string, string[]>();
/** The 16 rows (16 characters each) of animation frame `i` of `id`. */
export function frameOf(id: EmojiId, i: number): string[] {
  const f = ((i % FRAMES) + FRAMES) % FRAMES;
  const k = `${id}:${f}`;
  let g = cache.get(k);
  if (!g) cache.set(k, (g = render(SPECS[id][f]!)));
  return g;
}

/** Which frame to show `ms` after the reaction started (holds the last frame at the end). */
export const frameAt = (ms: number): number => Math.min(FRAMES - 1, Math.max(0, Math.floor(ms / FRAME_MS)));
