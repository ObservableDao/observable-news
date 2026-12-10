// A6: cumulative integration audit. These tests assert, over the repository as it stands, the invariants every earlier step
// established and that no later step may quietly undo: no real collection or deployment, no real headline history or
// corrections, the holds and the NASA narrowing, the credit gate and its record, the unit conventions of the budgets, that fixtures
// carry no real publisher, and that the acceptance matrix cites tests that exist. Passing A6 is not the public launch gate
// and is not the experimental grouping acceptance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE_TARGET_BYTES, STATE_BYTE_LIMIT } from '../src/ingest/collect.mjs';
import { applyHolds, productionHolds } from '../src/sources/holds.mjs';
import { productionCreditGate } from '../src/sources/credit-gate.mjs';
import { productionItemPolicy } from '../src/ingest/item-policy.mjs';
import { validateRegister } from '../src/sources/register.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(join(root, p), 'utf8');
const json = p => JSON.parse(read(p));
const register = json('config/sources.json');
const effective = applyHolds(register, productionHolds());
const byId = (reg, id) => reg.sources.find(s => s.id === id);

test('A6-1 nothing collects, schedules or deploys: no workflow has a schedule, secret, deploy step or outbound fetch of a publisher', () => {
  const dir = join(root, '.github/workflows');
  for (const f of readdirSync(dir)) {
    const t = read(`.github/workflows/${f}`);
    assert.doesNotMatch(t, /^\s*schedule:|^\s*-\s*cron:/m, `${f} has a schedule`);
    assert.doesNotMatch(t, /secrets\.(?!GITHUB_TOKEN)/, `${f} uses a secret`);
    assert.doesNotMatch(t, /wrangler|pages deploy|cloudflare\/|actions\/deploy|upload-pages-artifact|deploy-pages/i, `${f} deploys`);
    assert.doesNotMatch(t, /\bcurl\b|\bwget\b/, `${f} fetches over the network by hand`);
    assert.doesNotMatch(t, /collect\.mjs|publish-run|verify-feeds|inspect-feed-structure/, `${f} runs collection or a live verification`);
  }
  const demo = json('config/demonstration.json');
  assert.equal(demo.contact.address, null, 'no contact address is recorded, so no deployment is approved');
  assert.equal(demo.deadlines.acknowledgement, null); assert.equal(demo.deadlines.removal, null);
});

test('A6-2 no real headline history and no real correction label is enabled', () => {
  for (const s of register.sources) {
    const h = s.rights['headline-history'];
    assert.ok(!h || h.status !== 'confirmed', `${s.id} confirms headline history`);
  }
  assert.deepEqual(json('config/correction-signals.json').sources, {}, 'no source has a reviewed correction mapping');
  const policy = productionItemPolicy();
  assert.deepEqual([...policy.sources.keys()], ['gov-uk']);
  const gov = json('config/item-policy.json').sources['gov-uk'];
  assert.notEqual(gov.organisation.status, 'resolved', 'the GOV.UK organisation field stays unresolved');
});

test('A6-3 the holds and the narrowed rights stand: GV held, NASA text pending, no upgrade, effective never wider than recorded', () => {
  const holds = productionHolds().holds;
  assert.deepEqual(holds.map(h => [h.source, [...h.rights].sort()]), [['global-voices', ['excerpt', 'fetch']]]);
  const gv = byId(effective, 'global-voices'), gvRec = byId(register, 'global-voices');
  assert.notEqual(gv.rights.fetch.status, 'confirmed'); assert.notEqual(gv.rights.excerpt.status, 'confirmed');
  assert.equal(gvRec.rights.fetch.status, 'confirmed', 'the recorded right is kept as evidence; the hold is not a register change');
  const nasa = register.sources.find(s => /nasa/.test(s.id));
  assert.ok(nasa, 'NASA is registered');
  for (const r of ['headline', 'excerpt']) assert.notEqual(nasa.rights[r].status, 'confirmed', `NASA ${r} (text) is not confirmed`);
  const RANK = { 'not-permitted': 0, absent: 1, pending: 2, confirmed: 3 };
  for (const s of register.sources) for (const [k, v] of Object.entries(byId(effective, s.id).rights)) assert.ok(RANK[v.status] <= RANK[s.rights[k]?.status ?? 'absent'], `${s.id}.${k} is wider in effect than on record`);
});

test('A6-4 the credit gate is open only on a recorded verification, and the register validates', () => {
  const gate = productionCreditGate();
  assert.equal(gate.enabled, true);
  assert.match(gate.verified.commit, /^[0-9a-f]{40}$/); assert.ok(gate.verified.run && gate.verified.checks.length >= 4);
  assert.equal(validateRegister(register).ok, true);
});

test('A6-5 the budgets keep their units: state in MiB (18 target, 25 ceiling), pages in decimal kB (80), build +10% with a 7% warning', () => {
  assert.equal(STATE_TARGET_BYTES, 18 * 1024 * 1024); assert.equal(STATE_BYTE_LIMIT, 25 * 1024 * 1024);
  assert.equal(STATE_TARGET_BYTES, 18_874_368); assert.equal(STATE_BYTE_LIMIT, 26_214_400);
  assert.match(read('site/scripts/check-dist.mjs'), /MAX_HTML_GZ = 80_000\b/, 'the page budget is 80,000 bytes: the decimal reading, which is the smaller');
  const perf = json('config/perf-reference.json');
  assert.equal(perf.cumulativeBudgetPercent, 10); assert.equal(perf.warningPercent, 7);
  assert.equal(perf.reference.commit, '4ee872cfd9a2d9160f3a214248a731cc529c27ba', 'the pinned M1 reference is unchanged');
  const bench = read('scripts/bench-integration.mjs');
  assert.match(bench, /collectionP95Ms: 1500/); assert.match(bench, /comparisonsPerNewItemP95: 200/);
  assert.match(bench, /18_000_000/, 'the decimal reading of the 18 MB target is checked as well');
});

test('A6-6 fixtures carry no real publisher: no registered source name, id or host appears in the fictional site data', () => {
  const text = ['fixtures/site/world.mjs', 'fixtures/site/scale.mjs', 'fixtures/site/library.json', 'fixtures/site/item-policy.json', 'bench/fixtures.mjs'].map(read).join('\n').toLowerCase();
  for (const s of register.sources) {
    for (const needle of [s.name, s.id]) { if (needle.length < 6) continue; assert.ok(!text.includes(needle.toLowerCase()), `${needle} appears in a fixture`); }
    for (const f of s.feeds) { let host = null; try { host = new URL(f.url).hostname; } catch { /* a feed with no usable address has no host to look for */ } if (host) assert.ok(!text.includes(host), `${host} appears in a fixture`); }
  }
});

test('A6-7 the internal figure tool stays out of every public path, and its report directory is ignored', () => {
  const roots = ['src', 'scripts', 'site/src', 'site/scripts', 'site/public', '.github', 'fixtures', 'config', 'bench'];
  const hits = [];
  const walk = d => { for (const e of readdirSync(join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/internal\/figures|internal-out|figure-flags|flagFigureDifferences/.test(read(p))) hits.push(p); } };
  for (const r of roots) if (existsSync(join(root, r))) walk(r);
  assert.deepEqual(hits.filter(h => !/^scripts\/bench-integration/.test(h)), []);
  assert.ok(read('.gitignore').split(/\r?\n/).includes('internal-out/'));
});

test('A6-8 the acceptance matrix cites only tests and checks that exist', () => {
  const doc = read('docs/attribution/A6-INTEGRATION-AUDIT.md');
  const rows = doc.split(/\r?\n/).filter(l => /^\|.*`(test|site\/scripts|scripts)\//.test(l));
  assert.ok(rows.length >= 25, `only ${rows.length} matrix rows cite an artifact`);
  const titles = new Map();
  for (const row of rows) {
    for (const m of row.matchAll(/`((?:test|site\/scripts|scripts)\/[\w./-]+\.mjs)`(?::\s*([A-Za-z0-9][A-Za-z0-9, -]*[A-Za-z0-9]))?/g)) {
      const file = m[1]; assert.ok(existsSync(join(root, file)), `${file} does not exist`);
      if (!m[2] || !file.startsWith('test/')) continue;
      if (!titles.has(file)) titles.set(file, [...read(file).matchAll(/^test\('([^']*)'/gm)].map(x => x[1]));
      for (const id of m[2].split(',').map(x => x.trim()).filter(Boolean)) assert.ok(titles.get(file).some(t => t === id || t.startsWith(id + ' ')), `${file} has no test ${id}`);
    }
  }
  for (const needle of ['Not the public launch gate', 'No real collection', 'recorded', 'effective', 'publisher counts', 'Story eligibility', 'Stable group IDs', 'revision handling', 'Neutral editorial wording', 'Skipped and todo tests', 'not a proven cause']) assert.ok(doc.includes(needle), `the audit does not say "${needle}"`);
});
