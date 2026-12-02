// Read-only feed and terms-page verification. Plans by default and makes no request. A run needs --run, a recorded
// approval bound to the exact plan, and a dedicated output directory. See docs/sources/FEED-VERIFICATION.md.
// Started by hand only; holds no credentials; writes one new file into --out-dir and nothing else.
import { readFileSync } from 'node:fs';
import { refusePersonalPath } from '../src/product/intake.mjs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadAllowList, loadApproval, planVerification, preflight, approvedSelection, runVerification, Refused, TOOL } from '../src/sources/verify.mjs';
import { applyHolds, validateHolds, NO_HOLDS } from '../src/sources/holds.mjs';
import { prepareOutputDir, claimResultFile } from '../src/sources/verify-output.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { isEntryPoint } from '../src/util/entrypoint.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export async function main(argv, { makeFetcher = opts => createFetcher(opts), out = s => process.stdout.write(s), now = () => new Date(), repoRoot = REPO_ROOT } = {}) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    register: { type: 'string', default: 'config/sources.json' }, allow: { type: 'string', default: 'config/verification-allowlist.json' },
    approval: { type: 'string', default: 'config/verification-approval.json' }, holds: { type: 'string', default: 'config/holds.json' },
    sources: { type: 'string', default: '' }, pages: { type: 'string', default: '' }, 'out-dir': { type: 'string' }, run: { type: 'boolean', default: false } } });
  const csv = v => v.split(',').map(x => x.trim()).filter(Boolean);
  // A documentary hold suspends the fetch right here as everywhere: a held source is not planned, so it is never contacted by this tool
  // either. `--holds none` is for reading the record as it stood before a hold (historical plans in the tests); an invalid file refuses.
  for (const f of [values.register, values.allow, values.approval, ...(values.holds !== 'none' ? [values.holds] : [])]) refusePersonalPath(f);   // Public tooling never reads a Personal home
  const recorded = JSON.parse(readFileSync(values.register, 'utf8'));
  let holds = NO_HOLDS;
  if (values.holds !== 'none') { holds = JSON.parse(readFileSync(values.holds, 'utf8')); const v = validateHolds(holds); if (!v.ok) throw new Error(`${values.holds} is invalid: ${v.errors.join('; ')}`); }
  // The effective register is used only to PLAN (held rights read as pending, without the marker the schema refuses); the recorded
  // register stays what preflight validates and what the approval was made against.
  const register = recorded;
  const effective = applyHolds(recorded, holds);
  for (const src of effective.sources) for (const r of Object.values(src.rights)) delete r.held;
  const allow = loadAllowList(JSON.parse(readFileSync(values.allow, 'utf8')));
  const { approval, errors: approvalErrors } = loadApproval(JSON.parse(readFileSync(values.approval, 'utf8')));

  if (!values.run) {
    // Plan only. Names on the command line explore; with none, the approved selection is shown and checked.
    const named = values.sources || values.pages;
    const sel = named ? { sourceIds: csv(values.sources), pageIds: csv(values.pages) } : approval ? approvedSelection(approval) : null;
    if (!sel) throw new Error('name at least one source id or page id (there is no "all" mode), or record an approval to plan its selection');
    const plan = planVerification({ register: effective, allow, ...sel });
    const check = approval ? preflight({ register, allow, approval, plan, now: now() }) : ['no approval is recorded'];
    const result = { tool: TOOL, mode: 'plan-only', requestsMade: 0, planHash: plan.planHash, requests: plan.requests.map(({ seq, kind, id, url }) => ({ seq, kind, id, url })), refused: plan.refused,
      approval: approval ? { id: approval.id, validFrom: approval.validFrom, validUntil: approval.validUntil } : null, approvalErrors, wouldRunNow: check.length === 0, whyNot: check };
    out(JSON.stringify(result, null, 2) + '\n');
    return result;
  }

  // A run. Every check below happens before the first request.
  if (values.sources || values.pages) throw new Refused(['--sources and --pages are not accepted with --run: the approved selection is the only selection']);
  if (approvalErrors.length) throw new Refused(approvalErrors);
  if (!approval) throw new Refused(['no approval is recorded']);
  const plan = planVerification({ register: effective, allow, ...approvedSelection(approval) });
  const why = preflight({ register, allow, approval, plan, now: now() });
  if (why.length) throw new Refused(why);
  const dir = prepareOutputDir(values['out-dir'], { repoRoot });
  const file = claimResultFile(dir, approval.id);   // exclusive creation: also the claim on this approval id
  const approved = new Set(plan.requests.map(r => r.url));
  const fetcher = makeFetcher({ requestGate: url => approved.has(url), robotsMode: 'verification' });
  const result = await runVerification({ plan, fetcher, checkedAt: now().toISOString().slice(0, 10) });
  result.approvalId = approval.id;
  result.gateRefusals = fetcher.refusedByGate ? fetcher.refusedByGate.length : 0;
  file.write(JSON.stringify(result, null, 2) + '\n');
  out(`wrote ${file.path}\n`);
  return result;
}

if (isEntryPoint(import.meta.url, process.argv[1], process.platform)) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
