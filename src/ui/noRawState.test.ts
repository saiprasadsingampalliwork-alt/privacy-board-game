import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The UI must render only from visibleStateFor / visibleEventsFor.
 * Only useGame.ts may touch raw GameState or the reducer.
 */
describe('UI never touches raw game state', () => {
  const dir = __dirname;
  const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.test.ts') && f !== 'useGame.ts');
  const banned = [/\bGameState\b/, /\breduce\b/, /\bgetPlayer\b/, /\bisHidden\b/, /\bcurrentPlayer\b/, /\blegalMoves\w*\(/, /engine\/game['"]/];
  for (const f of files) {
    it(`${f} only uses view types`, () => {
      const src = readFileSync(join(dir, f), 'utf8');
      for (const re of banned) expect(src, `${f} matches ${re}`).not.toMatch(re);
    });
  }
});
