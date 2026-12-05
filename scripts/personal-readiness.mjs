// P2. Prints the Personal readiness report for the fictional starter pack (no home, no network, no real source).
// Usage: node scripts/personal-readiness.mjs --starter-pack [--as-of YYYY-MM-DD] [--json]
import { loadStarterPack } from '../src/personal/config.mjs';
import { personalReadiness, renderReadiness } from '../src/personal/readiness.mjs';
const a = process.argv.slice(2);
if (!a.includes('--starter-pack')) { console.error('Only the fictional starter pack can be reported on here (--starter-pack). Real Personal configuration is read from a Personal home by the P3 tools.'); process.exit(2); }
const i = a.indexOf('--as-of'); const asOf = i >= 0 ? a[i + 1] : '2026-12-02';
const rep = personalReadiness(loadStarterPack(), { asOf });
console.log(a.includes('--json') ? JSON.stringify(rep, null, 2) : renderReadiness(rep));
