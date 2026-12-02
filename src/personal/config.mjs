// P2. Product-aware loading of the Personal permission configuration. Fails closed: a missing, malformed, inconsistent or wrong-product
// configuration is refused, there is no default policy, and nothing is borrowed from the Public register unless a source names the purposes
// it reuses AND is given the matching Public record explicitly.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PURPOSES, PermissionRefused } from './permissions.mjs';

export const STARTER_PACK_PATH = fileURLToPath(new URL('../../fixtures/personal/starter-pack.json', import.meta.url));
const STATUS = ['confirmed', 'pending', 'not-permitted'];
const BASIS = ['open-licence', 'public-licence-terms', 'published-guidelines', 'written-permission', 'none'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
const only = (o, keys, where) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw new PermissionRefused('unexpected-field', `${where}.${k}`); };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const realDate = s => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

export function validatePersonalConfig(cfg) {
  if (!isObj(cfg)) throw new PermissionRefused('not-an-object');
  if (cfg.product !== 'personal') throw new PermissionRefused('wrong-product', String(cfg.product));
  if (cfg.kind !== 'personal-permissions' || cfg.version !== 1) throw new PermissionRefused('wrong-kind-or-version');
  only(cfg, ['product', 'kind', 'version', 'fictional', 'note', 'sources', 'publicRecords'], 'config');
  if (typeof cfg.fictional !== 'boolean') throw new PermissionRefused('fictional-flag-required');
  if (!Array.isArray(cfg.sources) || !cfg.sources.length) throw new PermissionRefused('no-sources');
  const seen = new Set();
  for (const s of cfg.sources) {
    if (!isObj(s)) throw new PermissionRefused('bad-source');
    only(s, ['id', 'name', 'fictional', 'sharedWithPublic', 'reusePublicEvidence', 'permissions', 'evidence', 'operational', 'note', 'items', 'case'], `source`);
    if (!ID.test(s.id || '')) throw new PermissionRefused('bad-id', s.id);
    if (seen.has(s.id)) throw new PermissionRefused('duplicate-id', s.id); seen.add(s.id);
    if (typeof s.name !== 'string' || !s.name) throw new PermissionRefused('name-required', s.id);
    if (cfg.fictional && s.fictional !== true) throw new PermissionRefused('fictional-config-has-a-non-fictional-source', s.id);
    if (!isObj(s.permissions)) throw new PermissionRefused('permissions-required', s.id);
    for (const [purpose, p] of Object.entries(s.permissions)) {
      if (!PURPOSES.includes(purpose)) throw new PermissionRefused('unknown-purpose', `${s.id}.${purpose}`);
      if (!isObj(p)) throw new PermissionRefused('bad-permission', `${s.id}.${purpose}`);
      only(p, ['status', 'basis', 'clause', 'expiresAt', 'withdrawnAt'], `${s.id}.${purpose}`);
      if (!STATUS.includes(p.status)) throw new PermissionRefused('bad-status', `${s.id}.${purpose}`);
      if (p.status === 'confirmed' && (!BASIS.includes(p.basis) || p.basis === 'none' || typeof p.clause !== 'string' || !p.clause)) throw new PermissionRefused('confirmed-needs-basis-and-clause', `${s.id}.${purpose}`);
      for (const k of ['expiresAt', 'withdrawnAt']) if (p[k] !== undefined && !(typeof p[k] === 'string' && realDate(p[k]))) throw new PermissionRefused('bad-date', `${s.id}.${purpose}.${k}`);
    }
    for (const pu of s.reusePublicEvidence || []) if (!PURPOSES.includes(pu) || pu === 'store' || pu === 'transient') throw new PermissionRefused('purpose-cannot-reuse-public-evidence', `${s.id}.${pu}`);
    if ((s.reusePublicEvidence || []).length && !s.sharedWithPublic) throw new PermissionRefused('reuse-without-a-public-record', s.id);
    if (s.evidence !== undefined && !isObj(s.evidence)) throw new PermissionRefused('bad-evidence', s.id);
  }
  const pubIds = new Set();
  for (const r of cfg.publicRecords || []) { if (!isObj(r) || !ID.test(r.id || '') || r.fictional !== true) throw new PermissionRefused('bad-public-record'); pubIds.add(r.id); }
  for (const s of cfg.sources) if (s.sharedWithPublic && !pubIds.has(s.sharedWithPublic)) throw new PermissionRefused('shared-public-record-missing', s.id);
  return cfg;
}

// Personal configuration from a Personal home. The path must be inside the initialised home; a Public context is refused.
export function loadPersonalPermissions(ctx, { path } = {}) {
  if (!ctx || ctx.product !== 'personal') throw new PermissionRefused('personal-context-required');
  if (typeof path !== 'string' || !path) throw new PermissionRefused('path-required');
  const real = ctx.resolveRead(path);
  let raw;
  try { raw = JSON.parse(readFileSync(real, 'utf8')); } catch { throw new PermissionRefused('unreadable-or-malformed', 'not valid JSON'); }
  const cfg = validatePersonalConfig(raw);
  if (cfg.fictional) throw new PermissionRefused('fictional-configuration-in-a-personal-home');   // the starter pack is demonstration material, never live configuration
  return cfg;
}

// The tracked fictional starter pack: fixtures only, no home, no real source. Must declare itself fictional and carry no real address.
export function loadStarterPack(path = STARTER_PACK_PATH) {
  let raw;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { throw new PermissionRefused('unreadable-or-malformed', 'starter pack'); }
  const cfg = validatePersonalConfig(raw);
  if (!cfg.fictional) throw new PermissionRefused('starter-pack-must-be-fictional');
  const text = readFileSync(path, 'utf8');
  for (const m of text.match(/https?:\/\/[^\s"']+/g) || []) if (!/^https:\/\/[a-z0-9.-]*\.example(\/|$)|^https:\/\/example\.(invalid|test|com|org)(\/|$)/i.test(m) && !/\.invalid(\/|$)/.test(m)) throw new PermissionRefused('real-address-in-starter-pack', m);
  return cfg;
}
