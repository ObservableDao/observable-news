// The first verification run's result: genuine file validated against the approval it was run under, preserved as a
// metadata-only record with provenance, and its approval retired for good.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateVerificationResult } from '../src/sources/verify-record.mjs';
import { loadApproval } from '../src/sources/verify.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url));
const APPROVAL_FILE = JSON.parse(read('config/verification-approval.json'));
const RETIRED = APPROVAL_FILE.retired[0];
const REC_PATH = 'docs/sources/verification-records/verify-2026-12-01-first-run.json';
const REC = JSON.parse(read(REC_PATH));
const PROV = JSON.parse(read('docs/sources/verification-records/verify-2026-12-01-first-run.provenance.json'));

test('R-V1 the preserved bytes match the checksum Dream stated, and the provenance says it was a manual run by the owner', () => {
  const sha = createHash('sha256').update(read(REC_PATH)).digest('hex');
  assert.equal(sha, 'ed0cbca389a4098d64a13d7c5a084d9e81a8e730efaf160e6dad7879be6af396');
  assert.equal(PROV.sha256, sha); assert.equal(RETIRED.result.sha256, sha);
  assert.match(PROV.executedBy, /manually, on their own Windows computer.*Not run by Claude, not run in CI/);
  assert.match(PROV.nodeVersion, /v24\.13\.1/);
});

test('R-V2 the result validates against the approved plan: hash, id, window, 23 requests, ids and order, no gate refusals', () => {
  assert.deepEqual(validateVerificationResult(REC, RETIRED.approval), []);
  assert.equal(REC.requestsMade, 23); assert.equal(REC.gateRefusals, 0); assert.equal(REC.feeds.length, 6); assert.equal(REC.pages.length, 10);
});

test('R-V3 the validator rejects a wrong plan, a stray field, a URL or text in the record, a count mismatch, and a misclassified feed', () => {
  const a = RETIRED.approval, bad = f => validateVerificationResult(f(structuredClone(REC)), a);
  assert.ok(bad(r => { r.planHash = '0'.repeat(64); return r; }).some(x => /plan hash/.test(x)));
  assert.ok(bad(r => { r.requestsMade = 22; return r; }).some(x => /requestsMade/.test(x)));
  assert.ok(bad(r => { r.feeds[0].title = 'a headline'; return r; }).some(x => /unexpected field "title"/.test(x)));
  assert.ok(bad(r => { r.feeds[0].proposed.note = 'see https://x.example/article'; return r; }).some(x => /holds a URL/.test(x)));
  assert.ok(bad(r => { r.feeds[0].proposed.status = 'stale'; return r; }).some(x => /stale without the evidence/.test(x)));
  assert.ok(bad(r => { r.checkedAt = '2026-12-09'; return r; }).some(x => /outside the approval window/.test(x)));
  assert.ok(bad(r => { r.pages[0].evidence = 'archive'; return r; }).some(x => /evidence "none"/.test(x)));
  assert.ok(bad(r => { r.pages.reverse(); return r; }).some(x => /page ids differ/.test(x)));
});

test('R-V4 the recorded facts: Liberty Investigates is verified stale; five feeds active; four pages have no compatible baseline; no permission effect', () => {
  const by = id => REC.feeds.find(f => f.id === id);
  assert.equal(by('liberty-investigates').proposed.status, 'stale'); assert.equal(by('liberty-investigates').proposed.newestItemAt, '2020-01-21');
  assert.deepEqual(REC.feeds.filter(f => f.proposed.status === 'active').map(f => f.id), ['global-voices', 'mongabay', 'gov-uk', 'ons', 'nasa']);
  assert.deepEqual(REC.pages.filter(p => p.comparison.state === 'incompatible').map(p => p.id), ['national-archives-ogl-v3', 'mod-copyright-licensing-info', 'mod-news-editorial-licence', 'gov-uk-terms-conditions']);
  assert.deepEqual(REC.pages.filter(p => p.comparison.state === 'text-changed').map(p => p.id), ['global-voices-terms', 'nasa-terms']);
  assert.ok(REC.pages.every(p => /^none:/.test(p.comparison.effect) && p.evidence === 'none'));
});

test('R-V5 the approval is retired: null, listed as retired with its result, and its id cannot be approved again', () => {
  assert.equal(APPROVAL_FILE.approval, null);
  assert.equal(loadApproval(APPROVAL_FILE).approval, null);
  const again = loadApproval({ version: 1, approval: RETIRED.approval, retired: APPROVAL_FILE.retired });
  assert.equal(again.approval, null); assert.ok(again.errors.some(e => /retired and cannot be used again/.test(e)));
  assert.ok(loadApproval({ version: 1, approval: { ...RETIRED.approval, id: 'verify-2026-12-05-second-run' }, retired: APPROVAL_FILE.retired }).errors.every(e => !/retired/.test(e)));
});
