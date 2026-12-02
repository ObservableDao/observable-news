// INTERNAL. Prints editorial-assistance flags for figures that appear to differ between reports of one story.
// Usage: node internal/figures/cli.mjs --state <state.json> [--register config/sources.json] [--out internal-out/figure-flags.json] [--now <iso>]
//        node internal/figures/cli.mjs --withdraw [--out internal-out/figure-flags.json]      (remove a report and stop)
//
// Local use only: not run by any workflow. Order of work, each step stopping the run if it fails:
//   1. the destination is checked as it is on disk (internal-out/ only, git-ignored, no link, ordinary file);
//   2. any earlier report there is removed, so a run that stops leaves no stale report;
//   3. the effective permissions (register + documentary holds + item policy) are loaded; if any is missing, invalid or cannot be
//      applied the run STOPS here, before the state file is opened;
//   4. only then is the state read, and only items whose effective rights allow it are analysed.
// Standard output and standard error carry COUNTS and reason CODES only (never a flag, an item, a number from a report or any
// text from a file), so nothing sensitive reaches a log, and the output file holds item ids, normalised numbers, unit kinds and
// reason codes, no publisher text. Nothing is fetched and nothing is changed except that one report.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { flagFigureDifferences } from './figures.mjs';
import { loadEffectivePermissions, PermissionsUnavailable } from './permissions.mjs';
import { resolveDestination, removeReport, writeReport, OutputRefused } from './output.mjs';

const fail = (code, status) => { console.error(code); process.exit(status); };
let values;
try {
  ({ values } = parseArgs({ options: { state: { type: 'string' }, register: { type: 'string', default: 'config/sources.json' }, out: { type: 'string', default: 'internal-out/figure-flags.json' }, now: { type: 'string' }, withdraw: { type: 'boolean', default: false } } }));
} catch { fail('unrecognised arguments', 2); }
if (!values.withdraw && !values.state) fail('--state is required', 2);

let dest;
try {
  dest = resolveDestination(values.out);
  const removed = removeReport(dest);
  if (values.withdraw) { console.log(removed ? 'report withdrawn' : 'no report to withdraw'); process.exit(0); }
} catch (e) { if (e instanceof OutputRefused) fail(e.message, 2); fail('output check failed', 2); }

let permissions;
try { permissions = loadEffectivePermissions({ registerPath: values.register }); }
catch (e) { fail(e instanceof PermissionsUnavailable ? e.message : 'permissions unavailable: unknown', 1); }

let state;
try { state = JSON.parse(readFileSync(values.state, 'utf8')); } catch { fail('state unreadable', 1); }   // a parse error can quote the text: not repeated
if (!state || typeof state !== 'object' || !state.items || typeof state.items !== 'object') fail('state has no items', 1);
const now = values.now ? Date.parse(values.now) : Date.now();
if (!Number.isFinite(now)) fail('--now is not a time', 2);

const r = flagFigureDifferences({ register: permissions.register, state, itemPolicy: permissions.itemPolicy, now });
try { writeReport(dest, r); } catch (e) { fail(e instanceof OutputRefused ? e.message : 'could not write the report', 2); }
console.log(`items read ${r.read}, not read ${r.notRead}, flags ${r.flags.length}, abstained ${Object.values(r.abstained).reduce((a, b) => a + b, 0)}`);
