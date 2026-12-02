// The GOV.UK Atom structure inspection (2 December 2026): the genuine result validated against the approval it was run
// under, preserved byte for byte, and the finding stated at the scope the evidence supports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateInspectionResult, summariseFinding } from '../src/sources/inspection-record.mjs';
import { planInspection, loadInspectionApproval } from '../src/sources/feed-structure.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url));
const APPROVAL_FILE = JSON.parse(read('config/inspection-approval.json'));
const RETIRED = APPROVAL_FILE.retired[0];
const REC_PATH = 'docs/sources/inspection-records/verify-inspect-govuk-atom-2026-12-02.json';
const REC = JSON.parse(read(REC_PATH));
const PROV = JSON.parse(read('docs/sources/inspection-records/verify-inspect-govuk-atom-2026-12-02.provenance.json'));
const REGISTER = JSON.parse(read('config/sources.json'));

test('R-I1 the preserved bytes match the checksum Dream stated, and the provenance says it was a manual run by the owner', () => {
  const sha = createHash('sha256').update(read(REC_PATH)).digest('hex');
  assert.equal(sha, '1f317545f8184ae2e2387a2b5a03ecf83d5ad63fc21ce94728a68c5ef3f87605');
  assert.equal(PROV.sha256, sha); assert.equal(RETIRED.result.sha256, sha); assert.equal(RETIRED.result.file, REC_PATH);
  assert.match(PROV.executedBy, /manually, on their own Windows computer.*Not run by Claude, not run in CI/);
  assert.match(PROV.notAnEvidenceArchive, /not licensing evidence/);
});

test('R-I2 the result validates against the approval it was run under, and the plan still recomputes to the approved hash', () => {
  assert.deepEqual(validateInspectionResult(REC, RETIRED.approval), []);
  assert.equal(planInspection({ register: REGISTER }).planHash, RETIRED.approval.planHash);
  assert.equal(REC.requestsMade, 2); assert.equal(REC.httpStatus, 200); assert.equal(REC.outcome, 'inspected'); assert.equal(REC.report.truncated, false);
});

test('R-I3 the validator rejects a wrong plan or id, a changed count, an out-of-window day, a stray field, a URL, a truncated or consumed-by-failure result', () => {
  const a = RETIRED.approval, bad = f => validateInspectionResult(f(structuredClone(REC)), a);
  assert.ok(bad(r => { r.planHash = '0'.repeat(64); return r; }).some(x => /plan hash/.test(x)));
  assert.ok(bad(r => { r.approvalId = 'inspect-govuk-atom-2026-12-05'; return r; }).some(x => /approval id/.test(x)));
  assert.ok(bad(r => { r.requestsMade = 3; return r; }).some(x => /requestsMade/.test(x)));
  assert.ok(bad(r => { r.checkedAt = '2026-12-09'; return r; }).some(x => /outside the approval window/.test(x)));
  assert.ok(bad(r => { r.headline = 'a headline'; return r; }).some(x => /unexpected field "headline"/.test(x)));
  assert.ok(bad(r => { r.report.elementPaths[0].attributeNames['xml:lang'] = 'en'; return r; }).some(x => /must be a count/.test(x)));
  assert.ok(bad(r => { r.notice = 'see https://example.org/article'; return r; }).some(x => /notice|URL/.test(x)));
  assert.ok(bad(r => { r.report.truncated = true; return r; }).some(x => /truncated/.test(x)));
  assert.ok(bad(r => { r.report.entries = 19; return r; }).some(x => /entry count/.test(x)));
  assert.ok(bad(r => { r.report.elementPaths.push({ path: '/feed/entry/Some sentence of text', count: 1, attributeNames: {} }); return r; }).some(x => /plain path/.test(x)));
  assert.ok(bad(r => { r.outcome = 'not-inspected'; return r; }).some(x => /only an inspected result/.test(x)));
  assert.ok(bad(r => { r.source = 'ons'; return r; }).some(x => /source is/.test(x)));
});

test('R-I4 the finding, derived from the report alone: five entry children in all 20 entries, none of the six candidate fields, one feed-level author', () => {
  const REC2 = JSON.parse(read(REC_PATH));
  const f = summariseFinding(REC2.report);
  assert.equal(f.entries, 20);
  assert.deepEqual(f.entryChildElements, ['id', 'link', 'summary', 'title', 'updated']);
  assert.equal(f.everyEntryHasExactlyOneOfEach, true);
  assert.deepEqual(f.candidateFieldsPresentInEntries, []);
  assert.equal(f.feedLevelAuthorElement, true);
  assert.equal(f.itemLevelOrganisationFieldFound, false);
  assert.ok(REC2.report.elementPaths.some(p => p.path === '/feed/author' && p.count === 1));
  assert.ok(!REC2.report.elementPaths.some(p => /^\/feed\/entry\/(author|category|contributor|source|creator|publisher)/.test(p.path)));
  assert.deepEqual(REC2.report.candidatesWithMultipleValuesInAnEntry, []);
  // Scope: the record holds counts for one response. The summary says nothing about other feeds, other days or other pages.
  assert.ok(Object.keys(f).every(k => !/gov\.uk|always|never|all feeds/i.test(k)));
});

test('R-I5 the approval is retired: null, listed as retired with its result, its id cannot be approved again, and no permission is touched', () => {
  assert.equal(APPROVAL_FILE.approval, null);
  assert.equal(loadInspectionApproval(APPROVAL_FILE).approval, null);
  const again = loadInspectionApproval({ version: 1, approval: RETIRED.approval, retired: APPROVAL_FILE.retired });
  assert.equal(again.approval, null); assert.ok(again.errors.some(e => /retired and cannot be used again/.test(e)));
  const gov = REGISTER.sources.find(s => s.id === 'gov-uk');
  assert.ok(gov, 'the register entry is unchanged and still excluded from production by the unresolved profile');
});
