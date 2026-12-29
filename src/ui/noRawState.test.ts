import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The UI must render only from visibleStateFor / visibleEventsFor.
 * Only useGame.ts may touch raw GameState or the reducer. devState.ts is the dev-only exception;
 * it is stripped from production builds (see the prod bundle test script).
 */
describe('UI never touches raw game state', () => {
  // The online client code (src/net) and shared frames follow the same rule: views and events only.
  const dirs = [__dirname, join(__dirname, '..', 'net'), join(__dirname, '..', 'shared')];
  const files = dirs.flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.test.ts') && f !== 'useGame.ts' && f !== 'devState.ts')
      .map((f) => join(dir, f)),
  );
  const banned = [/\bGameState\b/, /\breduce\b/, /\bgetPlayer\b/, /\bisHidden\b/, /\bcurrentPlayer\b/, /\blegalMoves\w*\(/, /engine\/game['"]/];
  for (const f of files) {
    it(`${f.split('/src/')[1]} only uses view types`, () => {
      const src = readFileSync(f, 'utf8');
      for (const re of banned) expect(src, `${f} matches ${re}`).not.toMatch(re);
    });
  }
});
