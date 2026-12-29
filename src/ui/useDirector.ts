import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import type { Seat } from '../engine';
import type { Pt } from './geometry';
import { cueOf, planFrame } from './plan';
import { sfx } from './sound';
import type { Frame } from './useGame';

/** What the board must be able to do on request. Registered by <Board>. */
export interface BoardApi {
  /** `audible`: tick on every square. Never true for a concealed move. */
  hop(seat: Seat, coin: number, path: number[], msPerHop: number, audible: boolean): Promise<void>;
  /** Smoke over the seat's coins that are currently drawn on the track (public: used when going private). */
  smoke(seat: Seat): void;
  burst(square: number, victim: Seat): void;
  /** Slide the given coins straight to a square, all at once (turn undone by a third six). Silent. */
  glide(moves: { seat: Seat; coin: number; to: number }[], ms: number): Promise<void>;
}

export interface DiceState {
  value: number | null;
  rolling: boolean;
}

export interface Notice {
  id: number;
  text: string;
  seat?: Seat;
}

/**
 * Plays frames one at a time. The screen shows `shownId`'s frame; the next frame's events are
 * animated on top of it and then the frame is committed. Only filtered events are used.
 */
export function useDirector(frames: Frame[], reduced: boolean, apiRef: MutableRefObject<BoardApi | null>) {
  const [shownId, setShownId] = useState(frames[0]!.id);
  const [busy, setBusy] = useState(false);
  const [dice, setDice] = useState<DiceState>({ value: null, rolling: false });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [tokenPulse, setTokenPulse] = useState<{ seat: Seat; n: number } | null>(null);

  const framesRef = useRef(frames);
  framesRef.current = frames;
  const shownRef = useRef(shownId);
  const playing = useRef(false);
  const alive = useRef(true);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const counter = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const hasPending = frames[frames.length - 1]!.id > shownId;

  useEffect(() => {
    if (!hasPending || playing.current) return;
    playing.current = true;
    setBusy(true);
    const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, alive.current ? ms : 0));

    (async () => {
      for (;;) {
        const next = framesRef.current.find((f) => f.id > shownRef.current);
        if (!next || !alive.current) break;
        const plan = planFrame(next.events, reducedRef.current);
        for (const step of plan.steps) {
          if (!alive.current) break;
          const cue = cueOf(step);
          if (cue) sfx.play(cue);
          switch (step.kind) {
            case 'dice':
              setDice({ value: step.value, rolling: step.tumble });
              await sleep(step.ms);
              setDice({ value: step.value, rolling: false });
              break;
            case 'hop':
              await apiRef.current?.hop(step.seat, step.coin, step.path, step.msPerHop, true);
              break;
            case 'hiddenBeat':
              setNotice({ id: ++counter.current, text: 'moving…', seat: step.seat });
              await Promise.all([
                sleep(step.ms),
                step.hop ? apiRef.current?.hop(step.seat, step.hop.coin, step.hop.path, step.hop.msPerHop, false) : undefined,
              ]);
              setNotice(null);
              break;
            case 'revert':
              await Promise.all([
                sleep(step.ms),
                (async () => {
                  for (const m of step.moves) await apiRef.current?.hop(m.seat, m.coin, m.path, step.msPerHop, false);
                })(),
              ]);
              break;
            case 'burst':
              if (step.show) apiRef.current?.burst(step.square, step.victim);
              await sleep(step.ms);
              break;
            case 'notice':
              setNotice({ id: ++counter.current, text: step.text });
              await sleep(step.ms);
              setNotice(null);
              break;
            case 'smoke':
              apiRef.current?.smoke(step.seat);
              await sleep(step.ms);
              break;
            case 'token':
              setTokenPulse({ seat: step.seat, n: ++counter.current });
              break;
          }
        }
        shownRef.current = next.id;
        setShownId(next.id);
        if (plan.settleMs) await sleep(plan.settleMs);
      }
      playing.current = false;
      if (alive.current) setBusy(false);
    })();
  }, [hasPending, apiRef]);

  return { shownId, busy: busy || hasPending, dice, notice, tokenPulse };
}

export type { Pt };
