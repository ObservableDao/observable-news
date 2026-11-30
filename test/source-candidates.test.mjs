// Desk-research candidates must never carry rights, collide with the register, or record any outreach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const C = read('../config/source-candidates.json'), REG = read('../config/sources.json'), TAX = read('../config/taxonomy.json');
const launch = new Set(TAX.sections.map(s => s.launch).filter(Boolean));

test('C1 candidate ids are unique and none is already a register source', () => {
  const ids = C.candidates.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const reg = new Set(REG.sources.map(s => s.id));
  for (const id of ids) assert.ok(!reg.has(id), `${id} is already registered`);
});

test('C2 a candidate carries no rights, licence or permission field', () => {
  for (const c of C.candidates) for (const k of ['rights', 'licence', 'evidence_rights', 'permission', 'writtenPermission', 'confirmed'])
    assert.ok(!(k in c), `${c.id} has ${k}`);
});

test('C3 every status is in the stated vocabulary, and none claims a confirmed right', () => {
  const vocab = new Set(Object.keys(C.statusVocabulary));
  for (const c of C.candidates) {
    assert.ok(vocab.has(c.status), `${c.id}: ${c.status}`);
    assert.ok(!/confirmed|permitted|licensed-for/i.test(c.status), c.id);
  }
});

test('C4 a candidate stage never sets a rights-confirmed or permitted flag', () => {
  for (const c of C.candidates) {
    assert.equal(c.stage.candidate, true, c.id);
    for (const k of Object.keys(c.stage)) assert.ok(!/right|permit|evaluat|summar/i.test(k), `${c.id}: ${k}`);
  }
});

test('C5 the public candidates file records no outreach at all', () => {
  for (const c of C.candidates) assert.ok(!('outreach' in c), `${c.id} carries an outreach field`);
  assert.ok(!/outreach/i.test(Object.keys(C.statusVocabulary).join(' ')));
});

test('C6 every candidate cites at least one https evidence URL with a finding', () => {
  for (const c of C.candidates) {
    assert.ok(c.evidence.length >= 1, c.id);
    for (const e of c.evidence) { assert.match(e.url, /^https:\/\//, c.id); assert.ok(e.finding && e.finding.length > 20, c.id); }
  }
});

test('C7 sections are real launch sections', () => {
  for (const c of C.candidates) for (const s of c.sections) assert.ok(launch.has(s), `${c.id}: ${s}`);
});

test('C8 the empty defence and aerospace section has candidates', () => {
  assert.ok(C.candidates.filter(c => c.sections.includes('defence-aerospace')).length >= 3);
});

test('C9 an explicit prohibition or restrictive notice is never marked as having terms to archive', () => {
  for (const c of C.candidates) if (/may not copy|bar|prohibit/i.test(c.evidence.map(e => e.finding).join(' ')) && c.status === 'terms-found-needs-archive')
    assert.fail(`${c.id} cites a prohibition but is marked terms-found-needs-archive`);
});

test('C10 each candidate states a blocker or next step so none looks ready by omission', () => {
  for (const c of C.candidates) { assert.ok(Array.isArray(c.blockers) && c.blockers.length >= 1, c.id); assert.ok(c.next && c.next.length > 10, c.id); }
});

test('C11 the public repo holds only the generic permission template: no publisher names, no addresses, an unsent banner', () => {
  assert.ok(!existsSync(new URL('../docs/sources/OUTREACH-DRAFTS.md', import.meta.url)), 'publisher-specific drafts belong in the private desk repo');
  const t = readFileSync(new URL('../docs/sources/PERMISSION-REQUEST-TEMPLATE.md', import.meta.url), 'utf8');
  assert.match(t.slice(0, 400), /TEMPLATE ONLY\. Nothing has been sent/);
  assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(t), 'no email addresses');
  const names = [...C.candidates.map(c => c.name), ...REG.sources.map(s => s.name)].filter(Boolean);
  for (const n of names) assert.ok(!t.includes(n), `the template names ${n}`);
});

test('C12 no register right rests on the MOD News / Editorial Licence, and the MOD analysis exists', () => {
  for (const s of REG.sources) for (const [k, r] of Object.entries(s.rights)) assert.ok(!/news\s*\/\s*editorial/i.test(r.clause || ''), `${s.id}.${k}`);
  const t = readFileSync(new URL('../docs/sources/MOD-LICENCE-ANALYSIS.md', import.meta.url), 'utf8');
  assert.match(t, /Attribution is a condition, not a permission/);
  assert.match(t, /Unknown fails closed/);
  assert.match(t, /narrow only/i);
  assert.match(t, /`exclude`/, 'the exclusion profile is named as an alternative to headline-only');
  const mod = C.candidates.find(c => c.id === 'mod-news');
  assert.equal(mod.ownerGroup, 'hm-government', 'same owner as gov-uk, never a second organisation');
});
