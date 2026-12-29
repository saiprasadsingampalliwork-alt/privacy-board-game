import type { Seat } from '../engine';

/** Jewel colours per seat: ruby, emerald, topaz, sapphire. */
export const JEWEL = ['#ff3b5c', '#16d98a', '#ffb81f', '#3d7bff'] as const;

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const hex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Blend `a` toward `b` by `t` (0..1). */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((v, i) => v * (1 - t) + y[i]! * t));
}
export const lighten = (c: string, t: number) => mix(c, '#ffffff', t);
export const darken = (c: string, t: number) => mix(c, '#000000', t);

export const jewel = (s: Seat) => JEWEL[s];
