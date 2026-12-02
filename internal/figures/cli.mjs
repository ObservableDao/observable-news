// INTERNAL. Prints editorial-assistance flags for figures that appear to differ between reports of one story.
// Usage: node internal/figures/cli.mjs --state <state.json> [--register config/sources.json] [--out internal-out/figure-flags.json]
//
// Local use only: not run by any workflow, and it writes only under a directory that is not published. Standard output carries
// COUNTS only (never a flag, an item or any text), so nothing sensitive reaches a log. The output file holds item ids,
// normalised numbers, unit kinds and reason codes: no publisher text. Nothing is fetched and nothing is changed.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { flagFigureDifferences } from './figures.mjs';
import { validateRegister } from '../../src/sources/register.mjs';
import { productionItemPolicy } from '../../src/ingest/item-policy.mjs';

const { values } = parseArgs({ options: { state: { type: 'string' }, register: { type: 'string', default: 'config/sources.json' }, out: { type: 'string', default: 'internal-out/figure-flags.json' }, now: { type: 'string' } } });
if (!values.state) { console.error('--state is required'); process.exit(2); }
const out = resolve(values.out), root = resolve('.');
// A flag file is never written into anything built, published or indexed: inside the repository only under internal-out/, which
// is ignored by git; outside the repository anywhere the person chooses.
const rel = relative(root, out);
if (!rel.startsWith('..') && !(rel === 'internal-out' || rel.startsWith('internal-out' + sep))) { console.error(`refusing to write flags to ${rel}: inside the repository only internal-out/ is allowed`); process.exit(2); }
let register = JSON.parse(readFileSync(values.register, 'utf8'));
const v = validateRegister(register);
if (!v.ok) { console.error('register invalid'); process.exit(1); }
// Documentary holds, where the repository has them: the pipeline's effective register is the one that is read.
try {
  if (existsSync('config/holds.json')) { const h = await import('../../src/sources/holds.mjs'); register = h.applyHolds(register, h.productionHolds()); }
} catch { /* no holds module in this checkout */ }
const state = JSON.parse(readFileSync(values.state, 'utf8'));
const r = flagFigureDifferences({ register, state, itemPolicy: productionItemPolicy(), now: values.now ? Date.parse(values.now) : Date.now() });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(r, null, 2) + '\n');
console.log(`items read ${r.read}, not read ${r.notRead}, flags ${r.flags.length}, abstained ${Object.values(r.abstained).reduce((a, b) => a + b, 0)}`);
