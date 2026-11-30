// Read-only feed and terms-page verification. Plans by default; makes requests only with --run AND a recorded approval
// in the allow-list. See docs/sources/FEED-VERIFICATION.md. Started by hand only; holds no credentials; writes only to --out.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadAllowList, planVerification, runVerification } from '../src/sources/verify.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { isEntryPoint } from './eval-pilot-score.mjs';

export async function main(argv, { fetcher = createFetcher(), out = s => process.stdout.write(s), now = () => new Date() } = {}) {
  const { values } = parseArgs({ args: argv, strict: true, options: {
    register: { type: 'string', default: 'config/sources.json' }, allow: { type: 'string', default: 'config/verification-allowlist.json' },
    sources: { type: 'string', default: '' }, pages: { type: 'string', default: '' }, out: { type: 'string' }, run: { type: 'boolean', default: false } } });
  const csv = v => v.split(',').map(x => x.trim()).filter(Boolean);
  const register = JSON.parse(readFileSync(values.register, 'utf8'));
  const allow = loadAllowList(JSON.parse(readFileSync(values.allow, 'utf8')));
  const plan = planVerification({ register, allow, sourceIds: csv(values.sources), pageIds: csv(values.pages) });
  if (values.out && /(^|[\\/])config[\\/]/.test(values.out)) throw new Error('--out may not write into config/: results are proposals for review, not register edits');
  let result;
  if (!values.run) result = { tool: 'verify-feeds/1', mode: 'plan-only', requests: 0, wouldContact: { feeds: plan.feeds, pages: plan.pages }, refused: plan.refused };
  else {
    if (!allow.approval) throw new Error('refusing to run: the allow-list records no approval (approval: { by, at, scope }). Nothing was contacted.');
    result = await runVerification({ plan, fetcher, checkedAt: now().toISOString().slice(0, 10) });
  }
  const text = JSON.stringify(result, null, 2) + '\n';
  if (values.out) writeFileSync(values.out, text); else out(text);
  return result;
}

if (isEntryPoint(import.meta.url, process.argv[1], process.platform)) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
