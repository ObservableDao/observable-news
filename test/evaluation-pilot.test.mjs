// The fictional feasibility pilot: material is complete, invented, labelled by a hidden key, and scorable offline.
// Also the scorer's strictness: malformed input is rejected, incomplete labelling is never presented as complete,
// and the command line works with and without --minutes, from any folder, on Windows and Linux paths.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCsv, score, readLabels, decodeUtf8, isEntryPoint, parseCli, InputError, run } from '../scripts/eval-pilot-score.mjs';

const dir = new URL('../docs/evaluation/pilot/', import.meta.url);
const pack = new URL('labeller-pack/', dir);
const SCRIPT = fileURLToPath(new URL('../scripts/eval-pilot-score.mjs', import.meta.url));
const KEY_PATH = fileURLToPath(new URL('answer-key/key.json', dir));
const text = u => decodeUtf8(readFileSync(u), String(u));
const items = parseCsv(text(new URL('labelling-sheet.csv', pack)));
const key = JSON.parse(readFileSync(KEY_PATH, 'utf8'));

// A labeller who agrees with the key: excluded reports carry the reserved words, the designed low-confidence ones say low.
const perfect = () => items.map(i => {
  const k = key.reports[i.id], ex = k.confidence === 'excluded';
  return { id: i.id, event: k.event, confidence: ex ? '' : k.confidence === 'low' ? 'low' : 'high', note: '' };
});
const toCsv = rows => 'id,event,confidence,note\r\n' + rows.map(r => [r.id, r.event, r.confidence, r.note].join(',')).join('\r\n') + '\r\n';
const scratch = () => mkdtempSync(join(tmpdir(), 'pilot test '));   // a folder name with a space, like a real Windows path
const cli = (args, opts = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', ...opts });
const problems = fn => { try { fn(); } catch (e) { assert.ok(e instanceof InputError, String(e)); return e.problems; } assert.fail('expected the input to be rejected'); };

test('PL1 the pilot is small: under 60 reports, 20 to 30 events, in time order', () => {
  assert.ok(items.length >= 40 && items.length < 60, String(items.length));
  const events = new Set(Object.values(key.reports).map(r => r.event));
  assert.ok(events.size >= 20 && events.size <= 30, String(events.size));
  const times = items.map(i => i.time);
  assert.deepEqual(times, [...times].sort());
});

test('PL2 the labeller pack and the key cover the same reports, and the pack carries no answer', () => {
  assert.deepEqual(items.map(i => i.id).sort(), Object.keys(key.reports).sort());
  assert.deepEqual(Object.keys(items[0]), ['id', 'time', 'outlet', 'headline', 'summary', 'event', 'confidence', 'note']);
  assert.ok(items.every(t => t.event === '' && t.confidence === '' && t.note === ''), 'the sheet is blank');
  assert.deepEqual(readdirSync(pack).sort(), ['LABELLING-GUIDE.md', 'README-FOR-LABELLER.md', 'labelling-sheet.csv']);
  const all = readdirSync(pack).map(f => text(new URL(f, pack))).join('\n');
  for (const r of Object.values(key.reports)) if (r.event.includes('-')) assert.ok(!all.includes(r.event), `pack mentions the key's event ${r.event}`);
  assert.ok(!/answer-key|key\.json|conflicting-figures/.test(all), 'pack points at the key or its tags');
});

test('PL2b the pack copy of the guide is the real guide, so it cannot drift', () => {
  assert.equal(text(new URL('labeller-pack/LABELLING-GUIDE.md', dir)), text(new URL('../LABELLING-GUIDE.md', dir)));
});

test('PL3 the key is marked fictional and the material has the case types the guide needs', () => {
  assert.equal(key.fictional, true);
  assert.match(key.note, /invented/);
  const tags = new Set(Object.values(key.reports).flatMap(r => r.tags));
  for (const t of ['roundup', 'evergreen', 'syndicated', 'preview', 'developing', 'conflicting-figures']) assert.ok(tags.has(t), t);
  const fams = new Map();
  for (const r of Object.values(key.reports)) if (r.family) fams.set(r.family, new Set([...(fams.get(r.family) || []), r.event]));
  assert.ok([...fams.values()].filter(s => s.size >= 2).length >= 6, 'at least six look-alike families, each with 2+ events');
  assert.ok(Object.values(key.reports).some(r => r.confidence === 'low'), 'at least one designed ambiguity');
});

test('PL4 the material is original: no real-person or real-outlet names', () => {
  const t = items.map(i => `${i.outlet} ${i.headline} ${i.summary}`).join(' ');
  for (const real of ['BBC', 'Guardian', 'Reuters', 'Sky News', 'Telegraph', 'Times', 'Starmer', 'Sunak', 'Putin', 'NASA', 'Met Office', 'Lossiemouth']) assert.ok(!t.includes(real), real);
});

test('PL5 a perfect copy of the key scores 1, counts exclusions and low confidence, and counts time', () => {
  const r = score(key, [perfect()], { minutes: [52] });
  const l = r.labellers[0];
  assert.equal(r.status, 'complete');
  assert.equal(l.againstKey.strict.adjustedRand, 1);
  assert.equal(l.againstKey.strict.eventExactMatch, 1);
  assert.equal(l.againstKey.partial, false);
  assert.equal(r.excludedByKey, 2);
  assert.deepEqual([l.exclusions.labellerOnly.length, l.exclusions.keyOnly.length, l.exclusions.byLabeller.length], [0, 0, 2]);
  assert.equal(l.lowConfidence.reports, 3);
  assert.equal(l.lowConfidence.eventsWithLow, 1);
  assert.ok(l.lowConfidence.shareOfEligibleEvents < 0.1 && !l.lowConfidence.exceedsLimit);
  assert.ok(l.againstKey.tolerant.reports === l.againstKey.strict.reports - 3, 'tolerant leaves the low-confidence reports out');
  assert.equal(l.minutesPerReport, 1);
});

test('PL6 two labellers who differ on one event are measured', () => {
  const a = perfect(), b = a.map(r => ({ ...r, event: r.event === 'charge' ? 'stabbing' : r.event })); // B merges the charge with the stabbing
  const r = score(key, [a, b]);
  assert.ok(r.betweenLabellers.strict.adjustedRand < 1 && r.betweenLabellers.strict.adjustedRand > 0.9);
  assert.ok(r.betweenLabellers.strict.eventExactMatch < 1);
  assert.deepEqual(r.betweenLabellers.exclusionDisagreements, []);
});

test('PL6b incomplete labelling is reported as incomplete and gives no figures, unless a partial score is asked for', () => {
  const part = perfect().slice(0, 10);
  const r = score(key, [part]);
  assert.equal(r.status, 'incomplete');
  assert.equal(r.labellers[0].unlabelled.length, items.length - 10);
  assert.equal(r.labellers[0].againstKey, undefined, 'no agreement figure for an unfinished sheet');
  assert.match(r.message, /incomplete/i);
  const p = score(key, [part], { allowPartial: true, minutes: [10] });
  assert.equal(p.partial, true);
  assert.equal(p.labellers[0].againstKey.partial, true);
  assert.match(p.message, /INCOMPLETE/);
  assert.equal(p.labellers[0].minutesPerReportCoversLabelledOnly, true);
  assert.equal(score(key, [part, perfect()]).betweenLabellers, undefined, 'no between-labeller figure when one sheet is unfinished');
});

test('PL6c a blank sheet is simply unlabelled, not an error', () => {
  const blank = items.map(i => ({ id: i.id, event: '', confidence: '', note: '' }));
  const r = score(key, [blank]);
  assert.equal(r.status, 'incomplete');
  assert.equal(r.labellers[0].labelled, 0);
});

test('PL7 the CSV reader handles quoted commas, doubled quotes, a byte-order mark and Windows line ends', () => {
  const rows = parseCsv(decodeUtf8(Buffer.from('\uFEFFid,headline\r\nP1,"Fire, flood and ""wind"""\r\nP2,plain\r\n')));
  assert.equal(rows[0].headline, 'Fire, flood and "wind"');
  assert.equal(rows[1].headline, 'plain');
  assert.deepEqual(rows.header, ['id', 'headline']);
  assert.equal(items.length, parseCsv(text(new URL('labelling-sheet.csv', pack))).length, 'the supplied sheet (BOM, CRLF) reads');
});

test('PL8 malformed CSV is rejected, not repaired', () => {
  assert.match(problems(() => parseCsv('id,event\nP1,"never closed\n', 'f'))[0], /never closed/);
  assert.match(problems(() => parseCsv('id,event,confidence\nP1,a\n', 'f'))[0], /2 columns, the header has 3/);
  assert.match(problems(() => parseCsv('id,event,confidence\nP1,a,high,extra\n', 'f'))[0], /4 columns/);
  assert.match(problems(() => parseCsv('id;event;confidence\nP1;a;high\n', 'f'))[0], /semicolon/);
  assert.match(problems(() => parseCsv('id,event,event\nP1,a,b\n', 'f'))[0], /duplicate column/);
  assert.match(problems(() => parseCsv('', 'f'))[0], /empty/);
  assert.match(problems(() => parseCsv('id,event\nP1,5" pipe\n', 'f'))[0], /quote/);
  assert.match(problems(() => decodeUtf8(Buffer.from([0x69, 0x64, 0x2c, 0xe9]), 'f'))[0], /UTF-8/);
  assert.match(readLabels(parseCsv('id,note\nP01,x\n'), ['P01']).problems[0], /id, event and confidence are required/);
});

test('PL9 duplicate ids, unknown ids and invalid labels are rejected', () => {
  const rows = perfect();
  assert.ok(problems(() => score(key, [[...rows, { ...rows[0] }]])).some(p => /duplicate id/.test(p)));
  assert.ok(problems(() => score(key, [[{ id: 'ZZ9', event: 'x', confidence: 'high', note: '' }, ...rows]])).some(p => /unknown id/.test(p)));
  assert.ok(problems(() => score(key, [[{ id: 'P01', event: 'x', confidence: 'maybe', note: '' }]])).some(p => /high or low/.test(p)));
  assert.ok(problems(() => score(key, [[{ id: 'P01', event: 'x', confidence: '', note: '' }]])).some(p => /is needed/.test(p)));
  assert.ok(problems(() => score(key, [[{ id: 'P01', event: '', confidence: 'high', note: '' }]])).some(p => /no event/.test(p)));
  assert.ok(problems(() => score(key, [[{ id: '', event: 'x', confidence: 'high', note: '' }]])).some(p => /missing id/.test(p)));
  const many = problems(() => score(key, [[{ id: 'P01', event: 'x', confidence: 'maybe', note: '' }, { id: 'ZZ9', event: 'x', confidence: 'high', note: '' }]]));
  assert.ok(many.length >= 2, 'every problem is listed, not only the first');
});

test('PL9b invalid timing values are rejected', () => {
  for (const bad of [0, -5, NaN, Infinity, 1e9]) assert.ok(problems(() => score(key, [perfect()], { minutes: [bad] })).some(p => /minutes/.test(p)), String(bad));
  assert.ok(problems(() => score(key, [perfect(), perfect()], { minutes: [30] })).some(p => /one --minutes per labels file/.test(p)));
  assert.equal(score(key, [perfect(), perfect()], { minutes: [30, 40] }).labellers[1].minutesPerReport, 40 / items.length);
});

test('PL9c excluded cases follow the guide on both sides, and disagreements are listed, not hidden', () => {
  const rows = perfect();
  const keptByKey = rows.find(r => r.event === 'tern-scrub');        // the key keeps this report
  const roundup = rows.find(r => r.event === 'roundup');             // the key excludes this one
  keptByKey.event = 'unclear'; keptByKey.confidence = '';            // labeller excludes a report the key keeps
  roundup.event = 'a-made-up-event'; roundup.confidence = 'high';    // labeller keeps a report the key excludes
  const l = score(key, [rows]).labellers[0];
  assert.deepEqual(l.exclusions.labellerOnly, [keptByKey.id]);
  assert.deepEqual(l.exclusions.keyOnly, [roundup.id]);
  const clean = score(key, [perfect()]).labellers[0].againstKey.strict.reports;
  assert.equal(l.againstKey.strict.reports, clean - 1, 'only the report both sides keep is scored');
  const two = score(key, [perfect(), rows]);
  assert.deepEqual(two.betweenLabellers.exclusionDisagreements, [keptByKey.id, roundup.id].sort(), 'a reserved word on one side only is an exclusion disagreement');
  const named = rows.map(r => (r.id === keptByKey.id ? { ...r, event: 'Roundup ', confidence: '' } : r)); // case and spaces do not matter
  assert.equal(score(key, [named]).labellers[0].exclusions.labellerOnly.length, 1);
});

test('PL9d a labeller who invents many ambiguous events trips the guide-too-vague limit', () => {
  const rows = perfect().map((r, n) => (n % 3 === 0 && r.confidence ? { ...r, confidence: 'low' } : r));
  assert.equal(score(key, [rows]).labellers[0].lowConfidence.exceedsLimit, true);
});

// ---- command line ----
test('PL10 the command line works with and without --minutes, and with the key as the first argument', () => {
  const d = scratch(), f = join(d, 'labels AB.csv');
  writeFileSync(f, '\uFEFF' + toCsv(perfect()));
  const without = cli([KEY_PATH, f]);
  assert.equal(without.status, 0, without.stderr);
  const a = JSON.parse(without.stdout);
  assert.equal(a.reports, items.length, 'the key was read: the first positional argument was not dropped');
  assert.equal(a.labellers[0].minutesPerReport, undefined);
  const withMinutes = JSON.parse(cli([KEY_PATH, f, '--minutes', '52']).stdout);
  assert.equal(withMinutes.labellers[0].minutesPerReport, 1);
  assert.equal(JSON.parse(cli([KEY_PATH, f, '--minutes=52']).stdout).labellers[0].minutesPerReport, 1);
  assert.equal(JSON.parse(cli(['--minutes', '52', KEY_PATH, f]).stdout).labellers[0].minutesPerReport, 1, 'the flag may come first');
  const two = JSON.parse(cli([KEY_PATH, f, f, '--minutes', '50', '--minutes', '60']).stdout);
  assert.deepEqual(two.labellers.map(l => l.minutes), [50, 60]);
});

test('PL10b the command line works from another folder with relative paths and a folder name containing a space', () => {
  const d = scratch(); mkdirSync(join(d, 'sub dir'));
  writeFileSync(join(d, 'sub dir', 'labels.csv'), toCsv(perfect()));
  const r = cli([KEY_PATH, join('sub dir', 'labels.csv'), '--minutes', '40'], { cwd: d });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).labellers[0].minutesPerReport, 40 / items.length);
});

test('PL10c the command line exits 1 for usage errors and 2 for rejected input, with a plain message', () => {
  const d = scratch(), f = join(d, 'l.csv');
  writeFileSync(f, toCsv(perfect()));
  assert.equal(cli([]).status, 1);
  assert.equal(cli([KEY_PATH]).status, 1);
  assert.equal(cli([KEY_PATH, f, '--bogus']).status, 1);
  assert.equal(cli([KEY_PATH, f, '--minutes']).status, 1, 'a flag with no value');
  for (const bad of ['0', '--minutes=-3', 'abc', '']) { const r = bad.startsWith('--') ? cli([KEY_PATH, f, bad]) : cli([KEY_PATH, f, '--minutes', bad]); assert.equal(r.status, 2, `${bad}: ${r.stderr}`); assert.match(r.stderr, /Input rejected/); }
  assert.equal(cli([KEY_PATH, join(d, 'missing.csv')]).status, 2);
  writeFileSync(join(d, 'dup.csv'), toCsv([...perfect(), perfect()[0]]));
  const dup = cli([KEY_PATH, join(d, 'dup.csv')]);
  assert.equal(dup.status, 2); assert.match(dup.stderr, /duplicate id/);
  writeFileSync(join(d, 'cp1252.csv'), Buffer.from([0x69, 0x64, 0x2c, 0xe9]));
  assert.match(cli([KEY_PATH, join(d, 'cp1252.csv')]).stderr, /UTF-8/);
});

test('PL10d an unfinished sheet exits 2 with no figures; --allow-partial scores it and says so', () => {
  const d = scratch(), f = join(d, 'half.csv');
  writeFileSync(f, toCsv(perfect().slice(0, 12)));
  const r = cli([KEY_PATH, f]);
  assert.equal(r.status, 2);
  const o = JSON.parse(r.stdout);
  assert.equal(o.status, 'incomplete'); assert.equal(o.labellers[0].againstKey, undefined);
  const p = cli([KEY_PATH, f, '--allow-partial']);
  assert.equal(p.status, 0);
  const po = JSON.parse(p.stdout);
  assert.equal(po.partial, true); assert.match(po.message, /INCOMPLETE/);
});

test('PL10e importing the module never runs the command line', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import ${JSON.stringify('file://' + SCRIPT)}; console.log('imported')`], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), 'imported');
});

test('PL11 entry-point detection works with Windows and Linux paths', () => {
  const url = 'file:///C:/Users/Dream/observable-news/scripts/eval-pilot-score.mjs';
  for (const argv1 of ['C:\\Users\\Dream\\observable-news\\scripts\\eval-pilot-score.mjs', 'c:\\users\\dream\\observable-news\\scripts\\eval-pilot-score.mjs', 'C:/Users/Dream/observable-news/scripts/eval-pilot-score.mjs'])
    assert.equal(isEntryPoint(url, argv1, 'win32'), true, argv1);
  assert.equal(isEntryPoint(url, 'C:\\Users\\Dream\\observable-news\\scripts\\other.mjs', 'win32'), false);
  assert.equal(isEntryPoint(url, undefined, 'win32'), false);
  assert.equal(isEntryPoint(new URL(`file://${SCRIPT}`).href, SCRIPT), true);
  assert.equal(isEntryPoint(new URL(`file://${SCRIPT}`).href, join(SCRIPT, '..', 'eval-pilot-score.mjs')), true);
  assert.equal(isEntryPoint(new URL(`file://${SCRIPT}`).href, join(SCRIPT, '..', 'source-coverage.mjs')), false);
});

test('PL11b argument parsing keeps every positional argument whether or not --minutes is present', () => {
  assert.deepEqual(parseCli(['key.json', 'a.csv']), { keyFile: 'key.json', labelFiles: ['a.csv'], minutes: [], allowPartial: false });
  assert.deepEqual(parseCli(['key.json', 'a.csv', '--minutes', '5']).labelFiles, ['a.csv']);
  assert.deepEqual(parseCli(['--minutes', '5', 'key.json', 'a.csv', 'b.csv']).labelFiles, ['a.csv', 'b.csv']);
  assert.throws(() => parseCli(['key.json', 'a.csv', 'b.csv', 'c.csv']), /one or two/);
  assert.throws(() => run(['k.json', 'a.csv'], { read: () => Buffer.from('{not json') }), /not valid JSON/);
});
