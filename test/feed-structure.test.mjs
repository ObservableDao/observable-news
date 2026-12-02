// GOV.UK Atom structure inspection: names and counts only, never a value; plan bound to approval; null approval refuses.
// No network: every request goes to a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectStructure, validateReport, planInspection, loadInspectionApproval, inspectionPreflight, runInspection, VALUE_SELECTION, SCHEMA_ID } from '../src/sources/feed-structure.mjs';
import { createFetcher } from '../src/ingest/fetcher.mjs';
import { main } from '../scripts/inspect-feed-structure.mjs';

const REGISTER = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url), 'utf8'));
const APPROVAL_RAW = JSON.parse(readFileSync(new URL('../config/inspection-approval.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-02T10:00:00Z');
const CANARIES = ['CANARY-HEADLINE-REPEATED', 'CANARY-Jane-Q-Citizen', 'https://canary.example/secret-article', 'CANARY-SUMMARY-BODY', 'CANARY-TERM-ATTR', 'MOD', 'HMRC'];
// An Atom feed built to tempt a heuristic: short organisation-looking text, a repeated headline, links, a personal name.
const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:x="urn:canary-ns"><title>CANARY-HEADLINE-REPEATED</title>
<entry><title>CANARY-HEADLINE-REPEATED</title><link href="https://canary.example/secret-article" rel="alternate"/><updated>2026-12-01T09:00:00Z</updated>
<author><name>CANARY-Jane-Q-Citizen</name></author><category term="CANARY-TERM-ATTR" label="MOD"/><category term="HMRC"/><summary>CANARY-SUMMARY-BODY</summary></entry>
<entry><title>CANARY-HEADLINE-REPEATED</title><link href="https://canary.example/secret-article"/><updated>2026-12-01T08:00:00Z</updated><category term="MOD"/><summary>CANARY-SUMMARY-BODY</summary></entry></feed>`;

test('F1 the report holds names and counts only: no value, link, headline, personal name or short organisation-like text', () => {
  const r = inspectStructure(Buffer.from(atom));
  const s = JSON.stringify(r);
  for (const c of CANARIES) assert.ok(!s.includes(c), `leaked ${c}`);
  assert.deepEqual(validateReport(r), []);
  assert.equal(r.entries, 2);
  const cat = r.entryChildPaths.find(p => p.path === '/category');
  assert.deepEqual(cat, { path: '/category', entriesWith: 2, entriesWithMoreThanOne: 1, maxPerEntry: 2 });
  assert.deepEqual(r.candidateOrganisationFields.category.present, true);
  assert.deepEqual(r.candidatesWithMultipleValuesInAnEntry, ['category']);
  const catPath = r.elementPaths.find(p => p.path === '/feed/entry/category');
  assert.deepEqual(catPath.attributeNames, { label: 1, term: 3 });
  assert.equal(r.candidateOrganisationFields.author.present, true);
});

test('F2 no organisation field present is reported as absent, and a heuristic on text is not applied', () => {
  const r = inspectStructure(Buffer.from('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>HMRC</title><summary>MOD</summary></entry></feed>'));
  assert.equal(r.candidateOrganisationFields.author.present, false);
  assert.equal(r.candidateOrganisationFields.category.present, false);
  assert.deepEqual(r.candidatesWithMultipleValuesInAnEntry, []);
  assert.ok(!JSON.stringify(r).includes('HMRC'));
});

test('F3 element and attribute names are untrusted: an odd name is recorded only as a label, and the path count is capped', () => {
  const odd = `<feed><entry><Jane.Q.Citizen-email@example.com/><a${'x'.repeat(60)}/></entry></feed>`;
  const r = inspectStructure(Buffer.from(odd));
  const s = JSON.stringify(r);
  assert.ok(!s.includes('Citizen') && !s.includes('example.com'));
  assert.deepEqual(validateReport(r), []);
  const many = `<feed><entry>${Array.from({ length: 800 }, (_, i) => `<f${i}/>`).join('')}</entry></feed>`;
  const big = inspectStructure(Buffer.from(many));
  assert.equal(big.truncated, true);
  assert.ok(big.elementPaths.length <= 300);
});

test('F4 the output check rejects anything that is not a name, a path or a count', () => {
  const good = inspectStructure(Buffer.from(atom));
  assert.deepEqual(validateReport(good), []);
  const bad1 = structuredClone(good); bad1.elementPaths[0].path = '/feed/CANARY text with spaces';
  assert.ok(validateReport(bad1).length);
  const bad2 = structuredClone(good); bad2.elementPaths[0].sample = 'a value';
  assert.ok(validateReport(bad2).length);
  const bad3 = structuredClone(good); bad3.elementPaths[0].attributeNames = { term: 'HMRC' };
  assert.ok(validateReport(bad3).length);
  const bad4 = structuredClone(good); bad4.extra = 'x';
  assert.ok(validateReport(bad4).length);
  assert.equal(good.schema, SCHEMA_ID);
});

test('F5 there is no value-selection path: values stay unread until a reviewed selection and output policy exist', () => {
  assert.equal(VALUE_SELECTION, null);
  const src = readFileSync(new URL('../src/sources/feed-structure.mjs', import.meta.url), 'utf8');
  assert.ok(!/\.text\b/.test(src.replace(/\/\/.*$/gm, '')), 'the module must not read node text');
  assert.ok(!/Object\.values\(\s*\w*\.attrs/.test(src), 'the module must not read attribute values');
});

test('F6 the plan is exactly two requests (robots.txt, then the one GOV.UK feed), refuses anything else, and its hash is pinned', () => {
  const plan = planInspection({ register: REGISTER });
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(plan.requests.map(r => [r.kind, r.url]), [['robots', 'https://www.gov.uk/robots.txt'], ['feed', 'https://www.gov.uk/search/news-and-communications.atom']]);
  assert.equal(plan.planHash, planInspection({ register: REGISTER }).planHash);
  assert.equal(plan.planHash, '8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b', 'the proposed plan hash is stated in docs/sources/GOVUK-ATOM-INSPECTION.md; update both together');
  const changed = structuredClone(REGISTER); changed.sources.find(s => s.id === 'gov-uk').feeds[0].url = 'https://www.gov.uk/other.atom';
  assert.notEqual(planInspection({ register: changed }).planHash, plan.planHash);
});

test('F7 the retired approval was bound to the exact plan; the committed file now holds none, so a run refuses, and the plan-only command makes no request', async () => {
  const plan = planInspection({ register: REGISTER });
  assert.equal(APPROVAL_RAW.approval, null, 'the one approval is retired (docs/sources/inspection-records/)');
  const a = APPROVAL_RAW.retired[0].approval;
  assert.equal(a.by, 'Dream');
  assert.equal(a.planHash, '8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b');
  assert.equal(plan.planHash, a.planHash, 'the plan itself is unchanged');
  assert.deepEqual(a.urls, plan.requests.map(r => r.url), 'exactly the two planned requests');
  // Only as the retired approval was recorded: bound to the plan and window. It cannot be loaded as an approval again.
  const ok = loadInspectionApproval({ version: 1, approval: a });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(inspectionPreflight({ approval: ok.approval, plan, now: new Date('2026-12-03T10:00:00Z') }), [], 'it was valid inside the window');
  const again = loadInspectionApproval({ version: 1, approval: a, retired: APPROVAL_RAW.retired });
  assert.equal(again.approval, null); assert.ok(again.errors.some(x => /retired and cannot be used again/.test(x)));
  assert.deepEqual(loadInspectionApproval({ version: 1, approval: { ...a, id: 'inspect-govuk-atom-2026-12-05' }, retired: APPROVAL_RAW.retired }).errors, [], 'a NEW id is a new approval, and still needs its own review');
  // The plan-only command never builds a fetcher, and with no approval it would not run on any day.
  for (const day of ['2026-12-01T12:00:00Z', '2026-12-03T10:00:00Z', '2026-12-09T00:00:00Z']) {
    const out = []; const r = await main([], { out: s => out.push(s), now: () => new Date(day), makeFetcher: () => { throw new Error('must not build a fetcher'); } });
    assert.equal(r.requestsMade, 0);
    assert.equal(r.wouldRunNow, false);
  }
  await assert.rejects(() => main(['--run', '--out-dir', join(mkdtempSync(join(tmpdir(), 'is-')), 'o')], { now: () => new Date('2026-12-03T10:00:00Z'), makeFetcher: () => { throw new Error('must not build a fetcher'); } }), /no approval is recorded/);
});

const approvalFor = (plan, over = {}) => ({ id: 'inspect-govuk-2026-12', by: 'Dream', at: '2026-12-01', validFrom: '2026-12-02', validUntil: '2026-12-03', planHash: plan.planHash, urls: plan.requests.map(r => r.url), ...over });
test('F8 an approval is bound to the exact plan and dates; a changed url, hash or day refuses', () => {
  const plan = planInspection({ register: REGISTER });
  const ok = loadInspectionApproval({ version: 1, approval: approvalFor(plan) });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(inspectionPreflight({ approval: ok.approval, plan, now: NOW }), []);
  assert.ok(inspectionPreflight({ approval: ok.approval, plan, now: new Date('2026-12-04T00:00:00Z') }).some(w => /expired/.test(w)));
  assert.ok(inspectionPreflight({ approval: ok.approval, plan, now: new Date('2026-12-01T23:59:00Z') }).some(w => /not valid until/.test(w)));
  assert.ok(inspectionPreflight({ approval: { ...ok.approval, planHash: '0'.repeat(64) }, plan, now: NOW }).some(w => /hash/.test(w)));
  assert.ok(inspectionPreflight({ approval: { ...ok.approval, urls: ['https://www.gov.uk/robots.txt', 'https://www.gov.uk/other.atom'] }, plan, now: NOW }).some(w => /urls differ/.test(w)));
  assert.ok(loadInspectionApproval({ version: 1, approval: approvalFor(plan, { validUntil: '2026-12-20' }) }).errors.length);
});

function fakeNet(feedBody, status = 200) {
  const asked = [];
  const routes = { 'https://www.gov.uk/robots.txt': { status: 200, body: Buffer.from('User-agent: *\nAllow: /\n') }, 'https://www.gov.uk/search/news-and-communications.atom': { status, body: feedBody } };
  const fetchImpl = async url => { asked.push(url); const r = routes[url]; if (!r) return { status: 404, headers: { get: () => null }, body: (async function* () {})() }; return { status: r.status, headers: { get: () => null }, body: (async function* () { if (r.body) yield r.body; })() }; };
  return { asked, makeFetcher: opts => createFetcher({ fetchImpl, ...opts }) };
}
test('F9 an approved run makes only the two approved requests, writes one result, and the file holds no canary; a second run is refused', async () => {
  const plan = planInspection({ register: REGISTER });
  const dir = join(mkdtempSync(join(tmpdir(), 'is-')), 'results');
  const approvalPath = join(mkdtempSync(join(tmpdir(), 'ia-')), 'approval.json');
  (await import('node:fs')).writeFileSync(approvalPath, JSON.stringify({ version: 1, approval: approvalFor(plan) }));
  const net = fakeNet(Buffer.from(atom));
  const out = [];
  const res = await main(['--run', '--out-dir', dir, '--approval', approvalPath], { now: () => NOW, out: s => out.push(s), makeFetcher: net.makeFetcher });
  assert.deepEqual(net.asked, ['https://www.gov.uk/robots.txt', 'https://www.gov.uk/search/news-and-communications.atom']);
  assert.equal(res.outcome, 'inspected');
  const files = readdirSync(dir); assert.equal(files.length, 1);
  const written = readFileSync(join(dir, files[0]), 'utf8');
  for (const c of CANARIES) assert.ok(!written.includes(c), `file leaked ${c}`);
  await assert.rejects(() => main(['--run', '--out-dir', dir, '--approval', approvalPath], { now: () => NOW, makeFetcher: fakeNet(Buffer.from(atom)).makeFetcher }), /already been used/);
});

test('F10 a non-200 answer or an unparseable body records nothing about content', async () => {
  const plan = planInspection({ register: REGISTER });
  const net = fakeNet(Buffer.from('nope'), 503);
  const r = await runInspection({ plan, fetcher: net.makeFetcher({ requestGate: u => true, robotsMode: 'verification' }), checkedAt: '2026-12-02' });
  assert.equal(r.outcome, 'not-inspected'); assert.ok(!r.report);
  const net2 = fakeNet(Buffer.from('<feed><entry><title>CANARY-SUMMARY-BODY'));
  const r2 = await runInspection({ plan, fetcher: net2.makeFetcher({ requestGate: u => true, robotsMode: 'verification' }), checkedAt: '2026-12-02' });
  assert.ok(!JSON.stringify(r2).includes('CANARY'));
});

test('F11 the tool is wired into no workflow and has no schedule', () => {
  for (const f of readdirSync(new URL('../.github/workflows/', import.meta.url))) assert.ok(!/inspect-feed-structure|feed-structure/.test(readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8')), f);
});
