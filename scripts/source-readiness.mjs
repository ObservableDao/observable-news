// Source-readiness report. Keeps candidate, accessible, activity state, per-purpose eligibility and
// unregistered research candidates apart. Read-only: it never fetches, never edits a register.
// Usage: node scripts/source-readiness.mjs [--json] [--as-of YYYY-MM-DD] [config/sources.json]    (npm run sources:readiness)
import { refusePersonalPath } from '../src/product/intake.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { validateRegister } from '../src/sources/register.mjs';
import { readiness, PURPOSES, NOT_RECORDED } from '../src/sources/readiness.mjs';
import { today } from '../src/sources/coverage-policy.mjs';
import { productionItemPolicy } from '../src/ingest/item-policy.mjs';
import { productionHolds, validateHolds, NO_HOLDS } from '../src/sources/holds.mjs';
import { productionCreditRendering } from '../src/sources/credit-gate.mjs';

const args = process.argv.slice(2);
const ai = args.indexOf('--as-of');
const asOf = ai >= 0 ? args[ai + 1] : today();
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) { console.error('--as-of needs a date like 2026-11-30'); process.exit(1); }
const path = args.find((a, k) => !a.startsWith('--') && k !== ai + 1) || 'config/sources.json';
refusePersonalPath(path);   // Public tooling never reads a Personal home
const reg = JSON.parse(readFileSync(path, 'utf8'));
const v = validateRegister(reg);
if (!v.ok) { console.error('register invalid:\n  ' + v.errors.join('\n  ')); process.exit(1); }
const load = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const holds = args.includes('--no-holds') ? NO_HOLDS : productionHolds();
const hv = validateHolds(holds, reg);
if (!hv.ok) { console.error('holds invalid:\n  ' + hv.errors.join('\n  ')); process.exit(1); }
const r = readiness(reg, load('config/taxonomy.json'), { candidates: load('config/source-candidates.json'), asOf, itemPolicy: productionItemPolicy(), holds, creditRendering: productionCreditRendering() });
if (args.includes('--json')) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }

const pad = (s, n) => String(s).padEnd(n), c = r.counts, i = r.independent, P = r.policy;
const L = [];
L.push(`Source readiness (register v${r.registerVersion}, as of ${r.asOf}). Each line is counted on its own; none is inferred from another.`);
L.push(`Policy: ${P.independentOrganisations} independent organisations with confirmed rights AND active feeds; active = newest item within ${P.activityWindowDays} days, verified within ${P.verificationMaxAgeDays} days.`, '');
L.push('Stages');
L.push(`  Candidate (registered)                           ${c.candidate}`);
L.push(`  Technically accessible (verified feed, not down)  ${c.accessible}   [unchecked ${c.unchecked}; not accessible ${c.notAccessible}]`);
L.push(`  Headline right confirmed                         ${c.headlineRightConfirmed}`);
L.push(`  Fetch + analyse + group + headline confirmed     ${c.pipelineRightsConfirmed}`);
L.push(`  Recorded status "active" (not time-checked)      ${c.recordedActive}`);
L.push(`  Recently verified active (policy definition)     ${c.recentlyVerifiedActive}`);
L.push(`  Display-eligible AND active                      ${c.rightsConfirmedAndActive}   [display-eligible but not active ${c.rightsConfirmedNotActive}; active but rights pending ${c.activeButRightsPending}]`);
L.push('', 'Operational activity (a stale record never establishes indefinite readiness)');
for (const [st, n] of Object.entries(r.activityCounts)) L.push(`  ${pad(st, 26)} ${n}`);
L.push('', 'Complete eligibility by purpose (every prerequisite right confirmed, with its evidence)');
for (const [p, d] of Object.entries(r.purposes)) {
  L.push(`  ${pad(PURPOSES[p].label, 30)} ${pad(d.eligible.length, 3)} needs ${d.requires.join(' + ')}`);
  const near = Object.entries(d.oneStepAway).filter(([, ids]) => ids.length).map(([k, ids]) => `${k}: ${ids.length}`).join(', ');
  if (near) L.push(`      one right short: ${near}`);
}
L.push('  Not register rights (reported as not recorded, never as zero permitted): ' + Object.entries(NOT_RECORDED).map(([k, why]) => `${k} (${why})`).join('; '));
L.push('', 'Rights by state (confirmed / pending / not-permitted / absent)');
for (const [k, st] of Object.entries(r.byRightState)) L.push(`  ${pad(k, 10)} ${st.confirmed} / ${st.pending} / ${st['not-permitted']} / ${st.absent}`);
L.push('', 'Independent news organisations (distinct owners)');
L.push(`  Candidates ${i.candidates}; headline recorded confirmed ${i.headlineConfirmed} (status only, informational); display-eligible ${i.displayEligible} of ${i.needed} needed; display-eligible and active ${i.displayEligibleAndActive} of ${i.activeNeeded} needed`);
L.push(`  Grouping-eligible ${i.groupingPermitted}; evaluation-eligible ${i.evaluationPermitted}`);
L.push(`  Launch gate (fetch + headline, evidenced): ${r.gate.displayEligible}; with an active feed ${r.gate.displayEligibleAndActive}`);
L.push('', 'Coverage by section (taxonomy launch sections included)');
L.push('  ' + [pad('section', 18), 'cand', 'access', 'rights', 'active', 'both', 'indep', 'group', 'eval', 'pending', 'unreg.'].join('  '));
for (const s of r.sections) L.push('  ' + [pad(s.section + (s.inRegister ? '' : '*'), 18), ...[s.candidates, s.accessible, s.rightsConfirmed, s.active, s.rightsConfirmedAndActive, s.independentOwnersConfirmed, s.groupingPermitted, s.evaluationPermitted, s.pending, s.researchCandidates ?? '-'].map((x, k) => pad(x, [4, 6, 6, 6, 4, 5, 5, 4, 7, 8][k]))].join('  '));
L.push('  (* in the taxonomy but not in the register. "unreg." counts unregistered desk-research candidates and is in no other column)');
if (r.research) {
  const q = r.research;
  L.push('', 'Research candidates (config/source-candidates.json; unregistered, rights-free, counted in no figure above)');
  L.push(`  ${q.unregistered} unregistered of ${q.total}; independent news ${q.independentNewsUnregistered}; overlapping the register ${q.overlapWithRegister.length}${q.overlapWithRegister.length ? ' (' + q.overlapWithRegister.join(', ') + ')' : ''}`);
  L.push('  status: ' + Object.entries(q.byStatus).map(([k, n]) => `${k} ${n}`).join(', '));
  if (q.sameOwnerAsRegistered.length) L.push('  same owner as a registered source (would not add an organisation): ' + q.sameOwnerAsRegistered.map(x => `${x.id}=${x.registeredSource}`).join(', '));
}
if (r.effective) {
  const e = r.effective, ce = e.counts, im = r.implementation;
  L.push('', 'Effective figures (AUTHORITATIVE for launch). Recorded figures above report the evidence; these apply the documentary holds (config/holds.json) AND implementation readiness: a source whose required credit cannot be rendered is not counted usable.');
  L.push(`  Credit-rendering gate (config/credit-rendering.json): ${im.creditRendering ? 'open' : 'closed'}${im.attributed.length ? `; sources with attribution requirements: ${im.attributed.map(a => `${a.id} (requirements ${a.requirementsValid ? 'valid' : 'INVALID'}, ${a.renderable ? 'renderable' : 'not renderable'})`).join(', ')}` : '; no source has attribution requirements'}`);
  for (const h of r.held) L.push(`  hold ${h.id}: ${h.source}, held ${h.rights.map(x => `${x.right} (${x.recorded} -> ${x.effective})`).join(', ')}`);
  L.push(`  ${pad('', 58)} recorded   effective`);
  const row = (label, a, b) => L.push(`  ${pad(label, 58)} ${pad(a, 10)} ${b}`);
  row('Fetch + analyse + group + headline confirmed', c.pipelineRightsConfirmed, ce.pipelineRightsConfirmed);
  row('Display-eligible (fetch + headline, evidenced)', r.purposes.display.eligible.length, ce.displayPermitted);
  row('Grouping-eligible', r.purposes.grouping.eligible.length, ce.groupingPermitted);
  row('Excerpt-eligible', r.purposes.excerpts.eligible.length, ce.excerptsPermitted);
  row('Display-eligible AND active', c.rightsConfirmedAndActive, ce.rightsConfirmedAndActive);
  row('Independent organisations, display-eligible', i.displayEligible, e.independent.displayEligible);
  row('Independent organisations, display-eligible and active', i.displayEligibleAndActive, e.independent.displayEligibleAndActive);
  row('Launch gate (display-eligible)', r.gate.displayEligible, e.gate.displayEligible);
  row('Launch gate (and active)', r.gate.displayEligibleAndActive, e.gate.displayEligibleAndActive);
  L.push(`  Authoritative launch gate (effective): ${r.launch.displayEligible}; with an active feed ${r.launch.displayEligibleAndActive}. Independent organisations ${r.launch.independentOrganisations} of ${r.launch.needed} (active ${r.launch.independentOrganisationsActive} of ${r.launch.activeNeeded}).`);
  L.push('  Effective coverage by section: ' + e.sections.map(x => `${x.section} ${x.rightsConfirmed}/${x.rightsConfirmedAndActive}/${x.independentOwnersConfirmed}`).join('; ') + '   (rights / rights+active / independent owners)');
}
L.push('', 'Sources');
L.push('  ' + [pad('id', 32), pad('type', 17), 'feed', pad('recorded', 9), pad('activity', 24), 'F A G H E I M', 'terms', 'D X G V'].join('  '));
const code = x => ({ confirmed: 'c', pending: 'p', 'not-permitted': 'n', absent: '-' })[x] || '?';
const yn = b => (b ? 'y' : '.');
for (const s of r.sources) L.push('  ' + [pad(s.id, 32), pad(s.type, 17), pad(s.feed ? 'yes' : 'no', 4), pad(s.operational, 9), pad(s.activity.state, 24), ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(k => code(s.rights[k])).join(' '), pad(s.termsArchived ? 'yes' : 'no', 5), [s.eligible.display, s.eligible.excerpts, s.eligible.grouping, s.eligible.evaluation].map(yn).join(' ')].join('  '));
L.push('  rights: c confirmed, p pending, n not permitted, - absent. F fetch, A analyse, G group, H headline, E excerpt, I images, M embed');
L.push('  eligible for: D display, X excerpts, G grouping, V evaluation');
console.log(L.join('\n'));
