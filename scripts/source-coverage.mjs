// Prints the M0 source-coverage verdict computed from config/sources.json.
// Usage: node scripts/source-coverage.mjs [--json] [config/sources.json]
import { refusePersonalPath } from '../src/product/intake.mjs';
import { readFileSync } from 'node:fs';
import { validateRegister, coverage, SECTION_NAMES } from '../src/sources/register.mjs';
import { productionItemPolicy } from '../src/ingest/item-policy.mjs';
import { productionHolds, validateHolds, applyHolds, holdReport } from '../src/sources/holds.mjs';
import { productionCreditRendering } from '../src/sources/credit-gate.mjs';
import { creditRenderable } from '../src/sources/attribution.mjs';

const args = process.argv.slice(2);
const path = args.find(a => !a.startsWith('--')) || 'config/sources.json';
refusePersonalPath(path);   // Public tooling never reads a Personal home
const reg = JSON.parse(readFileSync(path, 'utf8'));
const v = validateRegister(reg);
if (!v.ok) { console.error('register invalid:\n  ' + v.errors.join('\n  ')); process.exit(1); }
// The figures that matter use the production ITEM POLICY (config/item-policy.json): a feed that mixes organisations
// counts only through profiles that can currently let items through. `registerOnly` shows the source-level figure
// before that, so the effect of item-level permissions is visible, never hidden.
const itemPolicy = productionItemPolicy();
const holds = productionHolds(), hv = validateHolds(holds, reg);
if (!hv.ok) { console.error('holds invalid:\n  ' + hv.errors.join('\n  ')); process.exit(1); }
const effReg = applyHolds(reg, holds);
// The AUTHORITATIVE launch figures: holds applied AND implementation readiness (a source whose required credit cannot be rendered is
// not usable). The recorded figures below report evidence only.
const creditRendering = productionCreditRendering(), ready = s => creditRenderable(s, creditRendering);
const effGate = coverage(effReg, { itemPolicy, ready }), effActive = coverage(effReg, { operational: true, itemPolicy, ready });
const recorded = coverage(reg, { recordedOnly: true }), gate = coverage(reg, { itemPolicy }), active = coverage(reg, { operational: true, itemPolicy }), registerOnly = coverage(reg);
if (args.includes('--json')) { console.log(JSON.stringify({ recorded, gate, active, registerOnly, held: holdReport(reg, holds), launch: { basis: 'effective', creditRendering, gate: effGate, active: effActive }, effective: { gate: effGate, active: effActive } }, null, 2)); process.exit(0); }

const line = (c, informational = false) => {
  console.log(`  Audited sources: ${c.audited} (target 40); terms archived: ${c.archived}`);
  for (const [sec, s] of Object.entries(c.perSection)) console.log(`  ${(SECTION_NAMES[sec] + ':').padEnd(17)} ${s.count} headline sources${s.meets ? '' : ' (needs 3)'}  [${s.sources.join(', ')}]`);
  console.log(`  Independent news organisations: ${c.independent.organisations} across ${c.independent.sections.length} sections (needs 5 across 3) -> ${c.independent.meets ? 'met' : 'not met'}`);
  console.log(informational ? `  (no gate verdict; the figures above would read: ${c.informationalGate})` : `  Gate: ${c.gate}`);
};
console.log('Recorded headline status only (informational; ignores fetch rights and evidence, so it is not a gate):'); line(recorded, true);
console.log('\nDisplay-eligible, source level only (before item-level permissions; NOT the figure to rely on):'); line(registerOnly);
console.log('\nDisplay-eligible after item-level permissions (the launch gate: fetch + headline confirmed, each with its evidence, and an item profile where a feed mixes organisations):'); line(gate);
console.log('\nDisplay-eligible and a recently verified active feed (usefulness check):'); line(active);
console.log(`\nPending headline rights: ${gate.pending.join(', ')}`);
console.log(`\nAUTHORITATIVE launch figures (effective: documentary holds applied; credit-rendering gate ${creditRendering ? 'open' : 'closed'}, so a source whose required credit cannot be rendered is not counted). The figures above are recorded evidence and are informational.`);
for (const h of holdReport(reg, holds)) console.log(`  hold ${h.id}: ${h.source}, held ${h.rights.map(x => x.right).join(', ')}`);
console.log('\nEffective, display-eligible after item-level permissions (launch gate):'); line(effGate);
console.log('\nEffective, display-eligible and a recently verified active feed:'); line(effActive);
