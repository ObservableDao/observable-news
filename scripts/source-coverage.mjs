// Prints the M0 source-coverage verdict computed from config/sources.json.
// Usage: node scripts/source-coverage.mjs [--json] [config/sources.json]
import { readFileSync } from 'node:fs';
import { validateRegister, coverage, SECTION_NAMES } from '../src/sources/register.mjs';
import { productionItemPolicy } from '../src/ingest/item-policy.mjs';
import { productionHolds, validateHolds, applyHolds, holdReport } from '../src/sources/holds.mjs';

const args = process.argv.slice(2);
const path = args.find(a => !a.startsWith('--')) || 'config/sources.json';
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
const effGate = coverage(effReg, { itemPolicy }), effActive = coverage(effReg, { operational: true, itemPolicy });
const recorded = coverage(reg, { recordedOnly: true }), gate = coverage(reg, { itemPolicy }), active = coverage(reg, { operational: true, itemPolicy }), registerOnly = coverage(reg);
if (args.includes('--json')) { console.log(JSON.stringify({ recorded, gate, active, registerOnly, held: holdReport(reg, holds), effective: { gate: effGate, active: effActive } }, null, 2)); process.exit(0); }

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
if (holdReport(reg, holds).length) {
  console.log('\nDocumentary holds (config/holds.json). The figures above are the RECORDED register; the live pipeline works from the EFFECTIVE register, in which held rights are pending:');
  for (const h of holdReport(reg, holds)) console.log(`  ${h.source}: held ${h.rights.map(x => x.right).join(', ')}`);
  console.log('\nEffective, display-eligible after item-level permissions:'); line(effGate);
  console.log('\nEffective, display-eligible and a recently verified active feed:'); line(effActive);
}
