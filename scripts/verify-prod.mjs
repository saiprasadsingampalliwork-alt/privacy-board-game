// Fails if any dev-only code or strings made it into the production bundle.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const markers = ['devPanel', 'dev-test-panel', 'DEV test panel', 'applyDevPatch', 'Coin positions must be whole numbers', '[dev] state edited'];
// (An empty `devRolls` array field remains in the store; it is inert data, not dev code.)
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const files = walk('dist').filter((f) => /\.(js|css|html)$/.test(f));
const hits = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of markers) if (src.includes(m)) hits.push(`${f}: ${m}`);
}
if (/DevPanel/i.test(files.join())) hits.push('a DevPanel chunk was emitted');
if (hits.length) {
  console.error('Dev-only code leaked into the production build:\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`verify:prod ok: ${files.length} files, no dev-only code found`);
