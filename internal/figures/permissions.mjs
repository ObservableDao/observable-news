// The permissions the figure tool reads under: the SAME effective permissions the live pipeline applies, loaded through the
// shared mechanism (the register, the documentary holds, the item-level policy), and FAIL CLOSED. If any of them is missing,
// invalid or cannot be applied, this throws a PermissionsUnavailable carrying a reason CODE (never text from a file or an
// item), and the caller stops before any item is read. There is no fallback to the recorded register and no "no holds in this
// checkout" path: running without a protection is never the default.
import { readFileSync } from 'node:fs';
import { validateRegister } from '../../src/sources/register.mjs';
import { applyHolds, productionHolds } from '../../src/sources/holds.mjs';
import { productionItemPolicy, validateItemPolicy } from '../../src/ingest/item-policy.mjs';

export class PermissionsUnavailable extends Error {
  constructor(code) { super(`permissions unavailable: ${code}`); this.name = 'PermissionsUnavailable'; this.code = code; }
}

const step = (code, fn) => { try { return fn(); } catch { throw new PermissionsUnavailable(code); } };

// loadEffectivePermissions({ registerPath, deps }) -> { register, itemPolicy }
// `deps` replaces the production loaders (tests inject a broken one); the defaults are the production ones.
export function loadEffectivePermissions({ registerPath, deps = {} }) {
  const readRegister = deps.readRegister || (p => JSON.parse(readFileSync(p, 'utf8')));
  const holdsOf = deps.holds || productionHolds;
  const policyOf = deps.itemPolicy || productionItemPolicy;
  const recorded = step('register-unreadable', () => readRegister(registerPath));
  step('register-invalid', () => { if (!validateRegister(recorded).ok) throw new Error('invalid'); });
  const holds = step('holds-unavailable', holdsOf);
  const register = step('holds-unappliable', () => applyHolds(recorded, holds));
  const itemPolicy = step('item-policy-unavailable', policyOf);
  step('item-policy-inconsistent-with-register', () => {
    if (!itemPolicy || !(itemPolicy.sources instanceof Map)) throw new Error('shape');
    const known = new Set(register.sources.map(s => s.id));
    for (const id of itemPolicy.sources.keys()) if (!known.has(id)) throw new Error('unknown source');
  });
  return { register, itemPolicy };
}
