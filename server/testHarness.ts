import { defaultConfig, type ServerConfig } from './config';
import { RoomService } from './rooms';

export interface Sent {
  to: string;
  event: string;
  payload: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A RoomService with a fake clock, scripted dice and a captured outbox. */
export function harness(over: Partial<ServerConfig> = {}, dice: number[] = []) {
  const sent: Sent[] = [];
  const clock = { now: 0 };
  const queue = [...dice];
  const cfg: ServerConfig = { ...defaultConfig, ...over, rate: { ...defaultConfig.rate, ...over.rate } };
  const svc = new RoomService(
    (to, event, payload) => sent.push({ to, event, payload }),
    cfg,
    { now: () => clock.now, rollDie: () => queue.shift() ?? 3 },
  );
  const last = (to: string, event: string) => [...sent].reverse().find((s) => s.to === to && s.event === event)?.payload;
  const of = (to: string, event: string) => sent.filter((s) => s.to === to && s.event === event).map((s) => s.payload);
  /** Creates a room and joins `n - 1` more players. */
  function lobby(n: number) {
    const host = svc.createRoom('1.1.1.1', 'Host', 'c0');
    if (!host.ok) throw new Error('create failed');
    const players = [host];
    for (let i = 1; i < n; i++) {
      const j = svc.joinRoom(`2.2.2.${i}`, host.code, `P${i + 1}`, undefined, `c${i}`);
      if (!j.ok) throw new Error('join failed: ' + j.message);
      players.push(j);
    }
    return { code: host.code, players };
  }
  return { svc, sent, clock, queue, cfg, last, of, lobby };
}
