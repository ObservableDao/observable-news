// Standing per-source approvals, PR 1: the ledger and its offline controls (grant, renewal, withdrawal, evaluation). Nothing here collects, and nothing
// in the application reads a standing approval to make a request yet: Refresh still runs only the single-use trial path (PR 2 wires the standing path in).
//
//   state/standing-approvals.json          { kind, version: 1, homeId, revision, approvals: [record, ...] }   (the complete history, oldest first)
//   state/standing-approvals.marker.json   { kind, homeId, createdAt }: written with the first ledger, so a ledger that later goes missing is told
//                                          apart from one that was never created (an upgraded home has neither)
//
// A record is one grant of one source. At most one record per source is CURRENT (supersededBy null). A record holds:
//   granted   the scope that was displayed and confirmed, with its digest (never changed afterwards)
//   ceiling   the granted scope lowered by every narrowing since (only ever lowered; only a new grant raises it), with its digest
//   state     active | needs-review | lapsed | withdrawn
// Records are never edited, except to lower the ceiling, to change the state, and to mark one superseded by a later grant.
//
// Every change happens under the home's 'standing' lock, against the revision read under that lock, and is validated whole before an atomic
// replacement, so a withdrawal, a renewal and an evaluation cannot overwrite one another. A ledger that is unreadable, malformed, ambiguous (two current
// records for one source), inconsistent (a digest that does not match its scope, a ceiling above its grant) or for another home is refused: every
// operation fails closed and nothing is written over it. An absent ledger with no marker means no standing approval exists (no silent activation).
import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { pathIn, atomicWrite, withLock, readJson, loadConfig, rel } from './home.mjs';
import { compileItemPolicy } from '../item-restrictions.mjs';
import { PermissionRefused, featureStatus } from '../permissions.mjs';
import { identificationOf } from '../identification.mjs';
import { restrictionOf } from '../item-restrictions.mjs';
import { IDENTIFIER_RECORD, userAgentFor } from './operator-id.mjs';
import { normaliseFeedUrl } from './run-plan.mjs';
import { PROJECT_POLICY } from './project-policy.mjs';
import { holdsFor } from './fetch-state.mjs';
import { opts } from './register.mjs';
import { scopeSnapshot, scopeDigest, scopeCode, compareScopes, evidenceAge, describeScope } from './standing-scope.mjs';
import { verifyEligibility, EligibilityRefused, trialLaneFacts } from './trial-eligibility.mjs';
import { laneUnresolved } from './lane.mjs';

export const STANDING_FILE = 'state/standing-approvals.json';
export const STANDING_MARKER = 'state/standing-approvals.marker.json';
const KIND = 'observable-personal-standing-approvals', MARKER_KIND = 'observable-personal-standing-approvals-marker';
export const STATES = Object.freeze(['active', 'needs-review', 'lapsed', 'withdrawn']);
const RECORD_KEYS = ['id', 'sourceId', 'homeId', 'kind', 'grantedAt', 'state', 'stateAt', 'stateReasons', 'granted', 'ceiling', 'narrowings', 'eligibility', 'supersedes', 'supersededBy', 'supersededAt', 'withdrawnBy'];
const ID = /^[0-9a-f]{24}$/, SOURCE = /^[a-z0-9][a-z0-9-]{1,62}$/, HEX64 = /^[0-9a-f]{64}$/;
const MAX_NARROWINGS = 100;

export class StandingRefused extends Error { constructor(code, detail) { super(`standing approval refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'StandingRefused'; this.code = code; this.detail = detail || null; } }

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const iso = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString() === s;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const programVersion = () => JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
const clone = v => JSON.parse(JSON.stringify(v));

// ---- reading and validating ----
function validateLedger(ctx, v) {
  const bad = d => { throw new StandingRefused('ledger-invalid', d); };
  if (!isObj(v)) bad('not an object');
  for (const k of Object.keys(v)) if (!['kind', 'version', 'homeId', 'revision', 'approvals'].includes(k)) bad(`unknown field ${k}`);
  if (v.kind !== KIND || v.version !== 1) bad('kind or version');
  if (v.homeId !== ctx.homeId) throw new StandingRefused('ledger-for-another-home', 'this ledger belongs to a different Personal home');
  if (!Number.isInteger(v.revision) || v.revision < 1) bad('revision');
  if (!Array.isArray(v.approvals)) bad('approvals');
  const ids = new Map(), current = new Map();
  for (const r of v.approvals) {
    if (!isObj(r)) bad('record');
    for (const k of Object.keys(r)) if (!RECORD_KEYS.includes(k)) bad(`unknown record field ${k}`);
    for (const k of RECORD_KEYS) if (!(k in r)) bad(`record field ${k} missing`);
    if (!ID.test(r.id) || ids.has(r.id)) bad(`record id ${r.id}`); ids.set(r.id, r);
    if (!SOURCE.test(r.sourceId)) bad(`record ${r.id} source`);
    if (r.homeId !== ctx.homeId) throw new StandingRefused('ledger-for-another-home', `record ${r.id}`);
    if (!['grant', 'renewal'].includes(r.kind)) bad(`record ${r.id} kind`);
    if (!iso(r.grantedAt) || !iso(r.stateAt)) bad(`record ${r.id} dates`);
    if (!STATES.includes(r.state)) bad(`record ${r.id} state`);
    if (!Array.isArray(r.stateReasons) || r.stateReasons.some(x => !isObj(x) || typeof x.path !== 'string' || typeof x.detail !== 'string')) bad(`record ${r.id} stateReasons`);
    if ((r.state === 'withdrawn') !== (r.withdrawnBy !== null) || (r.withdrawnBy !== null && !['command', 'app'].includes(r.withdrawnBy))) bad(`record ${r.id} withdrawal`);
    for (const k of ['granted', 'ceiling']) {
      const g = r[k];
      if (!isObj(g) || !HEX64.test(g.digest || '') || !isObj(g.scope)) bad(`record ${r.id} ${k}`);
      if (scopeDigest(g.scope) !== g.digest) bad(`record ${r.id} ${k} digest does not match its scope`);
      if (!g.scope.source || g.scope.source.id !== r.sourceId) bad(`record ${r.id} ${k} names another source`);
    }
    for (const k of Object.keys(r.granted)) if (!['digest', 'scope'].includes(k)) bad(`record ${r.id} granted field ${k}`);
    for (const k of Object.keys(r.ceiling)) if (!['digest', 'scope', 'loweredAt'].includes(k)) bad(`record ${r.id} ceiling field ${k}`);
    if (!(r.ceiling.loweredAt === null || iso(r.ceiling.loweredAt))) bad(`record ${r.id} ceiling date`);
    if (compareScopes(r.granted.scope, r.ceiling.scope).wider) bad(`record ${r.id} ceiling is above its grant`);
    if (!Array.isArray(r.narrowings) || r.narrowings.some(n => !isObj(n) || !iso(n.at) || !HEX64.test(n.fromDigest || '') || !HEX64.test(n.toDigest || '') || !Array.isArray(n.changes))) bad(`record ${r.id} narrowings`);
    const e = r.eligibility;
    if (!isObj(e) || Object.keys(e).sort().join() !== 'approval,feedUrl,planHash,runRecord' || !HEX64.test(e.planHash) || typeof e.runRecord !== 'string' || typeof e.approval !== 'string' || typeof e.feedUrl !== 'string') bad(`record ${r.id} eligibility`);
    if (!(r.supersedes === null || ID.test(r.supersedes)) || !(r.supersededBy === null || ID.test(r.supersededBy))) bad(`record ${r.id} links`);
    if ((r.supersededBy === null) !== (r.supersededAt === null) || !(r.supersededAt === null || iso(r.supersededAt))) bad(`record ${r.id} supersession`);
    if (r.supersededBy === null) { if (current.has(r.sourceId)) throw new StandingRefused('ledger-ambiguous', `two current approvals for ${r.sourceId}`); current.set(r.sourceId, r); }
  }
  for (const r of v.approvals) {
    if (r.supersedes !== null) { const p = ids.get(r.supersedes); if (!p || p.supersededBy !== r.id || p.sourceId !== r.sourceId) bad(`record ${r.id} supersedes link`); }
    if (r.supersededBy !== null) { const n = ids.get(r.supersededBy); if (!n || n.supersedes !== r.id || n.sourceId !== r.sourceId) bad(`record ${r.id} superseded-by link`); }
  }
  return v;
}

const emptyLedger = ctx => ({ kind: KIND, version: 1, homeId: ctx.homeId, revision: 0, approvals: [] });
// { absent: true, ledger } for a home with no ledger and no marker (no standing approval exists); { absent: false, ledger } for a valid one. Throws
// StandingRefused for anything else: unreadable, invalid, ambiguous, another home's, or missing although one was created.
export function readLedger(ctx) {
  const f = ctx.resolveRead(pathIn(ctx, STANDING_FILE)), m = ctx.resolveRead(pathIn(ctx, STANDING_MARKER));
  if (!existsSync(f)) {
    if (!existsSync(m)) return { absent: true, ledger: emptyLedger(ctx) };
    let marker = null; try { marker = JSON.parse(readFileSync(m, 'utf8')); } catch { /* reported below */ }
    if (isObj(marker) && marker.homeId !== ctx.homeId) throw new StandingRefused('ledger-for-another-home', 'the ledger marker belongs to a different Personal home');
    throw new StandingRefused('ledger-missing', `a standing-approval ledger was created in this home${isObj(marker) && marker.createdAt ? ` on ${marker.createdAt}` : ''} but ${STANDING_FILE} is missing. Restore it from a backup. The program will not start a new ledger over a missing one, and no standing approval is usable meanwhile`);
  }
  let v; try { v = JSON.parse(readFileSync(f, 'utf8')); } catch { throw new StandingRefused('ledger-unreadable', `${STANDING_FILE} is not valid JSON`); }
  return { absent: false, ledger: validateLedger(ctx, v) };
}

function writeLedger(ctx, ledger) {
  validateLedger(ctx, ledger);
  atomicWrite(ctx, STANDING_FILE, ledger);
  if (!existsSync(ctx.resolveRead(pathIn(ctx, STANDING_MARKER)))) atomicWrite(ctx, STANDING_MARKER, { kind: MARKER_KIND, homeId: ctx.homeId, createdAt: new Date().toISOString() });
}

// Read, change and write under the lock. `fn(ledger, { absent, revision })` changes the copy it is given and returns { changed, ...result }.
function mutate(ctx, fn) {
  return withLock(ctx, 'standing', async () => {
    const r = readLedger(ctx), revision = r.ledger.revision, ledger = clone(r.ledger);
    const out = await fn(ledger, { absent: r.absent, revision });
    if (out && out.changed) { ledger.revision = revision + 1; writeLedger(ctx, ledger); }
    return { ...out, revision: out && out.changed ? revision + 1 : revision };
  });
}

export const currentRecord = (ledger, sourceId) => ledger.approvals.find(r => r.sourceId === sourceId && r.supersededBy === null) || null;

// ---- the current scopes ----
// The configuration with its item policy compiled, exactly as loadConfig does, for a configuration object not yet written (the configure command).
export function withItemPolicy(cfg, itemPolicyRaw) {
  const ip = compileItemPolicy(itemPolicyRaw, cfg, (code, detail) => new PermissionRefused(code, detail));
  return { ...cfg, itemPolicy: ip.policy, itemPolicyReady: ip.ready, itemPolicyDigest: ip.digest };
}
// Every configured source's current scope. { unusable: code } when the configuration cannot be loaded: then nothing is evaluated or recorded.
export function currentScopes(ctx, today, { cfg = null, identifierRecord, itemPolicyRaw } = {}) {
  const ipRaw = itemPolicyRaw !== undefined ? itemPolicyRaw : readJson(ctx, rel.itemPolicy, null);
  const idRec = identifierRecord !== undefined ? identifierRecord : readJson(ctx, IDENTIFIER_RECORD, null);
  let c; try { c = cfg ? withItemPolicy(cfg, ipRaw) : loadConfig(ctx); } catch (e) { return { unusable: e.code || 'configuration-unusable', scopes: null, cfg: null }; }
  const scopes = new Map();
  for (const s of c.sources) scopes.set(s.id, scopeSnapshot({ cfg: c, source: s, itemPolicyRaw: ipRaw, identifierRecord: idRec, asOf: today }));
  return { unusable: null, scopes, cfg: c, identifierRecord: idRec };
}

// What a current record amounts to now, without writing anything: { usable, state, reasons, narrowedSince, evidence }.
export function approvalStatus(record, scope, today) {
  if (!record) return { usable: false, state: 'none', reasons: [] };
  const age = evidenceAge(record.ceiling.scope, today);
  if (record.state !== 'active') return { usable: false, state: record.state, reasons: record.stateReasons, evidence: age };
  const cmp = compareScopes(record.ceiling.scope, scope === undefined ? null : scope);
  if (cmp.wider) return { usable: false, state: 'needs-review', reasons: cmp.changes.filter(c => c.direction === 'wider').map(c => ({ path: c.path, detail: c.detail })), evidence: age, pending: true };
  if (age.state === 'lapsed' || age.state === 'none') return { usable: false, state: 'lapsed', reasons: [{ path: 'evidence.termsArchive.retrievedAt', detail: 'terms evidence is over 24 months old (project policy)' }], evidence: age, pending: true };
  return { usable: true, state: 'active', reasons: [], narrowed: record.narrowings.length > 0 || !cmp.equal, unrecorded: !cmp.equal, evidence: age };
}

// Bring every current ACTIVE record up to date with the current scopes, in place: a narrowing lowers the ceiling at once; a widening, a restoration,
// a removed source or anything unclassified moves it to needs-review; terms evidence over the backstop moves it to lapsed. Returns what changed.
function evaluateInPlace(ledger, scopes, today, nowIso) {
  const report = [];
  for (const r of ledger.approvals) {
    if (r.supersededBy !== null || r.state !== 'active') continue;
    const scope = scopes.has(r.sourceId) ? scopes.get(r.sourceId) : null;
    const cmp = compareScopes(r.ceiling.scope, scope);
    if (cmp.wider) {
      r.state = 'needs-review'; r.stateAt = nowIso; r.stateReasons = cmp.changes.filter(c => c.direction === 'wider').map(c => ({ path: c.path, detail: c.detail }));
      report.push({ sourceId: r.sourceId, id: r.id, to: 'needs-review', changes: cmp.changes }); continue;
    }
    if (!cmp.equal) {
      const to = scopeDigest(scope);
      r.narrowings.push({ at: nowIso, fromDigest: r.ceiling.digest, toDigest: to, changes: cmp.changes.map(c => ({ element: c.element, path: c.path, detail: c.detail })) });
      if (r.narrowings.length > MAX_NARROWINGS) r.narrowings.splice(0, r.narrowings.length - MAX_NARROWINGS);
      r.ceiling = { digest: to, scope: clone(scope), loweredAt: nowIso };
      report.push({ sourceId: r.sourceId, id: r.id, to: 'narrowed', changes: cmp.changes });
    }
    const age = evidenceAge(r.ceiling.scope, today);
    if (age.state === 'lapsed' || age.state === 'none') {
      r.state = 'lapsed'; r.stateAt = nowIso; r.stateReasons = [{ path: 'evidence.termsArchive.retrievedAt', detail: age.state === 'none' ? 'no reviewed terms evidence date' : `terms evidence reviewed ${age.retrievedAt} is over 24 months old (project policy)` }];
      report.push({ sourceId: r.sourceId, id: r.id, to: 'lapsed', changes: [] });
    }
  }
  return report;
}

// Evaluate and persist, under the lock, from the home as it is when the lock is held (never from scopes read before it). Returns { absent } for a
// home with no ledger (nothing is created), { unusable } when the configuration cannot be loaded (nothing is written), or { report }.
export function evaluateStanding(ctx, { now = Date.now() } = {}) {
  return mutate(ctx, async (ledger, { absent }) => {
    if (absent) return { changed: false, absent: true, report: [] };
    const report = evaluateIn(ctx, ledger, now);
    if (report.unusable) return { changed: false, unusable: report.unusable, report: [] };
    return { changed: report.length > 0, report };
  });
}
// The evaluation itself, on a ledger read under the lock. Scopes are computed here, from the files as they are now.
function evaluateIn(ctx, ledger, now) {
  if (!ledger.approvals.some(r => r.supersededBy === null && r.state === 'active')) return [];
  const today = isoDay(now), cur = currentScopes(ctx, today);
  if (cur.unusable) { const r = []; r.unusable = cur.unusable; return r; }
  return evaluateInPlace(ledger, cur.scopes, today, new Date(now).toISOString());
}

// A change to the files a standing approval is evaluated against (the configuration, the identifier record), committed coherently with the ledger.
// Everything happens under the home's 'standing' lock, which every grant, renewal, withdrawal and evaluation also takes, so none of them can run
// between these steps:
//   1. evaluate the home AS IT IS NOW and persist the result (a narrowing already on disk, e.g. a permission that lapsed by date, is recorded first);
//   2. write the change (`write`, one atomic file replacement);
//   3. evaluate the home again, now including the change, and persist the result.
// Interrupted after 1: the change was not written; the ledger matches the files. Interrupted after 2: the change is on disk and the ledger reflects the
// state before it; the next evaluation (any command, and in PR 2 every collection) classifies the change against the ceiling, a narrowing lowers it
// and a widening or restoration needs review. No narrowing can be lost, because the state before the change was recorded before it was replaced.
// A ledger that cannot be read refuses the whole change (nothing is written). With no ledger, only the write happens and no ledger is created.
export function commitHomeChange(ctx, { now = Date.now(), write }) {
  if (typeof write !== 'function') return Promise.reject(new StandingRefused('bad-change'));
  return withLock(ctx, 'standing', async () => {
    const r = readLedger(ctx);
    let ledger = clone(r.ledger), revision = ledger.revision;
    const persist = report => { if (report.length) { ledger.revision = ++revision; writeLedger(ctx, ledger); ledger = clone(ledger); } };
    const before = r.absent ? [] : evaluateIn(ctx, ledger, now);
    if (!before.unusable) persist(before);
    write();
    const after = r.absent ? [] : evaluateIn(ctx, ledger, now);
    if (!after.unusable) persist(after);
    return { before: before.unusable ? { unusable: before.unusable } : before, after: after.unusable ? { unusable: after.unusable } : after, revision };
  });
}

// ---- granting ----
const sameLimitProfile = (a, b) => ['maxBytes', 'timeoutMs', 'maxRedirects', 'globalMinSpacingMs', 'originBatchMinutes', 'defaultBackoffMinutes'].every(k => a[k] === b[k]);

// Everything a grant (or renewal) of `sourceId` would record, checked against every precondition, and the text the person reads. Reads only.
// mode 'grant': the source has no usable approval (none, withdrawn, needs review or lapsed). mode 'renew': it has one that is not withdrawn.
export function prepareGrant(ctx, sourceId, { now = Date.now(), mode = 'grant' } = {}) {
  const no = (code, detail) => { throw new StandingRefused(code, detail); };
  if (ctx.fictionalPreview) no('preview-home', 'standing approvals exist only in the real Personal home');
  if (!['grant', 'renew'].includes(mode)) no('bad-mode');
  const { ledger } = readLedger(ctx);
  const today = isoDay(now), cur = currentScopes(ctx, today);
  if (cur.unusable) no('configuration-unusable', cur.unusable);
  const s = cur.cfg.sources.find(x => x.id === sourceId);
  if (!s) no('unknown-source', sourceId);
  const scope = cur.scopes.get(sourceId), digest = scopeDigest(scope);
  const urls = (s.scope && s.scope.feedUrls) || [];
  if (urls.length !== 1) no('feed-address-not-usable', 'exactly one reviewed feed address is required');
  let feed; try { feed = normaliseFeedUrl(urls[0]); } catch (e) { no('feed-address-not-usable', e.message); }
  if (feed !== urls[0]) no('feed-address-not-usable', 'not in normal form');
  const st = featureStatus(s, 'auto-refresh', opts(cur.cfg, today));
  if (!st.available) no('fetch-or-read-display-not-effective', st.missing.map(m => `${m.purpose}: ${m.reason}`).join('; '));
  const req = identificationOf(s);
  if (!req) no('identification-unresolved');
  if (!restrictionOf(s)) no('item-restrictions-undeclared');
  let ua; try { ua = userAgentFor(cur.identifierRecord, programVersion(), req); } catch (e) { no('identifier-not-usable', e.code || e.message); }
  const L = scope.limits, P = PROJECT_POLICY;
  if (!(L.minIntervalMinutes >= P.minFeedIntervalMinutes && L.globalMinSpacingMs >= P.minSpacingMs && L.originBatchMinutes >= P.originBatchMinutes && L.maxRedirects === 0)) no('below-project-policy');
  const held = holdsFor(ctx, [s])[s.id];
  if (held) no('source-or-origin-held', `${held.scope} hold: ${held.code}${held.httpStatus ? ` (HTTP ${held.httpStatus})` : ''}${held.at ? ` since ${held.at}` : ''}; clear it with a reviewed basis first`);
  const age = evidenceAge(scope, today);
  if (age.state === 'none') no('no-reviewed-terms-evidence-date', 'the reviewed record has no archived terms copy with a retrieval date');
  if (age.state === 'lapsed') no('terms-evidence-over-24-months', `reviewed ${age.retrievedAt}; project policy: re-read the terms and update the reviewed record before granting`);
  const origin = new URL(feed).origin;
  for (const r of ledger.approvals) {
    if (r.supersededBy !== null || r.sourceId === sourceId || r.state !== 'active') continue;
    if (!r.ceiling.scope.endpoints.feeds.some(u => { try { return new URL(u).origin === origin; } catch { return false; } })) continue;
    if (r.ceiling.scope.identification.requirement !== req || !sameLimitProfile(r.ceiling.scope.limits, L)) no('same-origin-mismatch', `${r.sourceId} on ${origin} has a different identification requirement or limit profile; align them or withdraw one`);
  }
  let elig; try { elig = verifyEligibility(ctx, sourceId, feed); } catch (e) { if (e instanceof EligibilityRefused) no('no-verified-trial', e.message); throw e; }
  // A pass-through lane (BBC News) gets no standing approval while its trial shows what the lane cannot show as supplied (embedded branding, item
  // images, descriptions text cannot carry), or recorded no structure at all: those wait for Dream's decision.
  if (s.lane === 'pass-through') { const why = laneUnresolved(trialLaneFacts(ctx, elig, sourceId), s.scope && s.scope.laneBranding); if (why.length) no('lane-structure-unresolved', `${why.join('; ')}. A standing approval waits for Dream's decision.`); }
  const prev = currentRecord(ledger, sourceId), prevStatus = approvalStatus(prev, scope, today);
  if (mode === 'grant' && prevStatus.usable) no('already-active', 'this source already has an active standing approval; use renew to re-confirm it');
  if (mode === 'renew' && (!prev || prev.state === 'withdrawn')) no('nothing-to-renew', 'there is no standing approval to renew; use grant');
  const changes = prev ? compareScopes(prev.ceiling.scope, scope).changes : null;
  const eligibility = { runRecord: elig.runRecord, planHash: elig.planHash, approval: elig.approval, feedUrl: feed };
  return { sourceId, mode, scope, digest, code: scopeCode(digest), ledgerRevision: ledger.revision, previousId: prev ? prev.id : null, eligibility, exampleUserAgent: ua,
    text: describeScope(scope, { digest, today, eligibility, exampleUserAgent: ua, changes }) };
}

// Record exactly the scope that was displayed. Under the lock: the ledger must still be at the revision that was read, every precondition must still
// hold, and the scope computed afresh must have the displayed digest. Otherwise nothing is recorded and StandingRefused says why
// ('approvals-changed-while-open' or 'scope-changed-while-open', the latter carrying the new preparation to show).
export function confirmGrant(ctx, prepared, typedId, { now = Date.now() } = {}) {
  if (typedId !== prepared.sourceId) return Promise.reject(new StandingRefused('typed-id-does-not-match', 'type the source id exactly to confirm; nothing was recorded'));
  return mutate(ctx, async (ledger, { revision }) => {
    if (revision !== prepared.ledgerRevision) throw new StandingRefused('approvals-changed-while-open', 'the standing approvals changed while this was open; nothing was recorded');
    const fresh = prepareGrant(ctx, prepared.sourceId, { now, mode: prepared.mode });
    if (fresh.digest !== prepared.digest) { const e = new StandingRefused('scope-changed-while-open', 'the reviewed record changed while this was open; nothing was recorded'); e.prepared = fresh; throw e; }
    const nowIso = new Date(now).toISOString();
    evaluateIn(ctx, ledger, now);   // other approvals brought up to date in the same write, from the files as they are under the lock
    const prev = currentRecord(ledger, prepared.sourceId);
    if ((prev ? prev.id : null) !== prepared.previousId) throw new StandingRefused('approvals-changed-while-open');
    const id = randomBytes(12).toString('hex');
    if (prev) { prev.supersededBy = id; prev.supersededAt = nowIso; }
    ledger.approvals.push({ id, sourceId: prepared.sourceId, homeId: ctx.homeId, kind: prepared.mode === 'renew' ? 'renewal' : 'grant', grantedAt: nowIso, state: 'active', stateAt: nowIso, stateReasons: [],
      granted: { digest: prepared.digest, scope: clone(prepared.scope) }, ceiling: { digest: prepared.digest, scope: clone(prepared.scope), loweredAt: null }, narrowings: [],
      eligibility: { ...prepared.eligibility }, supersedes: prev ? prev.id : null, supersededBy: null, supersededAt: null, withdrawnBy: null });
    return { changed: true, id, sourceId: prepared.sourceId, digest: prepared.digest };
  });
}

// Withdraw the current approval of `sourceId` (active, needs review or lapsed). Works whatever the configuration's state.
export function withdrawStanding(ctx, sourceId, { now = Date.now(), by = 'command' } = {}) {
  if (!['command', 'app'].includes(by)) return Promise.reject(new StandingRefused('bad-withdrawal-route'));
  return mutate(ctx, async ledger => {
    const r = currentRecord(ledger, sourceId);
    if (!r) throw new StandingRefused('no-standing-approval', sourceId);
    if (r.state === 'withdrawn') throw new StandingRefused('already-withdrawn', sourceId);
    const nowIso = new Date(now).toISOString();
    r.state = 'withdrawn'; r.stateAt = nowIso; r.stateReasons = [{ path: 'withdrawal', detail: `withdrawn by Dream (${by})` }]; r.withdrawnBy = by;
    return { changed: true, id: r.id, sourceId };
  });
}

// The approvals, after an evaluation (which only ever narrows or moves an approval out of active), one summary per current record. Content-free.
export async function listStanding(ctx, { now = Date.now() } = {}) {
  const ev = await evaluateStanding(ctx, { now });
  const { absent, ledger } = readLedger(ctx), today = isoDay(now), cur = currentScopes(ctx, today);
  const rows = ledger.approvals.filter(r => r.supersededBy === null).map(r => {
    const s = approvalStatus(r, cur.scopes ? cur.scopes.get(r.sourceId) : undefined, today);
    return { sourceId: r.sourceId, id: r.id, state: cur.unusable && r.state === 'active' ? 'not usable now (configuration unusable)' : s.state, usable: !cur.unusable && s.usable, since: r.grantedAt, kind: r.kind,
      narrowings: r.narrowings.length, reasons: s.reasons, evidence: s.evidence, ceiling: scopeCode(r.ceiling.digest), history: ledger.approvals.filter(x => x.sourceId === r.sourceId).length };
  });
  return { absent, revision: ledger.revision, rows, evaluation: ev, configurationUnusable: cur.unusable };
}

// ---- PR 2: the standing approval at run time (read by the gates; nothing here makes a request) ----
// Whether the approval `approvalId` still authorises source `sourceId`, from the files as they are now: the current record must be that approval,
// active, with the current scope within its ceiling and the terms evidence inside the backstop. Returns { ok: true, record, scope } or { ok: false, code }.
// The codes say which: 'approval-withdrawn', 'approval-replaced', 'approval-needs-review', 'approval-lapsed', 'approval-not-active', 'ledger-*'.
export function standingAuthorises(ctx, sourceId, approvalId, now = Date.now()) {
  let ledger; try { ({ ledger } = readLedger(ctx)); } catch (e) { return { ok: false, code: e.code || 'ledger-unusable' }; }
  const r = currentRecord(ledger, sourceId);
  if (!r) return { ok: false, code: 'approval-withdrawn' };
  if (r.id !== approvalId) return { ok: false, code: 'approval-replaced' };
  if (r.state === 'withdrawn') return { ok: false, code: 'approval-withdrawn' };
  const today = isoDay(now), cur = currentScopes(ctx, today);
  if (cur.unusable) return { ok: false, code: 'configuration-unusable' };
  const scope = cur.scopes.get(sourceId), st = approvalStatus(r, scope, today);
  if (!st.usable) return { ok: false, code: st.state === 'needs-review' ? 'approval-needs-review' : st.state === 'lapsed' ? 'approval-lapsed' : `approval-${st.state}` };
  return { ok: true, record: r, scope: scope || null, cfg: cur.cfg, unrecordedNarrowing: st.unrecorded === true };
}
// May material ALREADY retrieved for a source under `approvalId` still be processed, committed or shown (gates 2, 3 and 4)? The approval as above, and
// no publisher hold or review on the source or its origin (a cessation answer, a redirect, a back-off beyond the supported bound, or an unreadable
// retrieval state). Intervals, budgets and the deadline are network matters and never decide this. The identifier is a network matter too: material
// retrieved under a valid identifier is not invalidated by a later identifier change, unless that change makes the approval need review.
export function standingContentAuthorised(ctx, sourceId, approvalId, now = Date.now()) {
  const a = standingAuthorises(ctx, sourceId, approvalId, now);
  if (!a.ok) return a;
  const s = a.cfg.sources.find(x => x.id === sourceId), h = s ? holdsFor(ctx, [s])[sourceId] : null;
  if (h) return { ok: false, code: /^suspended/.test(h.code) ? 'suspended-by-publisher-answer' : 'manual-review-required', hold: h };
  return a;
}
// Evaluate and persist the ledger while the CALLER already holds the 'standing' lock (the commit of a standing batch takes it, then 'state').
// A narrowing lowers the ceiling and a widening moves to needs review, so a detected narrowing or expiry can never be reversed silently. No ledger: nothing.
export function evaluateUnderHeldLock(ctx, now = Date.now()) {
  const r = readLedger(ctx);
  if (r.absent) return { absent: true, report: [] };
  const ledger = clone(r.ledger), report = evaluateIn(ctx, ledger, now);
  if (report.unusable) return { unusable: report.unusable, report: [] };
  if (report.length) { ledger.revision = r.ledger.revision + 1; writeLedger(ctx, ledger); }
  return { report };
}
