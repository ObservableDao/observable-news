// EASA structure-only inspection for Observable Personal (plan: docs/sources/PERSONAL-EASA-STRUCTURE-INSPECTION-PLAN.md; code:
// src/personal/inspect/easa-structure.mjs). Plans by default and makes no request. A run needs --run, an approval for the exact reviewed plan in the
// approval file (null today), the Personal home (--home) whose operator identifier record is ACTIVE (none is today) and whose single-use approval
// ledger has not spent this approval, and a new, empty output folder outside the repository. The approval is spent in that ledger before the first
// request, so a second run with any other output folder is refused. Started by hand only; holds no credentials; writes one file. Nothing in the
// repository starts it.
import { readFileSync, lstatSync, mkdirSync, readdirSync, realpathSync, openSync, writeSync, closeSync, constants } from 'node:fs';
import { resolve, relative, isAbsolute, join, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PLAN, PLAN_HASH, TOOL, APPROVAL_KIND, IDENTIFICATION, loadApproval, preflight, runInspection, validateResult, InspectionRefused } from '../src/personal/inspect/easa-structure.mjs';
import { openHome, readJson } from '../src/personal/app/home.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { HOST } from '../src/personal/inspect/easa-structure.mjs';
import { consumeNamedApproval, namedApprovalUsed } from '../src/personal/app/run-plan.mjs';
import { unlinkSync } from 'node:fs';
import { guardedFetch } from '../src/ingest/fetcher.mjs';
import { isEntryPoint } from '../src/util/entrypoint.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const version = () => JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version;
const inside = (parent, child) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

// A new, empty folder outside the repository, reached without symbolic links. The result file is created exclusively.
export function prepareScratch(dir, { repoRoot = REPO_ROOT } = {}) {
  if (typeof dir !== 'string' || !dir) throw new InspectionRefused(['an output folder is required (--out-dir)']);
  const lexical = resolve(dir), root = realpathSync(resolve(repoRoot));
  if (inside(root, lexical) || inside(lexical, root)) throw new InspectionRefused(['the output folder must be outside the repository']);
  if (lexical.split(sep).includes('.git')) throw new InspectionRefused(['repository metadata is never a destination']);
  const parent = resolve(lexical, '..'); let pr; try { pr = realpathSync(parent); } catch { throw new InspectionRefused([`the parent of ${dir} does not exist`]); }
  if (pr !== parent) throw new InspectionRefused(['the path to the output folder passes through a symbolic link; give the real path']);
  let st = null; try { st = lstatSync(lexical); } catch { /* new */ }
  if (st && (st.isSymbolicLink() || !st.isDirectory())) throw new InspectionRefused(['the output folder is not a plain folder']);
  if (st && readdirSync(lexical).length) throw new InspectionRefused(['the output folder is not new and empty']);
  if (!st) mkdirSync(lexical);
  return lexical;
}
function claim(dir, id) {
  const path = join(dir, `easa-structure-${id}.json`); let fd;
  try { fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o644); }
  catch (e) { if (e.code === 'EEXIST') throw new InspectionRefused([`approval ${id} has already been used here`]); throw e; }
  return { path, write(t) { writeSync(fd, t); closeSync(fd); } };
}

// `allowFictionalHome` exists for the offline tests only (it is not a command-line option): a real inspection uses the real Personal home.
export async function main(argv, { fetchImpl = guardedFetch, out = s => process.stdout.write(s), now = () => new Date(), sleep, clock, repoRoot = REPO_ROOT, allowFictionalHome = false } = {}) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    approval: { type: 'string', default: join(repoRoot, 'config/personal-easa-inspection-approval.json') }, home: { type: 'string' }, 'out-dir': { type: 'string' }, run: { type: 'boolean', default: false } } });
  const { approval, errors } = loadApproval(JSON.parse(readFileSync(values.approval, 'utf8')));
  let ctx = null, homeWhy = null;
  if (values.home) { try { ctx = openHome(resolve(values.home)); if (ctx.fictionalPreview && !allowFictionalHome) { homeWhy = 'a fictional preview home cannot run a real inspection'; ctx = null; } } catch (e) { homeWhy = `the Personal home could not be opened (${e.code || 'error'})`; } }
  else homeWhy = 'no Personal home was given (--home)';
  const readIdentifier = () => (ctx ? readJson(ctx, IDENTIFIER_RECORD, null) : null);
  const used = !!(ctx && approval && namedApprovalUsed(ctx, APPROVAL_KIND, approval.id));
  const readOrigin = () => { if (!ctx) return null; const st = readJson(ctx, FETCH_STATE_FILE, null); return (st && st.origins && st.origins[`https://${HOST}`]) || null; };
  const why = preflight({ approval, approvalErrors: errors, identifierRecord: readIdentifier(), version: version(), now: now(), used, homeId: ctx ? ctx.homeId : null, origin: readOrigin() });
  if (homeWhy) why.push(homeWhy);
  if (!values.run) {
    const r = { tool: TOOL, mode: 'plan-only', requestsMade: 0, planHash: PLAN_HASH, identification: IDENTIFICATION.requirement, requests: PLAN.requests.map(({ seq, kind, id, url }) => ({ seq, kind, id, url })), limits: PLAN.limits, wouldRunNow: why.length === 0, whyNot: why };
    out(JSON.stringify(r, null, 2) + '\n'); return r;
  }
  if (why.length) throw new InspectionRefused(why);
  const dir = prepareScratch(values['out-dir'], { repoRoot }), file = claim(dir, approval.id);
  const consume = () => { if (approval.homeId !== ctx.homeId) throw Object.assign(new Error('approval-for-another-home'), { code: 'approval-for-another-home' }); return consumeNamedApproval(ctx, { kind: APPROVAL_KIND, id: approval.id, planHash: PLAN_HASH, now: now().getTime() }); };
  let result;
  try { result = await runInspection({ approval, identifierRecord: readIdentifier(), readIdentifier, readOrigin, homeId: ctx.homeId, consume, version: version(), fetchImpl, now, ...(sleep ? { sleep } : {}), ...(clock ? { clock } : {}) }); }
  catch (e) { try { unlinkSync(file.path); } catch { /* nothing to remove */ } throw e; }
  const errs = validateResult(result); if (errs.length) throw new InspectionRefused([`the result failed its closed-shape check (${errs.length})`]);
  file.write(JSON.stringify(result, null, 2) + '\n'); out(`wrote ${file.path}\n`);
  return result;
}

if (isEntryPoint(import.meta.url, process.argv[1], process.platform)) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
