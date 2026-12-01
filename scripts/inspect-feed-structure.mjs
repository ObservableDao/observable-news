// Structure-only inspection of the GOV.UK Atom feed. Plans by default and makes no request. A run needs --run and a
// recorded approval bound to the exact plan (config/inspection-approval.json, null until Dream approves). Started by
// hand only; holds no credentials; writes one new file into --out-dir. See docs/sources/GOVUK-ATOM-INSPECTION.md.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { planInspection, loadInspectionApproval, inspectionPreflight, runInspection, Refused, INSPECT_TOOL } from '../src/sources/feed-structure.mjs';
import { prepareOutputDir, claimResultFile } from '../src/sources/verify-output.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { isEntryPoint } from '../src/util/entrypoint.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export async function main(argv, { makeFetcher = opts => createFetcher(opts), out = s => process.stdout.write(s), now = () => new Date(), repoRoot = REPO_ROOT } = {}) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    register: { type: 'string', default: 'config/sources.json' }, approval: { type: 'string', default: 'config/inspection-approval.json' }, 'out-dir': { type: 'string' }, run: { type: 'boolean', default: false } } });
  const register = JSON.parse(readFileSync(values.register, 'utf8'));
  const { approval, errors } = loadInspectionApproval(JSON.parse(readFileSync(values.approval, 'utf8')));
  const plan = planInspection({ register });
  const why = inspectionPreflight({ approval, plan, now: now() });
  if (!values.run) {
    const result = { tool: INSPECT_TOOL, mode: 'plan-only', requestsMade: 0, planHash: plan.planHash, requests: plan.requests.map(({ seq, kind, id, url }) => ({ seq, kind, id, url })), refused: plan.refused,
      approval: approval ? { id: approval.id, validFrom: approval.validFrom, validUntil: approval.validUntil } : null, approvalErrors: errors, wouldRunNow: why.length === 0, whyNot: why };
    out(JSON.stringify(result, null, 2) + '\n');
    return result;
  }
  if (errors.length) throw new Refused(errors);
  if (why.length) throw new Refused(why);
  const dir = prepareOutputDir(values['out-dir'], { repoRoot });
  const file = claimResultFile(dir, approval.id);
  const approved = new Set(plan.requests.map(r => r.url));
  const fetcher = makeFetcher({ requestGate: url => approved.has(url), robotsMode: 'verification' });
  const result = await runInspection({ plan, fetcher, checkedAt: now().toISOString().slice(0, 10) });
  result.approvalId = approval.id;
  file.write(JSON.stringify(result, null, 2) + '\n');
  out(`wrote ${file.path}\n`);
  return result;
}

if (isEntryPoint(import.meta.url, process.argv[1], process.platform)) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
