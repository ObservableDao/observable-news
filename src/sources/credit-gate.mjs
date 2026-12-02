// The production credit-rendering gate (config/credit-rendering.json).
//
// A source whose register entry carries attribution requirements (attribution.mjs) is displayed only where every surface that shows
// its items renders the credit they ask for. This file records whether that has been VERIFIED for the production build. It is a
// gate, not a permission: it never confirms a right, never releases a documentary hold and never enables collection.
//
//   enabled: false   attributed sources are hidden everywhere (snapshot), not counted usable (readiness, launch gate)
//   enabled: true    only valid with a `verified` record: the workflow run and commit whose generated output passed the credit checks
//                    (site/scripts/check-dist.mjs and browser-checks.mjs), the date, and what was checked
//
// A missing or invalid file throws: the build stops rather than run with an unknown gate.
import { readFileSync } from 'node:fs';
import { T, check } from '../content/schema.mjs';

export const CREDIT_GATE_VERSION = 1;
const VERIFIED = T.object({ run: T.text(40), commit: T.pattern(/^[0-9a-f]{40}$/, 40), checkedAt: T.date(), checks: T.array(T.text(200), { min: 1, max: 20 }) });
const GATE = T.object({ _comment: T.text(800), version: T.literal(CREDIT_GATE_VERSION), enabled: T.bool(), verified: VERIFIED }, ['verified']);

export function validateCreditGate(g) {
  const errors = [];
  check(GATE, g, '$', errors);
  if (!errors.length) {
    if (g.enabled && !g.verified) errors.push('enabled-without-verification:$.enabled');
    if (!g.enabled && g.verified) errors.push('verification-without-enabled:$.verified (a verified record belongs to an enabled gate)');
  }
  return { ok: errors.length === 0, errors };
}

let cached = null;
export function productionCreditGate() {
  if (!cached) {
    const g = JSON.parse(readFileSync(new URL('../../config/credit-rendering.json', import.meta.url), 'utf8'));
    const v = validateCreditGate(g);
    if (!v.ok) throw new Error('config/credit-rendering.json is invalid: ' + v.errors.join('; '));
    cached = g;
  }
  return cached;
}
export const productionCreditRendering = () => productionCreditGate().enabled === true;
