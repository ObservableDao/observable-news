// The real home's command line (cli-real.mjs), offline, on temporary homes: every step up to an approved plan, and the refusals. No request is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, PLAN_FILE } from '../src/personal/app/cli-real.mjs';
import { openHome, readJson, PREVIEW_PACK, rel } from '../src/personal/app/home.mjs';
import { IDENTIFIER_RECORD } from '../src/personal/app/operator-id.mjs';
import { APPROVALS_FILE } from '../src/personal/app/run-plan.mjs';
import { installNetworkGuard } from '../src/personal/app/guard.mjs';

installNetworkGuard();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
// A fictional file in the shape of docs/sources/proposed-inactive/personal-rusi-real-configuration.json.
function proposal(dir, { identification = true } = {}) {
  const c = JSON.parse(readFileSync(PREVIEW_PACK, 'utf8')); c.fictional = false; c.homeId = 'a'.repeat(24); delete c.publicRecords;
  c.sources = c.sources.filter(s => s.id === 'sample-reading-only');
  for (const x of c.sources) { for (const k of ['fictional', 'items', 'case', 'sharedWithPublic', 'reusePublicEvidence']) delete x[k]; x.evidence = { termsArchive: { status: 'archived', sha256: 'a'.repeat(64), url: 'https://terms.example/x', retrievedAt: '2026-10-01' } }; x.scope.itemRestrictions = { mode: 'none-declared', basis: 'fictional review note' }; x.scope.minRefreshMinutes = 60; if (!identification) delete x.scope.identification; }
  const plan = { version: 1, homeId: 'placeholder', createdAt: 'x', expiresAt: 'x', sources: [{ sourceId: 'sample-reading-only', feedUrl: c.sources[0].scope.feedUrls[0], minIntervalMinutes: 60 }], limits: { maxBytes: 2097152, timeoutMs: 20000, maxRedirects: 0, maxRequests: 2, defaultBackoffMinutes: 60, globalMinSpacingMs: 2000, originBatchMinutes: 60 } };
  const f = join(dir, identification ? 'proposal.json' : 'proposal-unresolved.json'); writeFileSync(f, JSON.stringify({ product: 'personal', kind: 'proposed-inactive-real-configuration', version: 1, configuration: c, firstRunPlan: plan })); return f;
}
const run = async (argv, o = {}) => { const lines = []; const r = await main(argv, { env: {}, out: s => lines.push(s), now: () => NOW, harness: true, ...o }); return { r, text: lines.join('\n') }; };

test('CR-1 init creates an empty real home outside the repository and refuses unsafe places; nothing else is recorded', async () => {
  await assert.rejects(run(['init', '--home', join(ROOT, 'personal-home-in-repo')]), /home-inside-repository/);
  const home = join(mkdtempSync(join(tmpdir(), 'obs-cli-real-')), 'personal');
  const { r, text } = await run(['init', '--home', home]);
  const ctx = openHome(home); assert.equal(ctx.fictionalPreview, false); assert.equal(r.homeId, ctx.homeId);
  assert.ok(!existsSync(join(home, rel.config)) && !existsSync(join(home, IDENTIFIER_RECORD)) && !existsSync(join(home, PLAN_FILE)), 'no configuration, identifier or plan');
  assert.match(text, /Nothing has been requested/);
  await assert.rejects(run(['init', '--home', home]), /home-already-initialised/);
});

test('CR-2 configure, identify, plan and approve: every step checked, a typed hash required, and nothing requested', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'obs-cli-real-')), home = join(dir, 'personal'); await run(['init', '--home', home]);
  await assert.rejects(run(['configure', '--home', home, '--file', proposal(dir, { identification: false })]), /identification requirement is unresolved/);
  const file = proposal(dir);
  await assert.rejects(run(['plan', '--home', home, '--file', file]), /Record the configuration first/);
  const conf = await run(['configure', '--home', home, '--file', file]); assert.deepEqual(conf.r.sources, ['sample-reading-only']);
  const ctx = openHome(home); assert.equal(readJson(ctx, rel.config, null).homeId, ctx.homeId, 'bound to this home'); assert.equal(readJson(ctx, rel.user, null).subscriptions['sample-reading-only'], true);
  await assert.rejects(run(['configure', '--home', home, '--file', file]), /already has a configuration/);
  await assert.rejects(run(['identify', '--home', home]), /State truthfully whether the contact route is monitored/);
  const id = await run(['identify', '--home', home, '--contact-route-monitored', 'no']);
  assert.equal(readJson(ctx, IDENTIFIER_RECORD, null).contactRouteMonitored, false); assert.match(id.text, new RegExp(`sample-reading-only \\(product-only\\): ObservablePersonal/${version.replace(/\./g, '\\.')}$`, 'm'));
  await assert.rejects(run(['plan', '--home', home, '--file', file, '--hours', '500']), /from 1 to 168/);
  const p = await run(['plan', '--home', home, '--file', file]); assert.match(p.text, /Plan hash:\n[0-9a-f]{64}/); assert.match(p.text, /Nothing is approved/);
  assert.equal(p.r.plan.homeId, ctx.homeId);
  await assert.rejects(run(['approve', '--home', home, '--hash', 'f'.repeat(64)]), /typed-hash-does-not-match/);
  assert.equal(Object.keys(readJson(ctx, APPROVALS_FILE, { approvals: {} }).approvals).length, 0, 'a wrong hash records nothing');
  const a = await run(['approve', '--home', home, '--hash', p.r.hash]); assert.match(a.text, /for one run/);
  const st = await run(['status', '--home', home]); assert.equal(st.r.approval, 'approved and unused'); assert.equal(st.r.identifier.active, true); assert.equal(st.r.identifier.contactRouteMonitored, false); assert.equal(st.r.lastSuccessfulRefresh, null);
});

test('CR-3 the command line offers no way round a safeguard: a preview home is refused, and it imports neither the run entry nor a transport', async () => {
  const { initPreviewHome } = await import('../src/personal/app/home.mjs');
  const prev = initPreviewHome(join(mkdtempSync(join(tmpdir(), 'obs-cli-real-prev-')), 'home'), { harness: true });
  await assert.rejects(run(['status', '--home', prev.home]), /fictional preview home/);
  const src = readFileSync(join(ROOT, 'src/personal/app/cli-real.mjs'), 'utf8');
  assert.ok(!/real-run\.mjs|runApprovedRefresh|__execute|createTransportCore|createProductionTransport|previewTransport|fetchImpl|guardedFetch/.test(src.replace(/^\/\/.*$/gm, '')), 'no run entry, transport or fetch function');
  for (const bad of ['--transport', '--now', '--fetch']) { const { text } = await run(['help', bad, 'x']); assert.match(text, /Commands:/); }
});
