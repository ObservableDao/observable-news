// Source-readiness report. Keeps candidate, accessible, rights-confirmed, active,
// grouping/evaluation-permitted and display-permitted sources apart.
// Usage: node scripts/source-readiness.mjs [--json] [config/sources.json]    (npm run sources:readiness)
import { readFileSync, existsSync } from 'node:fs';
import { validateRegister } from '../src/sources/register.mjs';
import { readiness } from '../src/sources/readiness.mjs';

const args = process.argv.slice(2);
const path = args.find(a => !a.startsWith('--')) || 'config/sources.json';
const reg = JSON.parse(readFileSync(path, 'utf8'));
const v = validateRegister(reg);
if (!v.ok) { console.error('register invalid:\n  ' + v.errors.join('\n  ')); process.exit(1); }
const tax = existsSync('config/taxonomy.json') ? JSON.parse(readFileSync('config/taxonomy.json', 'utf8')) : null;
const r = readiness(reg, tax);
if (args.includes('--json')) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }

const pad = (s, n) => String(s).padEnd(n), c = r.counts, i = r.independent;
const L = [];
L.push(`Source readiness (register v${r.registerVersion}). Each line is counted on its own; none is inferred from another.`, '');
L.push('Stages');
L.push(`  Candidate (registered)                          ${c.candidate}`);
L.push(`  Technically accessible (verified feed, not down) ${c.accessible}   [unchecked ${c.unchecked}; not accessible ${c.notAccessible}]`);
L.push(`  Headline right confirmed                        ${c.headlineRightConfirmed}   [with archived terms ${c.headlineRightConfirmedWithEvidence}]`);
L.push(`  Fetch + analyse + group + headline confirmed    ${c.pipelineRightsConfirmed}`);
L.push(`  Active (last live check found a live feed)      ${c.active}   [active but rights pending ${c.activeButRightsPending}]`);
L.push(`  Rights-confirmed AND active                     ${c.rightsConfirmedAndActive}   [rights-confirmed but not active ${c.rightsConfirmedNotActive}]`);
L.push('', 'Permissions by purpose');
L.push(`  Grouping (group right + archived terms)         ${c.groupingPermitted}`);
L.push(`  Independent evaluation                          ${c.evaluationPermitted}   (${r.notes.evaluation})`);
L.push(`  Grouping AND evaluation                         ${c.groupingAndEvaluationPermitted}`);
L.push(`  Public display of headlines                     ${c.displayPermitted}`);
L.push(`  Public excerpts                                 ${c.excerptsPermitted}`);
L.push(`  Summarisation                                   not recorded (${r.notes.summarisation})`);
L.push('', 'Confirmed per right: ' + Object.entries(r.byRight).map(([k, n]) => `${k} ${n}`).join(', '));
L.push('', 'Independent news organisations (distinct owners)');
L.push(`  Candidates ${i.candidates}; headline right confirmed ${i.headlineConfirmed} of ${i.needed} needed; confirmed and active ${i.headlineConfirmedAndActive} (${i.activeNeeded} active needed)`);
L.push(`  Grouping permitted ${i.groupingPermitted}; evaluation permitted ${i.evaluationPermitted}`);
L.push(`  Launch gate: by licence/evidence ${r.gate.headline}; with an active feed ${r.gate.headlineAndActive}`);
L.push('', 'Coverage by section (taxonomy launch sections included)');
L.push('  ' + [pad('section', 18), 'cand', 'access', 'rights', 'active', 'both', 'indep', 'group', 'eval', 'pending'].join('  '));
for (const s of r.sections) L.push('  ' + [pad(s.section + (s.inRegister ? '' : '*'), 18), ...[s.candidates, s.accessible, s.rightsConfirmed, s.active, s.rightsConfirmedAndActive, s.independentOwnersConfirmed, s.groupingPermitted, s.evaluationPermitted, s.pending].map((x, k) => pad(x, [4, 6, 6, 6, 4, 5, 5, 4, 7][k]))].join('  '));
L.push('  (* in the taxonomy but not in the register: no source is registered for it)');
L.push('', 'Sources');
L.push('  ' + [pad('id', 32), pad('type', 17), 'feed', pad('live check', 11), 'F A G H E I M', 'terms', 'eval'].join('  '));
const code = x => ({ confirmed: 'c', pending: 'p', 'not-permitted': 'n', absent: '-' })[x] || '?';
for (const s of r.sources) L.push('  ' + [pad(s.id, 32), pad(s.type, 17), pad(s.feed ? 'yes' : 'no', 4), pad(s.operational, 11), ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(k => code(s.rights[k])).join(' '), pad(s.termsArchived ? 'yes' : 'no', 5), s.evaluation].join('  '));
L.push('  rights: c confirmed, p pending, n not permitted. F fetch, A analyse, G group, H headline, E excerpt, I images, M embed');
console.log(L.join('\n'));
