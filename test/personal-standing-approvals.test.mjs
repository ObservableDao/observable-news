// Standing per-source approvals, PR 1 (model, ledger, scope comparison, persisted ceiling, evidence age, durable trial eligibility, offline commands).
// Every case is offline, on temporary harness homes, with fictional publishers on loopback. The only collection in this file is the fictional
// single-use TRIAL that produces the evidence eligibility is verified from; nothing here collects through a standing approval (PR 1 wires none).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { main, PLAN_FILE } from '../src/personal/app/cli-real.mjs';
import { openHome, readJson, atomicWrite, rel, initPreviewHome, withLock } from '../src/personal/app/home.mjs';
import { IDENTIFIER_RECORD, buildProductAgent, buildUserAgent, PRODUCT_TOKEN } from '../src/personal/app/operator-id.mjs';
import { APPROVALS_FILE, planHash } from '../src/personal/app/run-plan.mjs';
import { __executeWithTransportFactory } from '../src/personal/app/real-run.mjs';
import { createTransportCore } from '../src/personal/app/real-transport.mjs';
import { FETCH_STATE_FILE } from '../src/personal/app/fetch-state.mjs';
import { rssOf } from '../src/personal/app/feeds.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';
import { PROJECT_POLICY } from '../src/personal/app/project-policy.mjs';
import { scopeSnapshot, scopeDigest, compareScopes, evidenceAge, addMonths, describeScope, COLLECTION_PROTOCOL, IDENTIFIER_FORMAT, STANDING_LIMITS } from '../src/personal/app/standing-scope.mjs';
import { STANDING_FILE, STANDING_MARKER, readLedger, prepareGrant, confirmGrant, withdrawStanding, withItemPolicy, StandingRefused, evaluateStanding, commitHomeChange } from '../src/personal/app/standing-ledger.mjs';
import { ELIGIBILITY_FILE, PLAN_HISTORY_DIR, findTrialEvidence, verifyEligibility } from '../src/personal/app/trial-eligibility.mjs';

installNetworkGuard();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0), MIN = 60_000, DAY = 86_400_000;
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

// ---- fictional live-shaped records (hosts under .example; the configuration is marked non-fictional only so the real home accepts it) ----
const conf = (d = '2026-10-01', o = {}) => ({ status: 'confirmed', basis: 'published-guidelines', clause: 'Fictional clause: private, non-commercial headline and link reading.', reviewedAt: d, ...o });
const pend = () => ({ status: 'pending', basis: 'none', clause: '' });
function source(id, o = {}) {
  const host = o.host || `${id}.example`;
  return { id, name: `Fictional ${id}`, ownerGroup: o.ownerGroup || id, sourceType: 'institution', sections: ['world'], homepage: `https://${host}/`,
    permissions: { 'read-display': conf(), fetch: conf(), transient: pend(), store: pend(), excerpt: pend(), categorise: pend(), group: pend(), analyse: pend(), images: pend() },
    scope: { feedUrls: [`https://${host}/${o.path || 'feed.xml'}`], linkHosts: [host], minRefreshMinutes: 60, attribution: [`Source: Fictional ${id}`], conditions: ['Fictional condition: stop on request.'],
      itemRestrictions: { mode: 'none-declared', basis: 'fictional review note: no item-level carve-out' }, identification: { requirement: o.requirement || 'product-only', basis: 'fictional identification basis', reviewedAt: '2026-10-01' } },
    evidence: { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: `https://${host}/terms`, retrievedAt: o.retrievedAt || '2026-10-01' }, writtenPermission: { status: 'not-requested' } } };
}
const configOf = sources => ({ product: 'personal', kind: 'personal-permissions', version: 1, fictional: false, homeId: 'a'.repeat(24), sources });
const planOf = sources => { const urls = sources.map(s => s.scope.feedUrls[0]); return { version: 1, homeId: 'placeholder', createdAt: 'x', expiresAt: 'x', sources: sources.map(s => ({ sourceId: s.id, feedUrl: s.scope.feedUrls[0], minIntervalMinutes: 60 })), limits: { maxBytes: 2_097_152, timeoutMs: 20_000, maxRedirects: 0, maxRequests: urls.length + new Set(urls.map(u => new URL(u).origin)).size, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } }; };
function proposalFile(dir, sources, name = 'proposal.json') { const f = join(dir, name); writeFileSync(f, JSON.stringify({ product: 'personal', kind: 'proposed-inactive-real-configuration', version: 1, configuration: configOf(sources), firstRunPlan: planOf(sources) })); return f; }

const cli = async (argv, o = {}) => { const lines = []; const r = await main(argv, { env: {}, out: s => lines.push(s), now: () => o.now ?? NOW, harness: true, ask: o.ask || (async () => ''), ...(o.extra || {}) }); return { r, text: lines.join('\n') }; };
const editConfig = (ctx, fn) => { const c = readJson(ctx, rel.config, null); fn(c); atomicWrite(ctx, rel.config, c); };   // a hand edit (no evaluation)

// ---- a local fictional publisher on loopback (as in the P5A suite) ----
const servers = [];
after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } });
async function publisher({ status = 200 } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ host: req.headers.host, path: req.url, ua: req.headers['user-agent'] });
    if (req.url === '/robots.txt') { res.writeHead(404); return res.end(); }
    const host = String(req.headers.host).split('.')[0];
    if (status !== 200) { res.writeHead(status); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' });
    res.end(rssOf({ id: host, name: host }, [{ title: `Fictional story from ${host}`, link: `https://${host}.example/s1`, published: NOW - MIN, summary: 'Fictional.' }]));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); servers.push(server);
  const port = server.address().port;
  const connect = (url, { headers = {}, signal } = {}) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const q = http.request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: 'GET', headers: { ...headers, host: u.host }, agent: false, signal }, res => resolve({ status: res.statusCode, headers: { get: k => { const v = res.headers[k.toLowerCase()]; return v === undefined ? null : String(v); } }, body: res }));
    q.on('error', reject); q.end();
  });
  return { hits, connect };
}

// A real (non-preview) harness home with the given sources configured and an active identifier.
async function realHome(sources, { identify = ['--contact-route-monitored', 'no'] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'obs-standing-')), home = join(dir, 'personal');
  await cli(['init', '--home', home]);
  await cli(['configure', '--home', home, '--file', proposalFile(dir, sources)]);
  if (identify) await cli(['identify', '--home', home, ...identify]);
  return { dir, home, ctx: openHome(home) };
}
// A fictional single-use TRIAL of `sources` through the CLI's plan and approve and the run entry's own logic (the test-only transport factory),
// exactly as the trial path writes its evidence: the plan file, the consumed approval in the trial ledger, and the content-free run record.
async function trial(h, sources, { status = 200, at = NOW } = {}) {
  const f = await publisher({ status });
  const file = proposalFile(h.dir, sources, `trial-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  const p = await cli(['plan', '--home', h.home, '--file', file], { now: at });
  await cli(['approve', '--home', h.home, '--hash', p.r.hash], { now: at });
  const saved = readJson(h.ctx, PLAN_FILE, null);
  let clock = at + MIN;
  const res = await __executeWithTransportFactory(h.ctx, { plan: saved.plan, nonce: saved.nonce, now: () => clock }, a => createTransportCore({ ...a, fetchImpl: f.connect, sleep: async ms => { clock += ms; } }));
  return { hash: p.r.hash, nonce: saved.nonce, res, f, plan: saved.plan };
}
// Every file in a home, with its hash: to show that a command wrote nothing.
function tree(dir) {
  const out = {};
  const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n), st = statSync(p); if (st.isDirectory()) walk(p); else out[p.slice(dir.length)] = `${st.size}:${createHash('sha256').update(readFileSync(p)).digest('hex')}`; } };
  walk(dir); return out;
}
const bytes = (ctx, r) => readFileSync(join(ctx.home, r));
const refusal = code => e => e instanceof StandingRefused && e.code === code;
const scopeNow = (ctx, id, { asOf = '2026-12-11', cfg = null, itemPolicyRaw, identifierRecord } = {}) => {
  const c = withItemPolicy(cfg || readJson(ctx, rel.config, null), itemPolicyRaw !== undefined ? itemPolicyRaw : readJson(ctx, rel.itemPolicy, null));
  return scopeSnapshot({ cfg: c, source: c.sources.find(s => s.id === id), itemPolicyRaw: itemPolicyRaw !== undefined ? itemPolicyRaw : readJson(ctx, rel.itemPolicy, null), identifierRecord: identifierRecord !== undefined ? identifierRecord : readJson(ctx, IDENTIFIER_RECORD, null), asOf });
};
// A home with `sources` configured, a verified trial of them, eligibility recorded, and (optionally) each granted through the CLI.
async function grantedHome(sources, { grant = sources.map(s => s.id) } = {}) {
  const h = await realHome(sources);
  const t = await trial(h, sources);
  for (const s of sources) await cli(['eligibility', '--home', h.home, '--record', '--source', s.id]);
  for (const id of grant) { const g = await cli(['grant', '--home', h.home, '--source', id], { ask: async () => id }); assert.equal(g.r.recorded, true, `granted ${id}`); }
  return { ...h, trial: t };
}
const current = (ctx, id) => readLedger(ctx).ledger.approvals.find(r => r.sourceId === id && r.supersededBy === null);

// ===================================================================================================================================
test('SA-1 grant preconditions: each refusal records nothing and makes no request; a satisfied grant records exactly the displayed scope', async () => {
  // A preview home is refused before anything else.
  const prev = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-standing-prev-')), 'home'), { harness: true });
  assert.throws(() => prepareGrant(prev, 'sample-reading-only', { now: NOW }), refusal('preview-home'));

  const A = source('alpha'), B = source('beta');
  const h = await grantedHome([A, B], { grant: [] });
  const before = tree(h.home);
  const refuse = async (argv, code, o) => { await assert.rejects(cli(argv, o), refusal(code), code); };
  // fetch not effective
  editConfig(h.ctx, c => { c.sources[0].permissions.fetch = pend(); });
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'fetch-or-read-display-not-effective', { ask: async () => 'alpha' });
  editConfig(h.ctx, c => { c.sources[0].permissions.fetch = conf(); });
  // identification unresolved
  editConfig(h.ctx, c => { c.sources[0].scope.identification.requirement = 'unresolved'; });
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'identification-unresolved', { ask: async () => 'alpha' });
  editConfig(h.ctx, c => { c.sources[0].scope.identification.requirement = 'product-only'; });
  // inactive identifier
  const idRec = readJson(h.ctx, IDENTIFIER_RECORD, null); rmSync(join(h.home, IDENTIFIER_RECORD));
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'identifier-not-usable', { ask: async () => 'alpha' });
  atomicWrite(h.ctx, IDENTIFIER_RECORD, idRec);
  // a hold on the source
  atomicWrite(h.ctx, FETCH_STATE_FILE, { sources: { alpha: { hold: { code: 'suspended', httpStatus: 403, at: '2026-12-11T08:00:00.000Z' } } }, origins: {}, requests: 0 });
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'source-or-origin-held', { ask: async () => 'alpha' });
  rmSync(join(h.home, FETCH_STATE_FILE));
  // terms evidence over 24 months old (project policy)
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'terms-evidence-over-24-months', { ask: async () => 'alpha', now: Date.UTC(2028, 9, 1) });
  // no reviewed terms archive date (the permissions rest on a written permission instead): the evidence age cannot be measured, so it is refused
  editConfig(h.ctx, c => { const s = c.sources[0]; delete s.evidence.termsArchive; s.evidence.writtenPermission = { status: 'granted', ref: 'wp-fictional-alpha' }; for (const k of ['read-display', 'fetch']) s.permissions[k].basis = 'written-permission'; });
  assert.equal(scopeNow(h.ctx, 'alpha').purposes.fetch.effective, true, 'still permitted, on the written permission');
  await refuse(['grant', '--home', h.home, '--source', 'alpha'], 'no-reviewed-terms-evidence-date', { ask: async () => 'alpha' });
  editConfig(h.ctx, c => { c.sources[0] = JSON.parse(JSON.stringify(A)); });
  // an unknown source; a source with no verified trial
  await refuse(['grant', '--home', h.home, '--source', 'gamma'], 'unknown-source', { ask: async () => 'gamma' });
  editConfig(h.ctx, c => { c.sources.push(source('gamma')); });
  await refuse(['grant', '--home', h.home, '--source', 'gamma'], 'no-verified-trial', { ask: async () => 'gamma' });
  editConfig(h.ctx, c => { c.sources.pop(); });
  // the project floors are enforced by construction: a reviewed interval below an hour still yields an hour
  editConfig(h.ctx, c => { c.sources[0].scope.minRefreshMinutes = 15; });
  assert.equal(scopeNow(h.ctx, 'alpha').limits.minIntervalMinutes, PROJECT_POLICY.minFeedIntervalMinutes);
  for (const k of ['globalMinSpacingMs', 'originBatchMinutes']) assert.ok(STANDING_LIMITS[k] >= PROJECT_POLICY[k === 'globalMinSpacingMs' ? 'minSpacingMs' : 'originBatchMinutes']);
  editConfig(h.ctx, c => { c.sources[0].scope.minRefreshMinutes = 60; });
  // a wrong typed id cancels; nothing recorded
  const wrong = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha ' + 'x' });
  assert.equal(wrong.r.recorded, false); assert.match(wrong.text, /Cancelled\. Nothing was recorded/);
  await assert.rejects(confirmGrant(h.ctx, prepareGrant(h.ctx, 'alpha', { now: NOW }), 'beta', { now: NOW }), refusal('typed-id-does-not-match'));
  assert.ok(!existsSync(join(h.home, STANDING_FILE)), 'no refusal created a ledger');
  const after1 = tree(h.home); for (const k of Object.keys(before)) if (!k.includes('permissions.json') && !k.includes('operator-identifier') && !k.includes('fetch-state')) assert.equal(after1[k], before[k], `unchanged: ${k}`);
  // satisfied: the displayed scope is recorded; no request is made
  const hitsBefore = h.trial.f.hits.length;
  let shown = null;
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async q => { shown = q; return 'alpha'; } });
  assert.equal(g.r.recorded, true); assert.match(g.text, /Requests it allows, and no others:\n  feed       https:\/\/alpha\.example\/feed\.xml\n  robots\.txt https:\/\/alpha\.example\/robots\.txt/);
  assert.match(g.text, /Future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied\. With Refresh on open turned on, starting Observable counts as starting one\. Nothing has been requested\./); assert.doesNotMatch(g.text, /does not use standing approvals yet/);
  const rec = current(h.ctx, 'alpha'), shownCode = shown.match(/scope ([0-9a-f]{8})/)[1];
  assert.equal(rec.granted.digest.slice(0, 8), shownCode); assert.equal(rec.granted.digest, scopeDigest(scopeNow(h.ctx, 'alpha')));
  assert.deepEqual(rec.eligibility, { runRecord: rec.eligibility.runRecord, planHash: h.trial.hash, approval: h.trial.nonce, feedUrl: 'https://alpha.example/feed.xml' });
  assert.equal(h.trial.f.hits.length, hitsBefore, 'the grant made no request');
});

test('SA-1b same-origin compatibility: a second approval on one origin must share the identification requirement and limit profile', async () => {
  const A = source('alpha', { host: 'shared.example', path: 'a.xml' }), B = source('beta', { host: 'shared.example', path: 'b.xml', requirement: 'contact-url' });
  const h = await realHome([A]);
  await cli(['identify', '--home', h.home, '--contact-route-monitored', 'no', '--contact-url', 'https://project-info.example.org/about']);
  await trial(h, [A]); await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha']);
  await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  // beta is added afterwards with its own trial (a trial never mixes identification requirements)
  const cfg = readJson(h.ctx, rel.config, null); cfg.sources.push(B);
  await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, cfg.sources, 'both.json'), '--replace']);
  const later = NOW + 2 * 3600_000;   // the origin's hour-long batch window from the first trial has passed
  await trial(h, [B], { at: later }); await cli(['eligibility', '--home', h.home, '--record', '--source', 'beta'], { now: later });
  await assert.rejects(cli(['grant', '--home', h.home, '--source', 'beta'], { ask: async () => 'beta', now: later }), refusal('same-origin-mismatch'));
  // aligned (the same requirement), it is accepted
  editConfig(h.ctx, c => { c.sources[1].scope.identification.requirement = 'product-only'; });
  assert.equal((await cli(['grant', '--home', h.home, '--source', 'beta'], { ask: async () => 'beta', now: later })).r.recorded, true);
});

test('SA-2 the scope snapshot and digest: stable across key order, independent of the version, changed by every bound element', async () => {
  const h = await realHome([source('alpha')]);
  const s0 = scopeNow(h.ctx, 'alpha'), d0 = scopeDigest(s0);
  // key order does not matter
  const reversed = o => Array.isArray(o) ? o.map(reversed) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).reverse().map(k => [k, reversed(o[k])])) : o;
  editConfig(h.ctx, c => { c.sources = c.sources.map(reversed); });
  assert.equal(scopeDigest(scopeNow(h.ctx, 'alpha')), d0);
  // the application version is not in the scope
  assert.ok(!JSON.stringify(s0).includes(version), 'no version number is bound');
  assert.deepEqual(Object.keys(s0).sort(), ['attribution', 'conditions', 'endpoints', 'evidence', 'handling', 'identification', 'itemPolicy', 'limits', 'linkHosts', 'other', 'protocol', 'purposes', 'source']);
  // every bound element moves the digest
  const edits = {
    name: c => { c.sources[0].name = 'Renamed'; }, ownerGroup: c => { c.sources[0].ownerGroup = 'other-group'; },
    feed: c => { c.sources[0].scope.feedUrls = ['https://alpha.example/other.xml']; }, linkHosts: c => { c.sources[0].scope.linkHosts.push('cdn.alpha.example'); },
    clause: c => { c.sources[0].permissions.fetch.clause = 'Another clause.'; }, store: c => { c.sources[0].permissions.store = conf(); c.sources[0].scope.maxRetentionDays = 7; },
    expiry: c => { c.sources[0].permissions.fetch.expiresAt = '2027-06-01'; }, conditions: c => { c.sources[0].scope.conditions.push('Another condition.'); },
    attribution: c => { c.sources[0].scope.attribution = ['Changed attribution']; }, identificationBasis: c => { c.sources[0].scope.identification.basis = 'a different basis'; },
    evidenceHash: c => { c.sources[0].evidence.termsArchive.sha256 = 'b'.repeat(64); }, evidenceDate: c => { c.sources[0].evidence.termsArchive.retrievedAt = '2026-11-01'; },
    interval: c => { c.sources[0].scope.minRefreshMinutes = 120; }, itemMode: c => { c.sources[0].scope.itemRestrictions.basis = 'changed basis'; },
    unrecognised: c => { c.sources[0].sections = ['defence']; },
  };
  const seen = new Set([d0]);
  for (const [name, fn] of Object.entries(edits)) {
    const c = JSON.parse(JSON.stringify(readJson(h.ctx, rel.config, null))); fn(c);
    const d = scopeDigest(scopeNow(h.ctx, 'alpha', { cfg: c }));
    assert.ok(!seen.has(d), `${name} changes the digest`); seen.add(d);
  }
  // the item-policy entry and the identifier's contact details (where the requirement uses them) are bound too
  const withPolicy = scopeNow(h.ctx, 'alpha', { itemPolicyRaw: { version: 1, sources: {} } });
  assert.notEqual(scopeDigest(withPolicy), d0, 'the policy version is bound');
});

test('SA-3 the record changes while the grant confirmation is open: nothing is recorded, the new scope is shown, and only a confirmed displayed scope is recorded', async () => {
  const h = await grantedHome([source('alpha')], { grant: [] });
  let asks = 0;
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => {
    asks++;
    if (asks === 1) editConfig(h.ctx, c => { c.sources[0].scope.conditions = ['A condition added while the confirmation was open.']; });
    return 'alpha';
  } });
  assert.equal(asks, 2, 'asked again after the change');
  assert.match(g.text, /The reviewed record changed while this was open\. Nothing was recorded\. This is the scope now:/);
  assert.match(g.text, /Conditions: A condition added while the confirmation was open\./);
  const rec = current(h.ctx, 'alpha');
  assert.equal(rec.granted.digest, scopeDigest(scopeNow(h.ctx, 'alpha')), 'the scope recorded is the one displayed the second time');
  assert.equal(readLedger(h.ctx).ledger.approvals.length, 1);
  // the library refuses a stale preparation outright
  const p = prepareGrant(h.ctx, 'alpha', { now: NOW, mode: 'renew' });
  editConfig(h.ctx, c => { c.sources[0].scope.attribution = ['Changed after display']; });
  await assert.rejects(confirmGrant(h.ctx, p, 'alpha', { now: NOW }), e => e.code === 'scope-changed-while-open' && e.prepared && e.prepared.digest !== p.digest);
  assert.equal(readLedger(h.ctx).ledger.approvals.length, 1, 'nothing recorded');
});

test('SA-4 trial eligibility: verified from the trial\'s own files, recorded content-free, durable after a new plan, and never a conversion', async () => {
  const A = source('alpha'), B = source('beta');
  const h = await realHome([A, B]);
  const t = await trial(h, [A, B]);
  const ledgerBytes = bytes(h.ctx, APPROVALS_FILE), runs = readdirSync(join(h.home, 'state/runs')), runBytes = bytes(h.ctx, `state/runs/${runs[0]}`);
  // read-only check: verified for both sources, and nothing is written
  const before = tree(h.home);
  const ro = await cli(['eligibility', '--home', h.home]);
  assert.deepEqual(tree(h.home), before, 'the read-only check wrote nothing');
  assert.equal(ro.r.eligibilityRecord, 'absent');
  for (const row of ro.r.sources) { assert.equal(row.recorded.verified, false); assert.equal(row.trialEvidence.length, 1); assert.equal(row.trialEvidence[0].planHash, t.hash); assert.equal(row.trialEvidence[0].approval, t.nonce); }
  // record: content-free, references only
  const r = await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha']);
  assert.equal(r.r.created, true);
  const rec = readJson(h.ctx, ELIGIBILITY_FILE, null);
  assert.deepEqual(Object.keys(rec.entries[0]).sort(), ['applicationVersion', 'approval', 'approvalUsedAt', 'feedUrl', 'outcome', 'planHash', 'recordedAt', 'robotsUrl', 'runAt', 'runRecord', 'runRecordSha256', 'sourceId', 'userAgent'].sort());
  assert.ok(!/Fictional story|permissions|clause|scope/.test(JSON.stringify(rec)), 'no publisher content, permission or scope is copied');
  assert.equal(rec.entries[0].userAgent, `ObservablePersonal/${version}`);
  assert.ok(existsSync(join(h.home, PLAN_HISTORY_DIR, `${t.hash}.json`)), 'the plan is kept under its hash');
  // a later plan replaces trial-plan.json; recorded eligibility is unaffected, and so is the evidence of the earlier trial
  await cli(['plan', '--home', h.home, '--file', proposalFile(h.dir, [A], 'later.json')], { now: NOW + 2 * DAY });
  assert.notEqual(planHash(readJson(h.ctx, PLAN_FILE, null).plan), t.hash);
  assert.equal(verifyEligibility(h.ctx, 'alpha', A.scope.feedUrls[0]).planHash, t.hash);
  assert.equal(findTrialEvidence(h.ctx, 'beta', B.scope.feedUrls[0]).found.length, 1, 'the kept copy still verifies beta');
  // the trial ledger and run record are byte for byte unchanged; the consumed approval stays consumed
  assert.deepEqual(bytes(h.ctx, APPROVALS_FILE), ledgerBytes); assert.deepEqual(bytes(h.ctx, `state/runs/${runs[0]}`), runBytes);
  // tampering with any referenced part fails closed
  const runPath = join(h.home, 'state/runs', runs[0]);
  writeFileSync(runPath, runBytes.toString().replace('"ok"', '"ok" '));
  assert.throws(() => verifyEligibility(h.ctx, 'alpha', A.scope.feedUrls[0]), e => e.code === 'eligibility-run-record-changed');
  writeFileSync(runPath, runBytes);
  const copy = join(h.home, PLAN_HISTORY_DIR, `${t.hash}.json`), copyBytes = readFileSync(copy);
  const tampered = JSON.parse(copyBytes); tampered.plan.limits.maxBytes = 4096; writeFileSync(copy, JSON.stringify(tampered));
  assert.throws(() => verifyEligibility(h.ctx, 'alpha', A.scope.feedUrls[0]), e => e.code === 'eligibility-plan-copy-does-not-match');
  writeFileSync(copy, copyBytes);
  // a different feed address is a different endpoint: not eligible
  assert.throws(() => verifyEligibility(h.ctx, 'alpha', 'https://alpha.example/other.xml'), e => e.code === 'no-eligibility-record');
});

test('SA-4b a home from before PR 1 (no kept plan copies): eligibility verifies from trial-plan.json, and fails closed once it is overwritten or does not match', async () => {
  const A = source('alpha');
  // overwritten before eligibility was recorded: refused, never guessed
  const h1 = await realHome([A]); await trial(h1, [A]);
  rmSync(join(h1.home, PLAN_HISTORY_DIR), { recursive: true });   // the state of a home whose trial ran before PR 1
  const ok = findTrialEvidence(h1.ctx, 'alpha', A.scope.feedUrls[0]);
  assert.equal(ok.found.length, 1, 'verified from trial-plan.json alone');
  const B = source('beta'); editConfig(h1.ctx, c => { c.sources.push(B); });
  await cli(['plan', '--home', h1.home, '--file', proposalFile(h1.dir, [B], 'b.json')], { now: NOW + DAY });
  rmSync(join(h1.home, PLAN_HISTORY_DIR), { recursive: true });
  const gone = findTrialEvidence(h1.ctx, 'alpha', A.scope.feedUrls[0]);
  assert.equal(gone.found.length, 0); assert.match(gone.problems[0].reason, /trial-plan-not-available/);
  await assert.rejects(cli(['eligibility', '--home', h1.home, '--record', '--source', 'alpha']), e => e.code === 'no-verified-trial');
  // a failed source never establishes eligibility
  const h2 = await realHome([A]); await trial(h2, [A], { status: 500 });
  const f2 = findTrialEvidence(h2.ctx, 'alpha', A.scope.feedUrls[0]);
  assert.equal(f2.found.length, 0); assert.match(f2.problems[0].reason, /source-outcome-error/);
  // no trial at all
  const h3 = await realHome([A]);
  assert.deepEqual(findTrialEvidence(h3.ctx, 'alpha', A.scope.feedUrls[0]), { found: [], problems: [] });
  // a run record whose plan hash matches no kept plan (hash mismatch) is refused
  const h4 = await realHome([A]); const t4 = await trial(h4, [A]);
  const runName = readdirSync(join(h4.home, 'state/runs'))[0], run = readJson(h4.ctx, `state/runs/${runName}`, null);
  run.planHash = 'c'.repeat(64); atomicWrite(h4.ctx, `state/runs/${runName}`, run);
  assert.match(findTrialEvidence(h4.ctx, 'alpha', A.scope.feedUrls[0]).problems[0].reason, /trial-plan-not-available/);
  assert.ok(t4.hash);
  // an approval not consumed in the trial ledger is refused
  const h5 = await realHome([A]); await trial(h5, [A]);
  const L = readJson(h5.ctx, APPROVALS_FILE, null); L.used = {}; atomicWrite(h5.ctx, APPROVALS_FILE, L);
  assert.match(findTrialEvidence(h5.ctx, 'alpha', A.scope.feedUrls[0]).problems[0].reason, /trial-approval-not-consumed/);
});

test('SA-5 temporary and operational restrictions (unsubscribe, a hold, an interval) leave the grant and its ceiling alone', async () => {
  const h = await grantedHome([source('alpha')]);
  const before = bytes(h.ctx, STANDING_FILE);
  const u = readJson(h.ctx, rel.user, null); u.subscriptions.alpha = false; atomicWrite(h.ctx, rel.user, u);
  atomicWrite(h.ctx, FETCH_STATE_FILE, { sources: { alpha: { lastSuccessAt: NOW, hold: { code: 'suspended', httpStatus: 403, at: '2026-12-11T09:00:00.000Z' } } }, origins: {}, requests: 3 });
  const l = await cli(['approvals', '--home', h.home]);
  assert.equal(l.r.rows[0].state, 'active');
  assert.deepEqual(bytes(h.ctx, STANDING_FILE), before, 'nothing written: the ceiling did not move');
});

test('SA-6 narrowing applies at once and lowers the persisted ceiling: withdrawal, expiry by date, stricter limits, fewer link hosts', async () => {
  const A = source('alpha'); A.scope.linkHosts.push('media.alpha.example'); A.permissions.fetch.expiresAt = '2027-06-30';
  const h = await grantedHome([A]);
  const g0 = current(h.ctx, 'alpha');
  // stricter interval and a link host removed, through configure
  const c1 = readJson(h.ctx, rel.config, null); c1.sources[0].scope.minRefreshMinutes = 180; c1.sources[0].scope.linkHosts = ['alpha.example'];
  await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, c1.sources, 'c1.json'), '--replace']);
  const g1 = current(h.ctx, 'alpha');
  assert.equal(g1.state, 'active'); assert.equal(g1.granted.digest, g0.granted.digest, 'the grant itself never changes');
  assert.notEqual(g1.ceiling.digest, g0.ceiling.digest); assert.equal(g1.ceiling.scope.limits.minIntervalMinutes, 180); assert.deepEqual(g1.ceiling.scope.linkHosts, ['alpha.example']);
  assert.deepEqual(g1.narrowings[0].changes.map(c => c.path).sort(), ['limits.minIntervalMinutes', 'linkHosts']);
  // a permission that lapses by date is caught by the next evaluation, with no edit
  await cli(['approvals', '--home', h.home], { now: Date.UTC(2027, 6, 2) });
  const g2 = current(h.ctx, 'alpha');
  assert.equal(g2.ceiling.scope.purposes.fetch.effective, false, 'fetch no longer effective in the ceiling');
  assert.equal(g2.state, 'active', 'narrowing never leaves active');
  // an earlier expiry is narrower; a withdrawal date is narrower
  const h2 = await grantedHome([source('beta')]);
  editConfig(h2.ctx, c => { c.sources[0].permissions.fetch.withdrawnAt = '2027-01-15'; });
  await cli(['approvals', '--home', h2.home]);
  const b = current(h2.ctx, 'beta'); assert.equal(b.state, 'active'); assert.equal(b.ceiling.scope.purposes.fetch.withdrawnAt, '2027-01-15'); assert.equal(b.narrowings.length, 1);
});

test('SA-7 widening, restoration or anything unclassified needs review, one case per kind', async () => {
  const base = source('alpha'), cfg = configOf([base]);
  const h = await realHome([base]);
  const s0 = scopeNow(h.ctx, 'alpha');
  const wid = (label, fn, o = {}) => { const c = JSON.parse(JSON.stringify(readJson(h.ctx, rel.config, null))); fn(c); const r = compareScopes(s0, scopeNow(h.ctx, 'alpha', { cfg: c, ...o })); assert.equal(r.wider, true, label); return r; };
  wid('new purpose', c => { c.sources[0].permissions.store = conf(); c.sources[0].scope.maxRetentionDays = 7; });
  wid('feed address', c => { c.sources[0].scope.feedUrls = ['https://alpha.example/new.xml']; });
  wid('link host added', c => { c.sources[0].scope.linkHosts.push('elsewhere.example'); });
  wid('identification requirement', c => { c.sources[0].scope.identification.requirement = 'contact-url'; }, { identifierRecord: { activatedAt: '2026-12-01T00:00:00Z', contactRouteMonitored: false, contactUrl: 'https://project-info.example.org/about' } });
  wid('evidence hash', c => { c.sources[0].evidence.termsArchive.sha256 = 'b'.repeat(64); });
  wid('evidence date', c => { c.sources[0].evidence.termsArchive.retrievedAt = '2026-11-20'; });
  wid('basis', c => { c.sources[0].permissions.fetch.basis = 'public-licence-terms'; });
  wid('clause', c => { c.sources[0].permissions['read-display'].clause = 'Changed clause.'; });
  wid('conditions (even a removal)', c => { c.sources[0].scope.conditions = []; });
  wid('attribution', c => { c.sources[0].scope.attribution = ['Other']; });
  { const withExp = JSON.parse(JSON.stringify(readJson(h.ctx, rel.config, null))); withExp.sources[0].permissions.fetch.expiresAt = '2027-06-30';
    const later = JSON.parse(JSON.stringify(withExp)); later.sources[0].permissions.fetch.expiresAt = '2027-12-31';
    const none = JSON.parse(JSON.stringify(withExp)); delete none.sources[0].permissions.fetch.expiresAt;
    const se = scopeNow(h.ctx, 'alpha', { cfg: withExp });
    assert.equal(compareScopes(se, scopeNow(h.ctx, 'alpha', { cfg: none })).wider, true, 'expiry removed');
    assert.equal(compareScopes(se, scopeNow(h.ctx, 'alpha', { cfg: later })).wider, true, 'expiry extended'); }
  wid('unrecognised field', c => { c.sources[0].sourceType = 'company'; });
  wid('note', c => { c.sources[0].note = 'a reviewer note'; });
  // looser limits: an interval above the floor, then shorter
  const h120 = await realHome([{ ...source('slow'), scope: { ...source('slow').scope, minRefreshMinutes: 120 } }]);
  const s120 = scopeNow(h120.ctx, 'slow'), c90 = readJson(h120.ctx, rel.config, null); c90.sources[0].scope.minRefreshMinutes = 90;
  assert.equal(compareScopes(s120, scopeNow(h120.ctx, 'slow', { cfg: c90 })).wider, true, 'looser interval');
  // contact URL and monitored flag, for sources whose requirement uses them
  const mon = { activatedAt: '2026-12-01T00:00:00Z', contactRouteMonitored: true, contactUrl: 'https://project-info.example.org/about' };
  const cm = JSON.parse(JSON.stringify(readJson(h.ctx, rel.config, null))); cm.sources[0].scope.identification.requirement = 'monitored-contact';
  const sm = scopeNow(h.ctx, 'alpha', { cfg: cm, identifierRecord: mon });
  assert.equal(compareScopes(sm, scopeNow(h.ctx, 'alpha', { cfg: cm, identifierRecord: { ...mon, contactUrl: 'https://other-info.example.org/about' } })).wider, true, 'contact URL');
  assert.equal(compareScopes(sm, scopeNow(h.ctx, 'alpha', { cfg: cm, identifierRecord: { ...mon, contactRouteMonitored: false } })).wider, true, 'monitored flag');
  // for product-only, the contact details are not used and not bound
  assert.equal(compareScopes(s0, scopeNow(h.ctx, 'alpha', { identifierRecord: { ...mon, contactUrl: 'https://other-info.example.org/x' } })).equal, true);
  // a protocol bump, an unknown element, a removed source
  assert.equal(compareScopes(s0, { ...s0, protocol: COLLECTION_PROTOCOL + 1 }).wider, true, 'protocol');
  assert.equal(compareScopes(s0, { ...s0, future: 1 }).wider, true, 'unknown element');
  assert.equal(compareScopes(s0, null).wider, true, 'source removed');
  // through the ledger: a widening moves the approval to needs review, with the reason, and leaves the ceiling where it was
  const g = await grantedHome([source('beta')]);
  const c0 = current(g.ctx, 'beta');
  editConfig(g.ctx, c => { c.sources[0].scope.linkHosts.push('elsewhere.example'); });
  const l = await cli(['approvals', '--home', g.home]);
  const c1 = current(g.ctx, 'beta');
  assert.equal(c1.state, 'needs-review'); assert.equal(c1.ceiling.digest, c0.ceiling.digest); assert.match(l.text, /beta: needs-review \(not usable\).*linkHosts: added: elsewhere\.example/);
  void cfg;
});

test('SA-8 narrowing then restoration: never silent use of the old grant (by configure, and by a date lapse then a later edit)', async () => {
  const h = await grantedHome([source('alpha')]);
  const withdraw = JSON.parse(JSON.stringify(readJson(h.ctx, rel.config, null))); withdraw.sources[0].permissions['read-display'] = { ...withdraw.sources[0].permissions['read-display'], withdrawnAt: '2026-12-11' };
  await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, withdraw.sources, 'w.json'), '--replace']);
  assert.equal(current(h.ctx, 'alpha').state, 'active'); assert.equal(current(h.ctx, 'alpha').ceiling.scope.purposes['read-display'].effective, false);
  const restore = JSON.parse(JSON.stringify(withdraw)); delete restore.sources[0].permissions['read-display'].withdrawnAt;
  await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, restore.sources, 'r.json'), '--replace']);
  const r = current(h.ctx, 'alpha');
  assert.equal(r.state, 'needs-review', 'restoring exactly what was originally granted still needs review');
  assert.ok(r.stateReasons.some(x => x.path === 'purposes.read-display'));
  // a date lapse, seen by an evaluation, then a later edit that extends it
  const A = source('beta'); A.permissions.fetch.expiresAt = '2027-01-31';
  const h2 = await grantedHome([A]);
  await cli(['approvals', '--home', h2.home], { now: Date.UTC(2027, 1, 2) });
  assert.equal(current(h2.ctx, 'beta').ceiling.scope.purposes.fetch.effective, false);
  editConfig(h2.ctx, c => { c.sources[0].permissions.fetch.expiresAt = '2027-12-31'; });
  await cli(['approvals', '--home', h2.home], { now: Date.UTC(2027, 1, 3) });
  assert.equal(current(h2.ctx, 'beta').state, 'needs-review');
  // a new grant, after Dream reads the restored scope, is the only way back
  const g = await cli(['grant', '--home', h2.home, '--source', 'beta'], { ask: async () => 'beta', now: Date.UTC(2027, 1, 3) });
  assert.equal(g.r.recorded, true); assert.match(g.text, /Changed since the current ceiling:\n  \[wider\] purposes\.fetch: newly effective, or restored/);
  const led = readLedger(h2.ctx).ledger.approvals.filter(x => x.sourceId === 'beta');
  assert.equal(led.length, 2); assert.equal(led[0].supersededBy, led[1].id); assert.equal(led[1].supersedes, led[0].id); assert.equal(led[0].state, 'needs-review', 'history kept as it was');
});

test('SA-9 the item policy is bound: an organisation added, a right widened or an expiry extended needs review; a removal narrows', async () => {
  const A = source('alpha'); A.scope.itemRestrictions = { mode: 'policy-required', basis: 'fictional: the feed carries several organisations' };
  const policy = orgs => ({ version: 1, sources: { alpha: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional: observed in the author field, 1 Dec 2026' }, profiles: orgs } } });
  const allow = (id, match, rights = { fetch: 'confirmed', headline: 'confirmed' }, o = {}) => ({ id, match, action: 'allow', evidence: { ref: 'fictional-ref', reviewedAt: '2026-10-01' }, rights, ...o });
  const P0 = policy([allow('dept-a', ['Department A'], undefined, { expires: '2027-06-30' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }]);
  const h = await realHome([A]);
  atomicWrite(h.ctx, rel.itemPolicy, P0);
  const s0 = scopeNow(h.ctx, 'alpha');
  assert.equal(s0.purposes.fetch.effective, true, 'usable with a current policy');
  const cmp = p => compareScopes(s0, scopeNow(h.ctx, 'alpha', { itemPolicyRaw: p }));
  assert.equal(cmp(policy([allow('dept-a', ['Department A'], undefined, { expires: '2027-06-30' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }, allow('dept-b', ['Department B'])])).wider, true, 'organisation added');
  assert.equal(cmp(policy([allow('dept-a', ['Department A'], undefined, { expires: '2027-06-30' }), allow('dept-x', ['Department X'])])).wider, true, 'organisation re-allowed');
  assert.equal(cmp(policy([allow('dept-a', ['Department A'], { fetch: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' }, { expires: '2027-06-30' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }])).wider, true, 'a right added');
  assert.equal(cmp(policy([allow('dept-a', ['Department A'], undefined, { expires: '2027-12-31' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }])).wider, true, 'expiry extended');
  const narrower = cmp(policy([allow('dept-a', ['Department A'], { fetch: 'confirmed', headline: 'confirmed' }, { expires: '2027-03-31' }), allow('dept-c', ['Department C'], { fetch: 'confirmed', headline: 'pending' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }]));
  assert.equal(narrower.wider, true, 'a new organisation is wider even beside a narrowing');
  const removed = cmp(policy([allow('dept-a', ['Department A'], { fetch: 'confirmed', headline: 'pending' }, { expires: '2027-03-31' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }]));
  assert.equal(removed.wider, false); assert.equal(removed.narrower, true, 'a right reduced and an expiry shortened narrow');
  // through the ledger, with no change to the source's item-restriction mode
  await trial(h, [A]); await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha']);
  await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  atomicWrite(h.ctx, rel.itemPolicy, policy([allow('dept-a', ['Department A'], undefined, { expires: '2027-03-31' }), { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }]));
  await cli(['approvals', '--home', h.home]);
  assert.equal(current(h.ctx, 'alpha').state, 'active'); assert.equal(current(h.ctx, 'alpha').ceiling.scope.itemPolicy.entry.orgs['department a'].expires, '2027-03-31');
  atomicWrite(h.ctx, rel.itemPolicy, P0);   // back to the original expiry: above the lowered ceiling
  await cli(['approvals', '--home', h.home]);
  assert.equal(current(h.ctx, 'alpha').state, 'needs-review');
});

test('SA-10 evidence age: reminder at 12 months, lapse at 24, from the reviewed archive date; a renewal never resets it; only a reviewed record does, after a fresh grant', async () => {
  assert.equal(addMonths('2026-12-08', 12), '2027-12-08'); assert.equal(addMonths('2024-02-29', 12), '2025-02-28'); assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  const ev = d => evidenceAge({ evidence: { termsArchive: { status: 'archived', retrievedAt: '2026-10-01' } } }, d).state;
  assert.equal(ev('2027-09-30'), 'current'); assert.equal(ev('2027-10-01'), 'reminder'); assert.equal(ev('2028-09-30'), 'reminder'); assert.equal(ev('2028-10-01'), 'lapsed');
  const h = await grantedHome([source('alpha')]);
  const at13 = Date.UTC(2027, 10, 2), at24 = Date.UTC(2028, 9, 1);
  const l1 = await cli(['approvals', '--home', h.home], { now: at13 });
  assert.match(l1.text, /terms reviewed 2026-10-01 \(project policy: consider re-reading them\)/); assert.equal(l1.r.rows[0].usable, true, 'the reminder never blocks');
  const ren = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha', now: at13 });
  assert.equal(ren.r.recorded, true); assert.equal(current(h.ctx, 'alpha').kind, 'renewal');
  assert.equal(current(h.ctx, 'alpha').ceiling.scope.evidence.termsArchive.retrievedAt, '2026-10-01', 'renewal did not move the evidence date');
  const l2 = await cli(['approvals', '--home', h.home], { now: at24 });
  assert.equal(l2.r.rows[0].state, 'lapsed'); assert.equal(current(h.ctx, 'alpha').state, 'lapsed');
  await assert.rejects(cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha', now: at24 }), refusal('terms-evidence-over-24-months'));
  // a genuine review: a new archive and retrieval date in the reviewed record (configure); the approval stays lapsed until a fresh grant
  const c = readJson(h.ctx, rel.config, null); c.sources[0].evidence.termsArchive = { ...c.sources[0].evidence.termsArchive, sha256: 'd'.repeat(64), retrievedAt: '2026-12-10' };
  await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, c.sources, 'reviewed.json'), '--replace'], { now: at24 });
  assert.equal(current(h.ctx, 'alpha').state, 'lapsed');
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha', now: at24 });
  assert.match(g.text, /\[wider\] evidence: changed/);
  assert.equal(current(h.ctx, 'alpha').state, 'active'); assert.equal(evidenceAge(current(h.ctx, 'alpha').ceiling.scope, '2028-10-01').state, 'reminder', 'measured from the new review date (2026-12-10), so not lapsed');
  assert.equal(evidenceAge(current(h.ctx, 'alpha').ceiling.scope, '2028-10-01').lapsesOn, '2028-12-10');
});

// When this fails: a change to what goes on the wire (the identifier's format, the request headers, a standing limit or a project floor) must raise
// COLLECTION_PROTOCOL (which moves every standing approval to needs review) and add the new expected values below under the new number.
const PROTOCOL_PINS = {
  1: { identifierFormat: 1, product: 'ObservablePersonal/9.8.7', contact: 'ObservablePersonal/9.8.7 (+https://contact.example/about)',
    accept: "Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml'",
    limits: { maxBytes: 2_097_152, timeoutMs: 20_000, maxRedirects: 0, globalMinSpacingMs: 2000, originBatchMinutes: 60, defaultBackoffMinutes: 60 },
    policy: { minFeedIntervalMinutes: 60, originBatchMinutes: 60, minSpacingMs: 2000 } },
};
test('SA-11 version bump versus protocol change: a version-only release keeps approvals; the wire behaviour is pinned to the protocol number', async () => {
  const pin = PROTOCOL_PINS[COLLECTION_PROTOCOL];
  assert.ok(pin, `no pinned wire behaviour for collection protocol ${COLLECTION_PROTOCOL}: add it`);
  assert.equal(IDENTIFIER_FORMAT, pin.identifierFormat);
  assert.equal(buildProductAgent('9.8.7'), pin.product); assert.equal(buildUserAgent({ version: '9.8.7', contactUrl: 'https://contact.example/about' }), pin.contact);
  assert.equal(PRODUCT_TOKEN, 'ObservablePersonal');
  assert.ok(readFileSync(join(ROOT, 'src/personal/app/real-transport.mjs'), 'utf8').includes(pin.accept), 'the request headers are unchanged');
  assert.deepEqual({ ...STANDING_LIMITS }, pin.limits);
  for (const [k, v] of Object.entries(pin.policy)) assert.equal(PROJECT_POLICY[k], v, k);
  // a version-only release: the scope (and so every approval) is the same; the identifier sent says the new version truthfully
  const h = await grantedHome([source('alpha')]);
  const rec = current(h.ctx, 'alpha');
  assert.ok(!JSON.stringify(rec.granted.scope).includes(version));
  assert.equal(compareScopes(rec.ceiling.scope, scopeNow(h.ctx, 'alpha')).equal, true);
  assert.equal(compareScopes(rec.ceiling.scope, { ...rec.ceiling.scope, protocol: COLLECTION_PROTOCOL + 1 }).wider, true, 'a protocol bump needs review');
  const run = readJson(h.ctx, `state/runs/${readdirSync(join(h.home, 'state/runs'))[0]}`, null);
  assert.equal(run.userAgent, `ObservablePersonal/${version}`); assert.equal(run.applicationVersion, version, 'the run record keeps the actual identifier and version');
});

test('SA-22 no silent activation: an upgraded home with consumed trial approvals has no standing approval; commands create no ledger; the trial ledger is untouched', async () => {
  const A = source('alpha'), h = await realHome([A]); await trial(h, [A]);
  const trialLedger = bytes(h.ctx, APPROVALS_FILE), plan = bytes(h.ctx, PLAN_FILE);
  const st = await cli(['status', '--home', h.home]);
  assert.deepEqual(st.r.standing, { ledger: 'absent', approvals: [] });
  const l = await cli(['approvals', '--home', h.home]);
  assert.match(l.text, /No standing approvals: this home has no standing-approval ledger yet/);
  await cli(['eligibility', '--home', h.home]);
  assert.ok(!existsSync(join(h.home, STANDING_FILE)) && !existsSync(join(h.home, STANDING_MARKER)), 'no ledger was created');
  assert.deepEqual(bytes(h.ctx, APPROVALS_FILE), trialLedger); assert.deepEqual(bytes(h.ctx, PLAN_FILE), plan);
  // PR 1 wired nothing into collection. From PR 2 only the run entry (real-run.mjs) and the session's server read standing approvals; the refresh
  // core, the transport, the guard and the session starter still do not (the gates reach the refresh as callbacks).
  for (const f of ['real-session.mjs', 'refresh.mjs', 'real-transport.mjs', 'guard.mjs']) {
    const src = readFileSync(join(ROOT, 'src/personal/app', f), 'utf8');
    assert.ok(!/standing-ledger|standing-scope|trial-eligibility|standing-approvals/.test(src), `${f} does not use standing approvals`);
  }
  // and the standing modules import no transport, run entry or network code
  for (const f of ['standing-ledger.mjs', 'standing-scope.mjs', 'trial-eligibility.mjs']) {
    const src = readFileSync(join(ROOT, 'src/personal/app', f), 'utf8').replace(/^\/\/.*$/gm, '');
    assert.ok(!/real-run|real-transport|real-session|guardedFetch|node:https|node:http'|node:net|node:tls|fetch\(/.test(src), `${f} has no network path`);
  }
});

// ---- ledger integrity ----
test('SL-1 a malformed, inconsistent, ambiguous, foreign or missing ledger fails closed: every command refuses and nothing is written over it', async () => {
  const h = await grantedHome([source('alpha'), source('beta')]);
  const good = bytes(h.ctx, STANDING_FILE);
  const L = () => JSON.parse(good.toString());
  const variants = {
    'not JSON': ['{"kind":', 'ledger-unreadable'],
    'empty file': ['', 'ledger-unreadable'],
    'unknown field': [(() => { const v = L(); v.extra = 1; return v; })(), 'ledger-invalid'],
    'digest does not match its scope': [(() => { const v = L(); v.approvals[0].ceiling.scope.limits.minIntervalMinutes = 30; return v; })(), 'ledger-invalid'],
    'ceiling above its grant': [(() => { const v = L(); const r = v.approvals[0]; r.granted.scope.linkHosts = []; r.granted.digest = scopeDigest(r.granted.scope); return v; })(), 'ledger-invalid'],
    'two current approvals for one source': [(() => { const v = L(); v.approvals[1].sourceId = 'alpha'; v.approvals[1].granted.scope.source.id = 'alpha'; v.approvals[1].ceiling.scope.source.id = 'alpha'; v.approvals[1].granted.digest = scopeDigest(v.approvals[1].granted.scope); v.approvals[1].ceiling.digest = v.approvals[1].granted.digest; return v; })(), 'ledger-ambiguous'],
    'another home': [(() => { const v = L(); v.homeId = 'b'.repeat(24); return v; })(), 'ledger-for-another-home'],
    'bad state': [(() => { const v = L(); v.approvals[0].state = 'approved'; return v; })(), 'ledger-invalid'],
    'revision missing': [(() => { const v = L(); delete v.revision; return v; })(), 'ledger-invalid'],
  };
  for (const [label, [content, code]] of Object.entries(variants)) {
    const raw = typeof content === 'string' ? content : JSON.stringify(content);
    writeFileSync(join(h.home, STANDING_FILE), raw);
    for (const argv of [['approvals'], ['withdraw', '--source', 'alpha'], ['renew', '--source', 'alpha'], ['grant', '--source', 'beta']]) await assert.rejects(cli([argv[0], '--home', h.home, ...argv.slice(1)], { ask: async () => argv[2] }), refusal(code), `${label}: ${argv[0]}`);
    // a configuration change is refused too: the ceiling consequences could not be recorded
    await assert.rejects(cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, [source('alpha'), source('beta')], 'x.json'), '--replace']), refusal(code), `${label}: configure`);
    assert.equal(readFileSync(join(h.home, STANDING_FILE), 'utf8'), raw, `${label}: nothing written over it`);
    const st = await cli(['status', '--home', h.home]); assert.equal(st.r.standing.ledger, 'not usable'); assert.equal(st.r.standing.reason, code);
  }
  // absent with the marker: missing, not "never created"
  rmSync(join(h.home, STANDING_FILE));
  await assert.rejects(cli(['approvals', '--home', h.home]), refusal('ledger-missing'));
  await assert.rejects(cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' }), refusal('ledger-missing'));
  assert.ok(!existsSync(join(h.home, STANDING_FILE)), 'no new ledger was started over a missing one');
  writeFileSync(join(h.home, STANDING_FILE), good);
  assert.equal((await cli(['approvals', '--home', h.home])).r.rows.length, 2, 'restored, it works again');
});

test('SL-2 withdrawal, renewal and concurrent changes cannot overwrite each other; a held lock refuses; history is kept', async () => {
  const h = await grantedHome([source('alpha'), source('beta')]);
  // a withdrawal while a renewal confirmation is open: the renewal records nothing and is asked again; the withdrawal stands
  let n = 0;
  const r = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async () => { n++; if (n === 1) await withdrawStanding(h.ctx, 'alpha', { now: NOW }); return 'alpha'; } }).catch(e => e);
  assert.ok(r instanceof StandingRefused && r.code === 'nothing-to-renew', 'after the withdrawal there is nothing to renew');
  assert.equal(current(h.ctx, 'alpha').state, 'withdrawn');
  // two confirmations of the same preparation: exactly one records
  const p = prepareGrant(h.ctx, 'beta', { now: NOW, mode: 'renew' });
  const both = await Promise.allSettled([confirmGrant(h.ctx, p, 'beta', { now: NOW }), confirmGrant(h.ctx, p, 'beta', { now: NOW })]);
  assert.deepEqual(both.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  assert.ok(both.find(x => x.status === 'rejected').reason.code === 'approvals-changed-while-open');
  assert.equal(readLedger(h.ctx).ledger.approvals.filter(x => x.sourceId === 'beta').length, 2);
  // another process holding the standing lock: refused, nothing written
  const before = bytes(h.ctx, STANDING_FILE);
  writeFileSync(join(h.home, rel.lock + '.standing'), '');
  await assert.rejects(cli(['withdraw', '--home', h.home, '--source', 'beta']), e => e.code === 'locked');
  rmSync(join(h.home, rel.lock + '.standing'));
  assert.deepEqual(bytes(h.ctx, STANDING_FILE), before);
  // withdraw, then grant again: a new record; the old one kept as it was, linked
  await cli(['withdraw', '--home', h.home, '--source', 'beta']);
  await assert.rejects(cli(['withdraw', '--home', h.home, '--source', 'beta']), refusal('already-withdrawn'));
  await assert.rejects(cli(['renew', '--home', h.home, '--source', 'beta'], { ask: async () => 'beta' }), refusal('nothing-to-renew'));
  await cli(['grant', '--home', h.home, '--source', 'beta'], { ask: async () => 'beta' });
  const hist = readLedger(h.ctx).ledger.approvals.filter(x => x.sourceId === 'beta');
  assert.deepEqual(hist.map(x => x.state), ['active', 'withdrawn', 'active']);
  assert.equal(hist[1].withdrawnBy, 'command');
  await assert.rejects(cli(['grant', '--home', h.home, '--source', 'beta'], { ask: async () => 'beta' }), refusal('already-active'));
  // grants of alpha and beta (1, 2), withdraw alpha (3), renew beta (4), withdraw beta (5), grant beta (6): one revision per change, none for a refusal
  assert.equal(readLedger(h.ctx).ledger.revision, 6);
});

test('SL-3 the ledger and the eligibility record are content-free and bound to their home', async () => {
  const h = await grantedHome([source('alpha')]);
  const text = readFileSync(join(h.home, STANDING_FILE), 'utf8') + readFileSync(join(h.home, ELIGIBILITY_FILE), 'utf8');
  assert.ok(!/Fictional story/.test(text), 'no headline');
  const other = await realHome([source('alpha')]);
  mkdirSync(join(other.home, 'state'), { recursive: true });
  writeFileSync(join(other.home, STANDING_FILE), readFileSync(join(h.home, STANDING_FILE)));
  await assert.rejects(cli(['approvals', '--home', other.home]), refusal('ledger-for-another-home'));
  writeFileSync(join(other.home, ELIGIBILITY_FILE), readFileSync(join(h.home, ELIGIBILITY_FILE)));
  const ro = await cli(['eligibility', '--home', other.home]);
  assert.deepEqual(ro.r.eligibilityRecord, { error: 'eligibility-record-is-for-another-home' });
});

// ===================================================================================================================================
// Review of #64 at 5645530 (12 December 2026): A. complete scope disclosure; B. configuration and ledger consistency; C. legacy trial plans.
// Every value the scope binds, as text: each string and number must appear in what the person reads before confirming.
const leaves = (v, out = []) => { if (v === null || v === undefined || typeof v === 'boolean') return out; if (Array.isArray(v)) { v.forEach(x => leaves(x, out)); return out; } if (typeof v === 'object') { for (const x of Object.values(v)) leaves(x, out); return out; } if (String(v) !== '') out.push(String(v)); return out; };
const missingFrom = (scope, text) => [...new Set(leaves(scope))].filter(x => !text.includes(x));

test('SA-1c the confirmation discloses every bound value in readable words: reading-only terms, limits, evidence and clauses', async () => {
  // A RUSI-shaped reading-only source: read-display and fetch only.
  const A = source('alpha'); A.permissions.fetch.clause = 'RSS terms: any individual user may subscribe to the feeds in a reader.';
  const h = await grantedHome([A], { grant: [] });
  const p = prepareGrant(h.ctx, 'alpha', { now: NOW });
  assert.deepEqual(missingFrom(p.scope, p.text), [], 'every bound value is shown');
  for (const want of [/Not kept: reading only\. Stories are held in memory while the session is open and discarded when it closes\./, /Excerpts: none shown\./, /Analysis: none \(no categorisation, grouping or other analysis/,
    /Terms evidence: archived copy of https:\/\/alpha\.example\/terms, SHA-256 a{64}, retrieved and reviewed 2026-10-01/, /fetch \(retrieve the feed automatically\): confirmed; basis published-guidelines; reviewed 2026-10-01/,
    /clause: "RSS terms: any individual user may subscribe to the feeds in a reader\."/, /store \(keep stories on this computer\): pending/, /excerpt \(show excerpts\): pending/,
    /Item-level restrictions: none-declared \(basis: fictional review note: no item-level carve-out\)/, /Written permission: not-requested/, /sourceType: institution/]) assert.match(p.text, want);
  // keeping and excerpts, when they are permitted, show their limits
  editConfig(h.ctx, c => { const s = c.sources[0]; s.permissions.store = conf(); s.permissions.transient = conf(); s.permissions.excerpt = conf(); s.permissions.categorise = conf(); s.scope.maxRetentionDays = 7; s.scope.maxExcerptChars = 120; s.scope.analysisText = 'headline-summary'; });
  const q = prepareGrant(h.ctx, 'alpha', { now: NOW });
  assert.deepEqual(missingFrom(q.scope, q.text), []);
  assert.match(q.text, /Kept on this computer for at most 7 days, then removed\./); assert.match(q.text, /Excerpts: at most 120 characters\./); assert.match(q.text, /Analysis: categorise, reading the headline and summary/);
  // the grant still binds exactly the displayed snapshot
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  assert.ok(g.text.includes(q.text.split('\n').slice(2).join('\n').split('\nTrial eligibility')[0]), 'the grant printed this description');
  assert.equal(current(h.ctx, 'alpha').granted.digest, q.digest);
});

test('SA-1d a policy-required source shows each organisation, its profile, its rights and expiry, and each exclusion, without raw JSON', async () => {
  const A = source('alpha'); A.scope.itemRestrictions = { mode: 'policy-required', basis: 'fictional: the feed carries several organisations' };
  const h = await realHome([A]);
  atomicWrite(h.ctx, rel.itemPolicy, { version: 1, sources: { alpha: { requires: 'profile', organisation: { from: 'author', status: 'resolved', evidence: 'fictional: observed in the author field on 1 Dec 2026' }, profiles: [
    { id: 'dept-a', match: ['Department A'], action: 'allow', evidence: { ref: 'fictional-ref-a', reviewedAt: '2026-10-01' }, expires: '2027-06-30', rights: { fetch: 'confirmed', headline: 'confirmed', excerpt: 'confirmed' } },
    { id: 'dept-b', match: ['Department B', 'Dept B'], action: 'allow', evidence: { ref: 'fictional-ref-b', reviewedAt: '2026-10-02' }, rights: { fetch: 'confirmed', headline: 'confirmed', excerpt: 'pending' } },
    { id: 'dept-x', match: ['Department X'], action: 'exclude', reason: 'third-party material' }] } } });
  await trial(h, [A]); await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha']);
  const p = prepareGrant(h.ctx, 'alpha', { now: NOW });
  assert.deepEqual(missingFrom(p.scope, p.text), []);
  assert.match(p.text, /Item-level restrictions: policy-required \(basis: fictional: the feed carries several organisations\)/);
  assert.match(p.text, /Each item's organisation is read from the author field \(resolved; fictional: observed in the author field on 1 Dec 2026\)/);
  assert.match(p.text, /- "department a": allowed under profile dept-a; rights: retrieve \(fetch\) confirmed, headline \(headline\) confirmed, excerpt \(excerpt\) confirmed; until 2027-06-30; evidence fictional-ref-a, reviewed 2026-10-01/);
  assert.match(p.text, /- "department b", "dept b": allowed under profile dept-b; rights: retrieve \(fetch\) confirmed, headline \(headline\) confirmed, excerpt \(excerpt\) pending; no expiry; evidence fictional-ref-b, reviewed 2026-10-02/);
  assert.match(p.text, /- "department x": excluded under profile dept-x \(third-party material\)/);
  assert.match(p.text, /Any other organisation, or an item whose organisation is missing or unknown, is excluded/);
  assert.ok(!/[{}]/.test(p.text), 'no raw JSON');
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => 'alpha' });
  assert.ok(g.text.includes('- "department b", "dept b": allowed under profile dept-b; rights: retrieve (fetch) confirmed, headline (headline) confirmed, excerpt (excerpt) pending'));
  assert.equal(current(h.ctx, 'alpha').granted.digest, p.digest);
});

// ---- B: one lock and one commit order for the configuration, the identifier record and the ledger ----
// Hold the home's 'standing' lock until release(), as a grant confirmation, an evaluation or a configure in progress would.
function hold(ctx) { let release; const gate = new Promise(r => { release = r; }); let inside; const entered = new Promise(r => { inside = r; }); const during = []; const done = withLock(ctx, 'standing', async () => { inside(); await gate; for (const f of during) f(); }); return { entered, release, done, during }; }
const settle = () => new Promise(r => setImmediate(r));   // every pending promise step has run (no timer, no race)
const narrowRead = c => { c.sources[0].permissions['read-display'] = { ...c.sources[0].permissions['read-display'], withdrawnAt: '2026-12-11' }; };
function lowerByHand(ctx, id) { const { ledger } = readLedger(ctx); const r = ledger.approvals.find(x => x.sourceId === id && x.supersededBy === null); const sc = scopeNow(ctx, id); r.narrowings.push({ at: new Date(NOW).toISOString(), fromDigest: r.ceiling.digest, toDigest: scopeDigest(sc), changes: [] }); r.ceiling = { digest: scopeDigest(sc), scope: sc, loweredAt: new Date(NOW).toISOString() }; ledger.revision++; atomicWrite(ctx, STANDING_FILE, ledger); }

test('SB-1 an evaluation uses the files as they are once it holds the lock, never scopes read before (reproduced at 5645530: a spurious needs review)', async () => {
  const h = await grantedHome([source('alpha')]);
  const H = hold(h.ctx); await H.entered;
  const E = evaluateStanding(h.ctx, { now: NOW });               // asked for while another holder works
  editConfig(h.ctx, narrowRead); lowerByHand(h.ctx, 'alpha');      // the holder narrows the record and lowers the ceiling to match
  H.release(); await H.done; await E;
  const r = current(h.ctx, 'alpha');
  assert.equal(r.state, 'active', 'the configuration equals the ceiling'); assert.deepEqual(r.stateReasons, []);
});

test('SB-2 configure and identify write only while holding the standing lock (reproduced at 5645530: both wrote while another holder had it)', async () => {
  for (const kind of ['configure', 'identify']) {
    const h = await grantedHome([source('alpha')], { grant: [] });
    const file = kind === 'configure' ? rel.config : IDENTIFIER_RECORD, before = bytes(h.ctx, file);
    const c = readJson(h.ctx, rel.config, null); narrowRead(c);
    const argv = kind === 'configure' ? ['configure', '--home', h.home, '--file', proposalFile(h.dir, c.sources, 'n.json'), '--replace'] : ['identify', '--home', h.home, '--contact-route-monitored', 'no', '--contact-url', 'https://project-info.example.org/about'];
    // another process holds the lock: refused, nothing written
    writeFileSync(join(h.home, rel.lock + '.standing'), '');
    await assert.rejects(cli(argv), e => e.code === 'locked', kind);
    assert.deepEqual(bytes(h.ctx, file), before, `${kind}: nothing written`);
    rmSync(join(h.home, rel.lock + '.standing'));
    // an operation in this process holds it: the write waits until it is released
    const H = hold(h.ctx); await H.entered;
    const p = cli(argv); await settle();
    assert.deepEqual(bytes(h.ctx, file), before, `${kind}: not written while the lock is held`);
    H.release(); await H.done; await p;
    assert.notDeepEqual(bytes(h.ctx, file), before, `${kind}: written after`);
  }
});

test('SB-3 configure while a renewal confirmation is open: the renewal records nothing stale and asks again with the configured scope', async () => {
  const h = await grantedHome([source('alpha')]);
  let asks = 0, shown = [];
  const c = readJson(h.ctx, rel.config, null); c.sources[0].scope.minRefreshMinutes = 180;   // a narrowing that leaves the source grantable
  const r = await cli(['renew', '--home', h.home, '--source', 'alpha'], { ask: async q => { asks++; shown.push(q); if (asks === 1) await cli(['configure', '--home', h.home, '--file', proposalFile(h.dir, c.sources, 'n.json'), '--replace']); return 'alpha'; } });
  assert.equal(asks, 2); assert.equal(r.r.recorded, true);
  assert.match(r.text, /changed while this was open\. Nothing was recorded/);
  const rec = current(h.ctx, 'alpha');
  assert.equal(rec.granted.scope.limits.minIntervalMinutes, 180, 'the renewal recorded the configured (narrowed) scope');
  assert.equal(rec.granted.digest, scopeDigest(scopeNow(h.ctx, 'alpha')));
  const before = bytes(h.ctx, STANDING_FILE); await cli(['approvals', '--home', h.home]); assert.deepEqual(bytes(h.ctx, STANDING_FILE), before, 'ledger and configuration agree');
});

test('SB-4 two configures and an evaluation started together are committed one after another; the ledger ends consistent with the last configuration', async () => {
  const h = await grantedHome([source('alpha')]);
  const base = readJson(h.ctx, rel.config, null), narrow = JSON.parse(JSON.stringify(base)); narrowRead(narrow);
  const fa = proposalFile(h.dir, narrow.sources, 'a.json'), fb = proposalFile(h.dir, base.sources, 'b.json');
  const H = hold(h.ctx); await H.entered;
  const a = cli(['configure', '--home', h.home, '--file', fa, '--replace']), e = evaluateStanding(h.ctx, { now: NOW }), b = cli(['configure', '--home', h.home, '--file', fb, '--replace']);
  H.release(); await H.done; await Promise.all([a, e, b]);
  const rec = current(h.ctx, 'alpha');
  // a narrowed (ceiling lowered), then b restored the original: above the lowered ceiling, so it needs review; nothing was lost or skipped
  assert.equal(rec.state, 'needs-review'); assert.equal(rec.narrowings.length, 1); assert.ok(rec.stateReasons.some(x => x.path === 'purposes.read-display'));
  assert.deepEqual(readJson(h.ctx, rel.config, null).sources[0].permissions['read-display'].withdrawnAt, undefined, 'the configuration written last is b');
  const before = bytes(h.ctx, STANDING_FILE); await evaluateStanding(h.ctx, { now: NOW }); assert.deepEqual(bytes(h.ctx, STANDING_FILE), before);
});

test('SB-5 identify while a grant confirmation is open, for a source whose requirement uses the contact URL: asked again with the new contact', async () => {
  const A = source('alpha', { requirement: 'contact-url' });
  const h = await realHome([A], { identify: ['--contact-route-monitored', 'no', '--contact-url', 'https://project-info.example.org/about'] });
  await trial(h, [A]); await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha']);
  let asks = 0;
  const g = await cli(['grant', '--home', h.home, '--source', 'alpha'], { ask: async () => { asks++; if (asks === 1) await cli(['identify', '--home', h.home, '--contact-route-monitored', 'no', '--contact-url', 'https://other-info.example.org/about']); return 'alpha'; } });
  assert.equal(asks, 2); assert.match(g.text, /contact https:\/\/other-info\.example\.org\/about/);
  assert.equal(current(h.ctx, 'alpha').granted.scope.identification.contactUrl, 'https://other-info.example.org/about');
});

test('SB-6 an interrupted change: before the write nothing changes but the state before it is recorded; after the write the next evaluation classifies it, and no narrowing is lost', async () => {
  // 1. interrupted before the write: a lapse by date already on disk is recorded; the configuration is untouched
  const A = source('alpha'); A.permissions.fetch.expiresAt = '2026-12-31';
  const h = await grantedHome([A]);
  const cfgBefore = bytes(h.ctx, rel.config), later = Date.UTC(2027, 0, 2);
  await assert.rejects(commitHomeChange(h.ctx, { now: later, write: () => { throw new Error('interrupted before the write'); } }), /interrupted before the write/);
  assert.deepEqual(bytes(h.ctx, rel.config), cfgBefore);
  assert.equal(current(h.ctx, 'alpha').ceiling.scope.purposes.fetch.effective, false, 'the lapse was recorded first'); assert.equal(current(h.ctx, 'alpha').state, 'active');
  // 2. interrupted after the write of a narrowing (reproduced at 5645530 as the reverse order: a spurious needs review)
  const g = await grantedHome([source('beta')]);
  const n = readJson(g.ctx, rel.config, null); narrowRead(n);
  await assert.rejects(commitHomeChange(g.ctx, { now: NOW, write: () => { atomicWrite(g.ctx, rel.config, n); throw new Error('interrupted after the write'); } }), /after the write/);
  assert.equal(current(g.ctx, 'beta').ceiling.scope.purposes['read-display'].effective, true, 'the ledger still reflects the state before the change');
  await cli(['approvals', '--home', g.home]);
  assert.equal(current(g.ctx, 'beta').state, 'active'); assert.equal(current(g.ctx, 'beta').ceiling.scope.purposes['read-display'].effective, false, 'the next evaluation lowered the ceiling');
  // 3. the same interruption, then a restoration through configure: the narrowing on disk is recorded before the restoring write, so it needs review
  const k = await grantedHome([source('gamma')]);
  const kn = readJson(k.ctx, rel.config, null), kr = JSON.parse(JSON.stringify(kn)); narrowRead(kn);
  await assert.rejects(commitHomeChange(k.ctx, { now: NOW, write: () => { atomicWrite(k.ctx, rel.config, kn); throw new Error('interrupted after the write'); } }));
  await cli(['configure', '--home', k.home, '--file', proposalFile(k.dir, kr.sources, 'restore.json'), '--replace']);
  assert.equal(current(k.ctx, 'gamma').state, 'needs-review', 'the withdrawal was not lost'); assert.equal(current(k.ctx, 'gamma').narrowings.length, 1);
  // a ledger that cannot be read refuses the change before anything is written
  writeFileSync(join(k.home, STANDING_FILE), '{');
  let wrote = false;
  await assert.rejects(commitHomeChange(k.ctx, { now: NOW, write: () => { wrote = true; } }), refusal('ledger-unreadable'));
  assert.equal(wrote, false);
});

// ---- C: a legacy trial plan is kept under its hash before it is replaced ----
test('SC-1 upgraded home: a legacy successful trial with no kept copy and no recorded eligibility stays verifiable after a different plan is prepared (reproduced at 5645530: lost)', async () => {
  const A = source('alpha'), h = await realHome([A]); const t = await trial(h, [A]);
  rmSync(join(h.home, PLAN_HISTORY_DIR), { recursive: true });   // the state of a home whose trial ran before PR 1
  const ledgerBytes = bytes(h.ctx, APPROVALS_FILE), runName = readdirSync(join(h.home, 'state/runs'))[0], runBytes = bytes(h.ctx, `state/runs/${runName}`);
  editConfig(h.ctx, c => { c.sources.push(source('beta')); });
  const p = await cli(['plan', '--home', h.home, '--file', proposalFile(h.dir, [source('beta')], 'b.json')], { now: NOW + DAY });
  assert.notEqual(p.r.hash, t.hash);
  assert.ok(existsSync(join(h.home, PLAN_HISTORY_DIR, `${t.hash}.json`)), 'the legacy plan was kept under its hash first');
  const ev = findTrialEvidence(h.ctx, 'alpha', A.scope.feedUrls[0]);
  assert.equal(ev.found.length, 1); assert.equal(ev.found[0].planHash, t.hash);
  assert.deepEqual(bytes(h.ctx, APPROVALS_FILE).length, readFileSync(join(h.home, APPROVALS_FILE)).length);
  assert.deepEqual(bytes(h.ctx, `state/runs/${runName}`), runBytes, 'the run record is unchanged');
  const L0 = JSON.parse(ledgerBytes), L1 = readJson(h.ctx, APPROVALS_FILE, null); assert.deepEqual(L1.used, L0.used, 'the trial approval stays consumed, and nothing else was used'); assert.ok(Object.keys(L0.approvals).every(k => JSON.stringify(L1.approvals[k]) === JSON.stringify(L0.approvals[k])), 'earlier approvals unchanged');
  assert.ok(!existsSync(join(h.home, STANDING_FILE)) && !existsSync(join(h.home, ELIGIBILITY_FILE)), 'no standing approval or eligibility was created');
  // it can still be recorded afterwards, from the kept copy alone
  assert.equal((await cli(['eligibility', '--home', h.home, '--record', '--source', 'alpha'])).r.entry.planHash, t.hash);
});

test('SC-2 a conflicting or failed copy, or an unreadable current plan, stops the plan command before trial-plan.json is replaced', async () => {
  const setup = async () => { const A = source('alpha'), h = await realHome([A]); const t = await trial(h, [A]); rmSync(join(h.home, PLAN_HISTORY_DIR), { recursive: true }); editConfig(h.ctx, c => { c.sources.push(source('beta')); }); return { h, t, file: proposalFile(h.dir, [source('beta')], 'b.json') }; };
  const attempt = (x) => cli(['plan', '--home', x.h.home, '--file', x.file], { now: NOW + DAY });
  // a conflicting copy already at the legacy plan's hash
  const a = await setup(), aPlan = bytes(a.h.ctx, PLAN_FILE);
  mkdirSync(join(a.h.home, PLAN_HISTORY_DIR)); writeFileSync(join(a.h.home, PLAN_HISTORY_DIR, `${a.t.hash}.json`), JSON.stringify({ plan: { tampered: true } }));
  await assert.rejects(attempt(a), e => e.code === 'plan-copy-conflict');
  assert.deepEqual(bytes(a.h.ctx, PLAN_FILE), aPlan);
  // a copy that cannot be written (the folder's name is taken by a file)
  const b = await setup(), bPlan = bytes(b.h.ctx, PLAN_FILE);
  writeFileSync(join(b.h.home, PLAN_HISTORY_DIR), 'not a folder');
  await assert.rejects(attempt(b), e => e.code === 'plan-copy-not-kept');
  assert.deepEqual(bytes(b.h.ctx, PLAN_FILE), bPlan);
  // a current plan file that cannot be read as a plan is left for the owner, never replaced
  const c = await setup(); writeFileSync(join(c.h.home, PLAN_FILE), '{"plan": ');
  await assert.rejects(attempt(c), e => e.code === 'current-trial-plan-unreadable');
  assert.equal(readFileSync(join(c.h.home, PLAN_FILE), 'utf8'), '{"plan": ');
});

