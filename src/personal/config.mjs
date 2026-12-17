// P2. Product-aware loading of the Personal permission configuration. Fails closed: a missing, malformed, inconsistent or wrong-product
// configuration is refused, there is no default policy, and nothing is borrowed from the Public register unless a source names the purposes
// it reuses AND is given the matching Public record explicitly.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PURPOSES, PermissionRefused, isRealDate } from './permissions.mjs';
import { IDENTIFICATION_REQUIREMENTS } from './identification.mjs';

export const STARTER_PACK_PATH = fileURLToPath(new URL('../../fixtures/personal/starter-pack.json', import.meta.url));
const STATUS = ['confirmed', 'pending', 'not-permitted'];
const BASIS = ['open-licence', 'public-licence-terms', 'published-guidelines', 'written-permission', 'none'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
const only = (o, keys, where) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw new PermissionRefused('unexpected-field', `${where}.${k}`); };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const realDate = isRealDate;
const SHA = /^[0-9a-f]{64}$/;
const HTTPS = /^https:\/\/[^\s]+$/;
const todayUtc = () => new Date().toISOString().slice(0, 10);

// What a pass-through reading lane can never do (validatePersonalConfig).
export const LANE_EXCLUDED = ['store', 'excerpt', 'categorise', 'group', 'analyse', 'images'];
export function validatePersonalConfig(cfg, { today = todayUtc() } = {}) {
  if (!realDate(today)) throw new PermissionRefused('as-of-date-required');
  if (!isObj(cfg)) throw new PermissionRefused('not-an-object');
  if (cfg.product !== 'personal') throw new PermissionRefused('wrong-product', String(cfg.product));
  if (cfg.kind !== 'personal-permissions' || cfg.version !== 1) throw new PermissionRefused('wrong-kind-or-version');
  only(cfg, ['product', 'kind', 'version', 'fictional', 'note', 'homeId', 'sources', 'publicRecords'], 'config');
  if (cfg.fictional === false && !(typeof cfg.homeId === 'string' && /^[0-9a-f]{24}$/.test(cfg.homeId))) throw new PermissionRefused('home-binding-required', 'a live configuration names the home it belongs to');
  if (typeof cfg.fictional !== 'boolean') throw new PermissionRefused('fictional-flag-required');
  if (!Array.isArray(cfg.sources) || !cfg.sources.length) throw new PermissionRefused('no-sources');
  const seen = new Set();
  for (const s of cfg.sources) {
    if (!isObj(s)) throw new PermissionRefused('bad-source');
    only(s, ['id', 'name', 'sections', 'ownerGroup', 'sourceType', 'homepage', 'fictional', 'sharedWithPublic', 'reusePublicEvidence', 'permissions', 'scope', 'evidence', 'operational', 'note', 'items', 'case', 'lane'], `source`);
    // A pass-through reading lane (BBC News, docs/sources/PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md): the feed shown as supplied, in memory only. It can
    // never keep, excerpt, categorise, group, analyse or show images, whatever else the configuration says.
    if (s.lane !== undefined) {
      if (s.lane !== 'pass-through') throw new PermissionRefused('bad-lane', s.id);
      if (isObj(s.scope) && isObj(s.scope.itemRestrictions) && s.scope.itemRestrictions.mode === 'policy-required') throw new PermissionRefused('pass-through-lane-takes-no-item-policy', s.id);
      for (const p of LANE_EXCLUDED) if ((isObj(s.permissions) && isObj(s.permissions[p]) && s.permissions[p].status === 'confirmed') || (Array.isArray(s.reusePublicEvidence) && s.reusePublicEvidence.some(a => a && a.purpose === p))) throw new PermissionRefused('pass-through-lane-is-reading-only', `${s.id}.${p}`);
    }
    if (!ID.test(s.id || '')) throw new PermissionRefused('bad-id', s.id);
    if (seen.has(s.id)) throw new PermissionRefused('duplicate-id', s.id); seen.add(s.id);
    if (typeof s.name !== 'string' || !s.name) throw new PermissionRefused('name-required', s.id);
    if (s.sections !== undefined && (!Array.isArray(s.sections) || s.sections.some(x => typeof x !== 'string'))) throw new PermissionRefused('bad-sections', s.id);
    if (s.sourceType !== undefined && !['independent-news', 'government', 'institution', 'company'].includes(s.sourceType)) throw new PermissionRefused('bad-source-type', s.id);
    if (s.homepage !== undefined && !HTTPS.test(s.homepage)) throw new PermissionRefused('bad-homepage', s.id);
    if (cfg.fictional && s.fictional !== true) throw new PermissionRefused('fictional-config-has-a-non-fictional-source', s.id);
    if (!isObj(s.permissions)) throw new PermissionRefused('permissions-required', s.id);
    for (const [purpose, p] of Object.entries(s.permissions)) {
      if (!PURPOSES.includes(purpose)) throw new PermissionRefused('unknown-purpose', `${s.id}.${purpose}`);
      if (!isObj(p)) throw new PermissionRefused('bad-permission', `${s.id}.${purpose}`);
      only(p, ['status', 'basis', 'clause', 'reviewedAt', 'expiresAt', 'withdrawnAt'], `${s.id}.${purpose}`);
      if (!STATUS.includes(p.status)) throw new PermissionRefused('bad-status', `${s.id}.${purpose}`);
      if (p.status === 'confirmed' && (!BASIS.includes(p.basis) || p.basis === 'none' || typeof p.clause !== 'string' || !p.clause)) throw new PermissionRefused('confirmed-needs-basis-and-clause', `${s.id}.${purpose}`);
      if (p.status === 'confirmed' && !(realDate(p.reviewedAt) && p.reviewedAt <= today)) throw new PermissionRefused('review-date-missing-malformed-or-in-the-future', `${s.id}.${purpose}`);
      for (const k of ['expiresAt', 'withdrawnAt']) if (p[k] !== undefined && !(typeof p[k] === 'string' && realDate(p[k]))) throw new PermissionRefused('bad-date', `${s.id}.${purpose}.${k}`);
    }
    const reuse = s.reusePublicEvidence === undefined ? [] : s.reusePublicEvidence;
    if (!Array.isArray(reuse)) throw new PermissionRefused('bad-reuse-assessment', s.id);
    for (const a of reuse) {
      if (!isObj(a)) throw new PermissionRefused('bad-reuse-assessment', s.id);
      only(a, ['purpose', 'publicRecord', 'basis', 'clause', 'scope', 'conditions', 'scopeResolved', 'reviewedAt', 'reviewedBy'], `${s.id}.reuse`);
      if (!PURPOSES.includes(a.purpose) || ['store', 'transient'].includes(a.purpose)) throw new PermissionRefused('purpose-cannot-reuse-public-evidence', `${s.id}.${a.purpose}`);
      if (!s.sharedWithPublic) throw new PermissionRefused('reuse-without-a-public-record', s.id);
      if (a.publicRecord !== s.sharedWithPublic) throw new PermissionRefused('reuse-names-a-different-public-record', `${s.id}.${a.purpose}`);
      for (const k of ['basis', 'clause', 'scope', 'reviewedBy']) if (typeof a[k] !== 'string' || !a[k]) throw new PermissionRefused('reuse-assessment-incomplete', `${s.id}.${a.purpose}.${k}`);
      if (!Array.isArray(a.conditions) || a.conditions.some(c => typeof c !== 'string')) throw new PermissionRefused('reuse-assessment-incomplete', `${s.id}.${a.purpose}.conditions`);
      if (typeof a.scopeResolved !== 'boolean') throw new PermissionRefused('reuse-assessment-incomplete', `${s.id}.${a.purpose}.scopeResolved`);
      if (!(realDate(a.reviewedAt) && a.reviewedAt <= today)) throw new PermissionRefused('review-date-missing-malformed-or-in-the-future', `${s.id}.${a.purpose}`);
    }
    if (s.scope !== undefined) validateScope(s, today);
    // Unknown item-level restrictions fail closed: a live source says, with a basis, whether its feed carries items the permission does not reach.
    if (cfg.fictional !== true && !(s.scope && s.scope.itemRestrictions)) throw new PermissionRefused('item-restrictions-undeclared', s.id);
    if (s.evidence !== undefined) validateEvidence(s, cfg, today);
  }
  const pubIds = new Set();
  for (const r of cfg.publicRecords || []) {
    if (!isObj(r) || !ID.test(r.id || '') || typeof r.fictional !== 'boolean') throw new PermissionRefused('bad-public-record');
    if (r.fictional && !cfg.fictional) throw new PermissionRefused('fictional-evidence-cannot-establish-a-real-permission', r.id);
    // A real record is a reviewed reference to the Public register's evidence, never a copy of terms. (None are added in P2.)
    if (!r.fictional && !(typeof r.evidenceRef === 'string' && /^(wp|terms)-[a-z0-9-]{3,60}$/.test(r.evidenceRef) && realDate(r.reviewedAt) && r.reviewedAt <= today)) throw new PermissionRefused('real-public-record-needs-a-reviewed-evidence-reference', r.id);
    pubIds.add(r.id);
  }
  for (const s of cfg.sources) if (s.sharedWithPublic && !pubIds.has(s.sharedWithPublic)) throw new PermissionRefused('shared-public-record-missing', s.id);
  return cfg;
}


function validateScope(s, today) {
  const sc = s.scope;
  if (!isObj(sc)) throw new PermissionRefused('bad-scope', s.id);
  only(sc, ['feedUrls', 'linkHosts', 'minRefreshMinutes', 'maxRetentionDays', 'defaultRetentionPermitted', 'analysisText', 'maxExcerptChars', 'attribution', 'conditions', 'itemRestrictions', 'identification', 'laneBranding'], `${s.id}.scope`);
  if (sc.laneBranding !== undefined) checkLaneBranding(s, sc.laneBranding, today);
  // How requests for this source must identify the program, from the source's reviewed evidence (operator-id.mjs). Absent or `unresolved`: no real
  // request to it is made (the run refuses the source). Never taken from publisher content or set at run time.
  if (sc.identification !== undefined) {
    const r = sc.identification; if (!isObj(r)) throw new PermissionRefused('bad-identification', s.id);
    only(r, ['requirement', 'basis', 'reviewedAt'], `${s.id}.scope.identification`);
    if (!IDENTIFICATION_REQUIREMENTS.includes(r.requirement) && r.requirement !== 'unresolved') throw new PermissionRefused('bad-identification-requirement', s.id);
    if (typeof r.basis !== 'string' || !r.basis.trim() || r.basis.length > 400) throw new PermissionRefused('identification-needs-a-basis', s.id);
    if (typeof r.reviewedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.reviewedAt)) throw new PermissionRefused('identification-needs-a-review-date', s.id);
  }
  if (sc.itemRestrictions !== undefined) {
    const r = sc.itemRestrictions; if (!isObj(r)) throw new PermissionRefused('bad-item-restrictions', s.id);
    only(r, ['mode', 'basis'], `${s.id}.scope.itemRestrictions`);
    if (!['none-declared', 'policy-required'].includes(r.mode)) throw new PermissionRefused('bad-item-restrictions-mode', s.id);
    if (typeof r.basis !== 'string' || !r.basis.trim() || r.basis.length > 400) throw new PermissionRefused('item-restrictions-need-a-basis', s.id);
  }
  if (sc.feedUrls !== undefined && (!Array.isArray(sc.feedUrls) || sc.feedUrls.some(u => typeof u !== 'string' || !HTTPS.test(u)))) throw new PermissionRefused('bad-scope-feed-url', s.id);
  // One source is one feed: the shared pipeline fetches a source's first feed only, and a second address under one id would be silently ignored. Several feeds of one
  // organisation are separate sources that share an ownerGroup (so they count as one publisher), each with its own permissions, interval and attribution.
  if (Array.isArray(sc.feedUrls) && sc.feedUrls.length > 1) throw new PermissionRefused('one-feed-per-source', `${s.id}: list each feed as its own source with the same ownerGroup`);
  if (sc.linkHosts !== undefined && (!Array.isArray(sc.linkHosts) || sc.linkHosts.some(h => typeof h !== 'string' || !/^[a-z0-9.-]+$/.test(h)))) throw new PermissionRefused('bad-scope-link-hosts', s.id);
  for (const k of ['minRefreshMinutes', 'maxRetentionDays', 'maxExcerptChars']) if (sc[k] !== undefined && !(Number.isInteger(sc[k]) && sc[k] > 0)) throw new PermissionRefused('bad-scope-limit', `${s.id}.${k}`);
  if (sc.defaultRetentionPermitted !== undefined && typeof sc.defaultRetentionPermitted !== 'boolean') throw new PermissionRefused('bad-scope-limit', `${s.id}.defaultRetentionPermitted`);
  if (sc.analysisText !== undefined && !['headline', 'headline-summary'].includes(sc.analysisText)) throw new PermissionRefused('bad-scope-analysis-text', s.id);
  for (const k of ['attribution', 'conditions']) if (sc[k] !== undefined && (!Array.isArray(sc[k]) || sc[k].some(x => typeof x !== 'string'))) throw new PermissionRefused('bad-scope-text', `${s.id}.${k}`);
}

// The evidence a confirmed purpose rests on. A live source needs a real archive (hash, address, retrieval date) or a granted written permission
// (reference). The fictional pack declares itself fictional and may never be mixed into a live configuration.
function validateEvidence(s, cfg, today) {
  const e = s.evidence;
  if (!isObj(e)) throw new PermissionRefused('bad-evidence', s.id);
  only(e, ['fictional', 'termsArchive', 'writtenPermission'], `${s.id}.evidence`);
  if (e.fictional === true && !cfg.fictional) throw new PermissionRefused('fictional-evidence-cannot-establish-a-real-permission', s.id);
  if (cfg.fictional && e.fictional !== true) throw new PermissionRefused('fictional-config-needs-fictional-evidence', s.id);
  if (e.termsArchive !== undefined) {
    const t = e.termsArchive; if (!isObj(t)) throw new PermissionRefused('bad-evidence', s.id);
    only(t, ['status', 'sha256', 'url', 'retrievedAt', 'note'], `${s.id}.termsArchive`);
    if (!['pending', 'archived'].includes(t.status)) throw new PermissionRefused('bad-evidence', s.id);
    if (t.status === 'archived' && !e.fictional && !(SHA.test(t.sha256 || '') && HTTPS.test(t.url || '') && realDate(t.retrievedAt) && t.retrievedAt <= today)) throw new PermissionRefused('archived-terms-need-hash-address-and-date', s.id);
  }
  if (e.writtenPermission !== undefined) {
    const w = e.writtenPermission; if (!isObj(w)) throw new PermissionRefused('bad-evidence', s.id);
    only(w, ['status', 'ref'], `${s.id}.writtenPermission`);
    if (!['not-requested', 'to-send', 'requested', 'granted', 'refused'].includes(w.status)) throw new PermissionRefused('bad-evidence', s.id);
    if (w.status === 'granted' && !/^wp-[a-z0-9-]{3,60}$/.test(w.ref || '')) throw new PermissionRefused('granted-permission-needs-a-reference', s.id);
  }
}

// Personal configuration from a Personal home. The path must be inside the initialised home; a Public context is refused.
export function loadPersonalPermissions(ctx, { path, allowFictionalPreview = false } = {}) {
  if (!ctx || ctx.product !== 'personal') throw new PermissionRefused('personal-context-required');
  if (typeof path !== 'string' || !path) throw new PermissionRefused('path-required');
  const real = ctx.resolveRead(path);
  let raw;
  try { raw = JSON.parse(readFileSync(real, 'utf8')); } catch { throw new PermissionRefused('unreadable-or-malformed', 'not valid JSON'); }
  const cfg = validatePersonalConfig(raw);
  // Fictional configuration is accepted only in a home made as a fictional preview; a real home never holds it.
  if (cfg.fictional && !(allowFictionalPreview && ctx.fictionalPreview === true)) throw new PermissionRefused('fictional-configuration-in-a-personal-home');
  if (!cfg.fictional && ctx.fictionalPreview === true) throw new PermissionRefused('live-configuration-in-a-preview-home');
  if (cfg.homeId !== ctx.homeId) throw new PermissionRefused('configuration-belongs-to-another-home');   // the starter pack is demonstration material, never live configuration
  return cfg;
}

// The tracked fictional starter pack: fixtures only, no home, no real source. Must declare itself fictional and carry no real address.
export function loadStarterPack(path = STARTER_PACK_PATH, opts = {}) {
  let raw;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { throw new PermissionRefused('unreadable-or-malformed', 'starter pack'); }
  const cfg = validatePersonalConfig(raw, opts);
  if (!cfg.fictional) throw new PermissionRefused('starter-pack-must-be-fictional');
  const text = readFileSync(path, 'utf8');
  for (const m of text.match(/https?:\/\/[^\s"']+/g) || []) if (!/^https:\/\/[a-z0-9.-]*\.example(\/|$)|^https:\/\/example\.(invalid|test|com|org)(\/|$)/i.test(m) && !/\.invalid(\/|$)/.test(m)) throw new PermissionRefused('real-address-in-starter-pack', m);
  return cfg;
}

// A pass-through lane's branding decision (PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md section 6): the feed's own channel image shown from ONE exact,
// reviewed https address (no host or domain is trusted, no query or fragment, nothing a Content-Security-Policy source could widen), and item
// images not loaded. Each with its basis and review date. Only for a lane source.
function checkLaneBranding(s, b, today) {
  const bad = why => { throw new PermissionRefused('bad-lane-branding', `${s.id}: ${why}`); };
  if (s.lane !== 'pass-through') bad('only a pass-through lane has a branding decision');
  if (!isObj(b)) bad('not an object');
  only(b, ['channelImage', 'itemImages'], `${s.id}.scope.laneBranding`);
  const dated = (d, keys) => { if (!isObj(d)) bad('each decision is an object'); only(d, keys, `${s.id}.scope.laneBranding`);
    if (typeof d.basis !== 'string' || d.basis.trim().length < 20 || d.basis.length > 600) bad('each decision needs a stated basis');
    if (!(realDate(d.reviewedAt) && d.reviewedAt <= today)) bad('each decision needs a review date, not in the future'); };
  if (b.channelImage !== undefined) {
    dated(b.channelImage, ['url', 'basis', 'reviewedAt']);
    let u; try { u = new URL(b.channelImage.url); } catch { bad('the channel image address is not a URL'); }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash || u.href !== b.channelImage.url || /[;,'*\s]/.test(b.channelImage.url) || !/^[a-z0-9.-]+$/.test(u.hostname) || u.pathname.endsWith('/'))
      bad('the channel image address must be one exact https file address, with no query, fragment, port or credentials');
  }
  if (b.itemImages !== undefined) { dated(b.itemImages, ['mode', 'basis', 'reviewedAt']); if (b.itemImages.mode !== 'not-loaded') bad('item images can only be not loaded'); }
}
