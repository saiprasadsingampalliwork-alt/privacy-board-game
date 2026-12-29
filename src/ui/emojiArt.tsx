import type { EmojiId } from '../shared/emoji';
import { CREAM, INK } from './palette';

/**
 * The six reactions, drawn as 12x12 pixel art in the game's own palette. No system emoji anywhere.
 * K ink outline, Y mustard face, R hot red face, W cream, B tear blue, E tongue red, N brown hand outline, . nothing.
 */
const COLOURS: Record<string, string> = {
  K: INK,
  Y: '#e3b13a',
  R: '#d4552f',
  W: CREAM,
  B: '#6fb6dc',
  E: '#b8332a',
  N: '#8f5f17',
};

const ART: Record<EmojiId, string[]> = {
  laugh: [
    '....KKKK....',
    '..KKYYYYKK..',
    '.KYYYYYYYYK.',
    '.KYKKYYKKYK.',
    'KBYYYYYYYYBK',
    'KYKKKKKKKKYK',
    'KYKWWWWWWKYK',
    'KYYKEEEEKYYK',
    '.KYYKKKKYYK.',
    '.KYYYYYYYYK.',
    '..KKYYYYKK..',
    '....KKKK....',
  ],
  cool: [
    '....KKKK....',
    '..KKYYYYKK..',
    '.KYYYYYYYYK.',
    '.KYYYYYYYYK.',
    'KYKWKKKKWKYK',
    'KYYKKYYKKYYK',
    'KYYYYYYYYYYK',
    'KYYKYYYYKYYK',
    '.KYYKKKKYYK.',
    '.KYYYYYYYYK.',
    '..KKYYYYKK..',
    '....KKKK....',
  ],
  angry: [
    '....KKKK....',
    '..KKRRRRKK..',
    '.KRRRRRRRRK.',
    '.KKRRRRRRKK.',
    'KRRKKRRKKRRK',
    'KRRRKRRKRRRK',
    'KRRRRRRRRRRK',
    'KRRRKKKKRRRK',
    '.KRKRRRRKRK.',
    '.KRRRRRRRRK.',
    '..KKRRRRKK..',
    '....KKKK....',
  ],
  cry: [
    '....KKKK....',
    '..KKYYYYKK..',
    '.KYYYYYYYYK.',
    '.KYYYYYYYYK.',
    'KYKKYYYYKKYK',
    'KYBYYYYYYBYK',
    'KYBBYYYYBBYK',
    'KYYBKKKKBYYK',
    '.KYKYYYYKYK.',
    '.KYYYYYYYYK.',
    '..KKYYYYKK..',
    '....KKKK....',
  ],
  shocked: [
    '....KKKK....',
    '..KKYYYYKK..',
    '.KYYYYYYYYK.',
    '.KYYYYYYYYK.',
    'KYYWWYYWWYYK',
    'KYYWKYYWKYYK',
    'KYYYYYYYYYYK',
    'KYYYKKKKYYYK',
    '.KYYKEEKYYK.',
    '.KYYYKKYYYK.',
    '..KKYYYYKK..',
    '....KKKK....',
  ],
  clap: [
    '..E..EE..E..',
    '...E.EE.E...',
    'N.N.N..N.N.N',
    'NYNYN..NYNYN',
    'NYNYN..NYNYN',
    'NYYYN..NYYYN',
    'NYYYYNNYYYYN',
    '.NYYYYYYYYN.',
    '..NYYYYYYN..',
    '...NNYYNN...',
    '....NNNN....',
    '............',
  ],
};

export const EMOJI_LABEL: Record<EmojiId, string> = {
  laugh: 'Laugh',
  cool: 'Cool',
  angry: 'Angry',
  cry: 'Cry',
  shocked: 'Shocked',
  clap: 'Clap',
};

interface Run {
  x: number;
  y: number;
  w: number;
  fill: string;
}

function runs(id: EmojiId): Run[] {
  const out: Run[] = [];
  ART[id].forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      if (ch === '.') {
        x++;
        continue;
      }
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      out.push({ x, y, w: e - x, fill: COLOURS[ch]! });
      x = e;
    }
  });
  return out;
}

const CACHE = new Map<EmojiId, Run[]>();
const runsOf = (id: EmojiId) => {
  let r = CACHE.get(id);
  if (!r) CACHE.set(id, (r = runs(id)));
  return r;
};

/** The pixels as SVG rects in a 12 x 12 box (put it inside an <svg> or scale it with a transform). */
export function EmojiPixels({ id }: { id: EmojiId }) {
  return (
    <g shapeRendering="crispEdges">
      {runsOf(id).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </g>
  );
}

/** A standalone emoji icon, `size` CSS pixels square. */
export function EmojiIcon({ id, size = 32 }: { id: EmojiId; size?: number }) {
  return (
    <svg className="emojiSvg" viewBox="0 0 12 12" width={size} height={size} aria-hidden style={{ imageRendering: 'pixelated', display: 'block' }}>
      <EmojiPixels id={id} />
    </svg>
  );
}
