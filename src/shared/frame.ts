import type { ViewEvent, ViewState } from '../engine';
import type { LogLine } from '../net/protocol';

export type { LogLine };

/** One accepted action, as a screen is allowed to see it. Local and online play both produce these. */
export interface Frame {
  id: number;
  /** Board as everyone sees it. */
  plain: ViewState;
  /** Board with the hidden player's own coins shown (same as `plain` online and when nobody is hidden). */
  peek: ViewState;
  /** Events already filtered for whoever was looking at the screen. */
  events: ViewEvent[];
  /** Public log lines. */
  lines: LogLine[];
}
