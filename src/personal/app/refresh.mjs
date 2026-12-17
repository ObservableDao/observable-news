// P3 refresh: fetch (through the injected transport only), validate with the shared collector, then decide EVERY item against the CURRENT
// permissions. Retainable items go to the persisted store through the P2 guards; transient-only items are returned to the caller and are never
// written anywhere. A source that fails leaves the store as it was; nothing is restored from an earlier run. Permission changes are applied
// first (sweep), so a withdrawn or expired item cannot survive a refresh, and a failed refresh cannot bring one back.
import { readLane } from './lane.mjs';
import { createHash } from 'node:crypto';
import { collect, emptyState } from '../../ingest/collect.mjs';
import { NO_ITEM_POLICY, decideItem } from '../../ingest/item-policy.mjs';
import { loadSignals } from '../../ingest/revisions.mjs';
import { NO_HOLDS } from '../../sources/holds.mjs';
import { admit, sweep, guardPersist } from '../retention.mjs';
import { viewItem, featureStatus, FEATURES } from '../permissions.mjs';
import { derivedRegister, derivedSource, opts } from './register.mjs';
import { needsItemPolicy } from '../item-restrictions.mjs';
import { decideStored, decideTransient, hasProvenance, narrowStored } from '../item-level.mjs';
import { decisionDigest } from './decision.mjs';
import { atomicWrite, loadConfig, loadStore, loadUser, loadHealth, rel, withLock, withLockWaiting } from './home.mjs';
import { FETCH_STATE_FILE, updateFetchState } from './fetch-state.mjs';

export const NO_SIGNALS = loadSignals({ version: 1, sources: {} });
export const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const byId = cfg => Object.fromEntries(cfg.sources.map(s => [s.id, s]));

// Persist the store only after every persistent artefact in it has passed the guards for the current permissions.
export function persistStore(ctx, store, cfg, O) {
  const S = byId(cfg);
  guardPersist('snapshot', store.items, S, O);
  guardPersist('search-index', store.searchIndex, S, O, store);
  guardPersist('news-state', { itemIds: store.items.map(i => i.id) }, S, O, store);
  store.snapshots = [];   // generations are tracked by build/current.json; the store keeps no snapshot history
  atomicWrite(ctx, rel.store, store);
}

// Item-level restrictions, applied to what is already kept. A source whose item restrictions are policy-required keeps an item only as far as the item's
// OWN decision allows (its organisation, matched against the CURRENT policy): the decision is made again here, on every sweep, from the minimum provenance
// the record carries. An item that is no longer allowed is removed with everything derived from it (index entries, news-state and snapshot references,
// group membership, and the wording a bookmark holds for it); one allowed less than before loses exactly what it no longer allows. A record with no usable
// provenance cannot be decided and is removed. This runs with every permission sweep (a refresh, a build, a change of the configuration or of the item
// policy), so a withdrawal takes effect at once and the retention period is never a grace period. Returns counts only.
export function sweepItemLevel(store, cfg, O, now = Date.now()) {
  const S = byId(cfg), policy = cfg.itemPolicy || NO_ITEM_POLICY, rep = { removed: 0, narrowed: 0, strippedBookmarkWording: 0, byReason: {} };
  const gone = new Set(), keep = [], count = r => { rep.byReason[r] = (rep.byReason[r] || 0) + 1; };
  for (const i of store.items) {
    const s = S[i.source]; if (!s) { keep.push(i); continue; }   // the permission sweep owns unknown sources
    const r = decideStored(i, s, derivedSource(s, O), policy, now);
    if (r.drop) { gone.add(i.id); rep.removed++; count(r.drop); continue; }
    if (r.changed) { rep.narrowed++; count('narrowed'); }
    keep.push(r.rec);
  }
  store.items = keep;
  if (gone.size) {
    store.searchIndex = store.searchIndex.filter(e => !gone.has(e.id));
    for (const sn of store.snapshots) sn.itemIds = sn.itemIds.filter(id => !gone.has(id));
    store.newsState.itemIds = store.newsState.itemIds.filter(id => !gone.has(id));
    const byItem = new Map(keep.map(i => [i.id, i]));
    store.groups = store.groups.map(g => ({ ...g, members: g.members.filter(m => !gone.has(m)) })).filter(g => { const ok = g.members.length >= 2; if (!ok) for (const m of g.members) if (byItem.has(m)) byItem.get(m).group = null; return ok; });
  }
  // A narrowed item that lost its fingerprint or group data leaves its group too.
  for (const i of keep) if (i.group === null && store.groups.some(g => g.members.includes(i.id))) store.groups = store.groups.map(g => ({ ...g, members: g.members.filter(m => m !== i.id) }));
  // A group left with fewer than two members is dissolved, and no remaining item refers to it.
  const live = new Set(); store.groups = store.groups.filter(g => { const ok = g.members.length >= 2; if (ok) live.add(g.id); return ok; });
  for (const i of keep) if (i.group && !live.has(i.group)) i.group = null;
  // Bookmarks keep the person's own link, note and tags. The publisher's wording a bookmark holds follows the same item decision, decided from the
  // provenance the bookmark itself carries (the item may be long gone from the store). No usable provenance for a policy-required source: no wording.
  for (const b of store.bookmarks) {
    const s = S[b.source]; if (!s) continue;
    if (!needsItemPolicy(s)) { if (b.org !== undefined || b.orgFrom !== undefined) { delete b.org; delete b.orgFrom; } continue; }
    let strip = !!b.headline && (gone.has(b.itemId) || !hasProvenance(b) || !policy.sources.has(s.id));
    if (!strip && b.headline) { const d = decideItem({ source: derivedSource(s, O), org: b.org, orgFrom: b.orgFrom, policy, now }); strip = d.decision !== 'allow' || !!narrowStored({}, d.rights).drop; }
    if (strip) { if (b.headline) rep.strippedBookmarkWording++; b.headline = null; b.wordingExpiresAt = null; }
    if (!b.headline) { delete b.org; delete b.orgFrom; }   // provenance is kept only to decide wording that is still held
  }
  return rep;
}

// Validators (ETag, Last-Modified) are kept only for a source that keeps its stories and holds some right now: a "not modified" answer is only
// useful if there is a kept copy to fall back on. A reading-only source (its stories are shown, never kept), a source whose keeping was withdrawn
// or has expired, and one whose kept stories were deleted therefore have none, and are fetched in full every time. `pend` holds the validators the
// transport saw on 200 answers in this refresh; they are kept only for a source that was read successfully and now keeps stories. Called under the
// state lock, so a deletion cannot interleave. Returns true if the file changed.
export function syncValidators(ctx, { store, cfg, O, result = {}, pend = {} }) {
  const S = byId(cfg), keeps = id => !!S[id] && featureStatus(S[id], 'local-retention', O).available && store.items.some(i => i.source === id);
  return updateFetchState(ctx, st => {   // the CURRENT file, under the retrieval-state lock (fetch-state.mjs): a reservation made meanwhile is never lost
    let changed = false;
    for (const [id, v] of Object.entries(st.sources)) if (v && (v.etag !== undefined || v.lastModified !== undefined) && !keeps(id)) { delete v.etag; delete v.lastModified; changed = true; }
    for (const [id, v] of Object.entries(pend)) {
      const r = result.sources && result.sources[id];
      if (!(r && r.status === 'ok' && r.fetched > 0 && keeps(id))) continue;
      const cur = st.sources[id] || (st.sources[id] = {});
      if (v.etag) cur.etag = v.etag; else delete cur.etag;
      if (v.lastModified) cur.lastModified = v.lastModified; else delete cur.lastModified;
      changed = true;
    }
    return changed;
  });
}

// Apply the permissions as they stand on `now` to everything retained, and persist. Returns the sweep report.
export function reconcileStore(ctx, now = Date.now()) {
  const cfg = loadConfig(ctx), store = loadStore(ctx), O = opts(cfg, isoDate(now));
  const rep = sweep(store, byId(cfg), O); rep.itemLevel = sweepItemLevel(store, cfg, O, now);
  persistStore(ctx, store, cfg, O);
  syncValidators(ctx, { store, cfg, O });
  return rep;
}


// A source's minimum retrieval interval, from its last attempt (health.json): the time it may be requested again, or null when it may be now. Used by
// refresh() below and, read-only, by the interface's readiness (U1), so the two cannot disagree.
export function intervalWait(s, health, now) {
  const last = health && health.sources && health.sources[s.id] && health.sources[s.id].lastAttemptMs;
  const gap = ((s.scope && s.scope.minRefreshMinutes) || 0) * 60_000;
  return last && now - last < gap ? new Date(last + gap).toISOString() : null;
}

// `force` asks for an update now; it can never override a source's minimum retrieval interval (a mandatory publisher condition).
// Standing collection (PR 2) adds two gates and keeps the trial path exactly as it was when they are absent:
//   - `contentGate(sourceId)`: asked by the shared collector IMMEDIATELY before it parses a source's response (gate 2; review of PR #65, finding C: it
//     was asked when the response arrived, and the collector parses only after every response of the batch is in, so a withdrawal in between was
//     missed); anything but true leaves that response unparsed, and nothing of it is kept or shown;
//   - `commitGate.decide(commitAt)`: asked at commit (gate 3) under the 'standing' lock and then the 'state' lock, in that order (nothing takes them
//     the other way round, so no deadlock), so no withdrawal or configuration change can land between the decision and the write. It returns
//     a Map of sourceId -> reason for every source whose material may not be committed; their items are neither kept nor handed over.
// `transport.attempted(sourceId)`, when the transport has it: whether a request for that source actually left. A source that never reached the network
// (deferred by the start cut-off, refused locally) gets no attempt time, so no interval is started for it (finding E).
// `refreshStartedAt`: the start of the whole Refresh, recorded as the last successful refresh when this batch read a source (one definition for
// every batch of a Refresh).
export async function refresh(ctx, { transport, now = Date.now(), only = null, clock = null, contentGate = null, commitGate = null, refreshStartedAt = null, mono = undefined } = {}) {   // `only`: a Set of source ids, so a run can be limited to the sources of an approved plan
  if (!transport || typeof transport.get !== 'function') throw new Error('refresh needs an injected transport (P3 allows only fictional fixtures)');
  return withLock(ctx, 'refresh', async () => {
    // Phase 1: decide from the current configuration, fetch and collect. Nothing is written. The decisions used are remembered as a digest.
    const asOf = isoDate(now), cfg = loadConfig(ctx), user = loadUser(ctx), health0 = loadHealth(ctx);
    const D0 = decisionDigest(cfg, user, asOf);
    const O = opts(cfg, asOf), S = byId(cfg);
    const result = { at: new Date(now).toISOString(), sources: {}, transient: [] };
    const subscribed = cfg.sources.filter(s => user.subscriptions[s.id] === true && (!only || only.has(s.id)));
    const canFetch = new Set();
    for (const s of subscribed) {
      const st = featureStatus(s, 'auto-refresh', O);
      if (!st.available) { result.sources[s.id] = { status: 'unavailable', reason: st.missing.map(m => `${m.purpose}: ${m.reason}`).join('; ') }; continue; }
      const wait = intervalWait(s, health0, now);
      if (wait) { result.sources[s.id] = { status: 'skipped', reason: 'minimum retrieval interval not yet reached', nextAllowedAt: wait }; continue; }
      canFetch.add(s.id);
    }
    const register = derivedRegister(cfg, asOf, canFetch);
    // Requests go out in the order of `only` when it is given (a standing batch lists its feeds least recently attempted first), not the configuration's.
    if (only) { const order = [...only]; register.sources = [...register.sources].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); }
    const scratch = emptyState(ctx.stamp());   // never persisted: the store is the only retained record
    // A pass-through lane keeps the response it was given, in memory, to read it itself at commit (lane.mjs): the same single request.
    const laneBodies = new Map(), laneIds = new Set(subscribed.filter(s => s.lane === 'pass-through').map(s => s.id));
    const fetchSource = async src => { const res = await transport.get(src.feeds[0].url); if (laneIds.has(src.id) && res && res.status === 200 && res.body != null) laneBodies.set(src.id, res.body); return res; };
    const refusedBeforeParsing = new Map();
    // Gate 2 (standing collection only): immediately before a response is parsed, the approval and holds (contentGate), AND the source's effective
    // processing permissions as they stand NOW. The collector parses with the register, item policy and permissions read when the batch started; if
    // anything that decides how this source's material is processed has changed since (read-display, local retention or any other right withdrawn or
    // expired by date, the item policy, the subscription), the response is not parsed under the superseded decision (final review of #65, B). An
    // identifier change, a running interval or the deadline are not processing permissions and do not stop it.
    const clockNow = () => (typeof clock === 'function' ? Number(clock()) || now : now);
    const profileOf = (cfgX, userX, day, id) => {
      const s = cfgX.sources.find(x => x.id === id); if (!s) return null;
      const Ox = opts(cfgX, day);
      return JSON.stringify({ source: derivedSource(s, Ox), features: Object.keys(FEATURES).map(f => [f, featureStatus(s, f, Ox).available]), permissions: s.permissions, itemPolicy: cfgX.itemPolicy || null, subscribed: userX.subscriptions[id] === true });
    };
    const startProfiles = contentGate ? new Map([...canFetch].map(id => [id, profileOf(cfg, user, asOf, id)])) : null;
    const processingNow = id => { try { return profileOf(loadConfig(ctx), loadUser(ctx), isoDate(clockNow()), id) === startProfiles.get(id) ? true : 'permissions-changed-before-processing'; } catch { return 'configuration-unusable'; } };
    const admitResponse = contentGate ? async src => {
      const g = await contentGate(src.id);
      if (g !== true) { refusedBeforeParsing.set(src.id, (g && g.code) || 'not-authorised'); return false; }
      const p = processingNow(src.id);
      if (p !== true) { refusedBeforeParsing.set(src.id, p); return false; }
      return true;
    } : undefined;
    const r = await collect({ register, state: scratch, fetchSource, now, itemPolicy: cfg.itemPolicy || NO_ITEM_POLICY, signals: NO_SIGNALS, holds: NO_HOLDS, stamp: ctx.stamp(), admitResponse });
    // Phase 2: commit, under the state lock, only if the decisions are still the ones the content was produced under. Otherwise nothing is
    // written and the person's later change (a withdrawal, a deletion, a subscription change) stands.
    const stateLock = fn => (commitGate ? withLockWaiting(ctx, 'state', fn, 3000, mono) : withLock(ctx, 'state', fn));
    const commit = () => stateLock(async () => {
      const denied = commitGate ? await commitGate.decide(Math.max(now, typeof clock === 'function' ? Number(clock()) || now : now)) : new Map();
      for (const [id, why] of refusedBeforeParsing) if (!denied.has(id)) denied.set(id, why);
      const cfg2 = loadConfig(ctx), user2 = loadUser(ctx);
      // Collection can take time, and permission or retention dates end at midnight: the commit is decided as of the time it happens, not of the run's start.
      // If the date has moved on and anything that decides what may be kept differs, nothing is written; otherwise it is committed under the later date.
      const commitAt = Math.max(now, typeof clock === 'function' ? Number(clock()) || now : now), asOf2 = isoDate(commitAt);
      if (decisionDigest(cfg2, user2, asOf) !== D0 || decisionDigest(cfg2, user2, asOf2) !== D0) return { superseded: true, at: result.at, sources: {}, transient: [], notParsed: [...refusedBeforeParsing.keys()], quarantine: r.state.quarantine };
      const O = opts(cfg2, asOf2), S = byId(cfg2);
      const store = loadStore(ctx), health = loadHealth(ctx);
      result.swept = sweep(store, S, O); result.swept.itemLevel = sweepItemLevel(store, cfg2, O, commitAt);
      const perSource = {};
      for (const it of Object.values(r.state.items)) {
        const s = S[it.sourceId]; if (!s || !it.title || !canFetch.has(s.id) || denied.has(s.id)) continue;
        const item = { id: it.id, title: it.title, summary: it.excerpt || '', url: it.url, publishedAt: it.publishedAt };
        const v = viewItem(item, s, O);
        const c = perSource[s.id] = perSource[s.id] || { fetched: 0, stored: 0, transient: 0 };
        c.fetched++;
        if (v.retainable) {
          // A policy-required source's item is kept only under its own decision (its organisation against the current policy), with the minimum provenance to decide it again.
          const dec = needsItemPolicy(s) ? decideItem({ source: derivedSource(s, O), org: it.org ?? null, orgFrom: it.orgFrom ?? null, policy: cfg2.itemPolicy || NO_ITEM_POLICY, now: commitAt }) : null;
          const a = admit(store, item, s, O, dec); if (a.stored) c.stored++;
        }
        else if (v.headline && s.lane === 'pass-through') continue;   // a lane is shown from its own reading of the response (below), never from the shared normalisation
        else if (v.headline) {
          // A reading-only story is decided item by item too, and carries its provenance IN MEMORY ONLY (never written), so the interface can decide it again.
          const t = { id: it.id, source: s.id, title: v.headline, excerpt: v.excerpt, url: v.url, publishedAt: it.publishedAt };
          const ok = needsItemPolicy(s) ? decideTransient({ ...t, org: it.org ?? null, orgFrom: it.orgFrom ?? null }, s, derivedSource(s, O), cfg2.itemPolicy || NO_ITEM_POLICY, commitAt) : t;
          if (ok) { c.transient++; result.transient.push(ok); }
        }
      }
      const tried = id => typeof transport.attempted !== 'function' || transport.attempted(id) === true;
      for (const id of canFetch) {
        const meta = r.state.sources[id] || {};
        const prev = health.sources[id] || {};
        // A source whose request never left keeps its previous attempt time: no interval starts for a request that was not made.
        const attempt = tried(id) ? { lastAttemptMs: now, lastAttempt: result.at } : { lastAttemptMs: prev.lastAttemptMs || null, lastAttempt: prev.lastAttempt || null };
        if (denied.has(id)) {   // retrieved (or attempted) under an approval that no longer stands: nothing from it is kept or shown
          health.sources[id] = { ...attempt, lastOk: prev.lastOk || null, error: denied.get(id), failStreak: prev.failStreak || 0 };
          result.sources[id] = { status: 'cancelled', reason: denied.get(id) }; continue;
        }
        const ok = meta.health === 'ok';
        health.sources[id] = { ...attempt, lastOk: ok ? result.at : prev.lastOk || null, error: ok ? null : (meta.lastError || 'no response'), failStreak: meta.failStreak || 0 };
        result.sources[id] = ok ? { status: 'ok', ...(perSource[id] || { fetched: 0, stored: 0, transient: 0 }) } : { status: 'error', reason: meta.lastError || 'no response' };
        // The lane: its stories from its own reading of the response, in the feed's order, in memory only; its structure counts go into the record.
        const ls = S[id];
        if (ok && ls && ls.lane === 'pass-through' && laneBodies.has(id) && featureStatus(ls, 'read-headlines', O).available) {
          let lr = null; try { lr = readLane(laneBodies.get(id), ls); } catch { lr = null; }
          if (lr) {
            lr.items.forEach((x, i) => result.transient.push({ id: `${id}:${i + 1}:${createHash('sha256').update(`${x.url || ''}\0${x.title}`).digest('hex').slice(0, 16)}`, source: id, lane: 'pass-through', position: i + 1, title: x.title, description: x.description, url: x.url, partial: x.partial, channelImage: lr.channelImage }));
            result.sources[id] = { ...result.sources[id], transient: lr.items.length, lane: lr.facts };
          }
        }
      }
      persistStore(ctx, store, cfg2, O);
      // Committed. What follows is bookkeeping: if it fails, the commit stands and the failure is reported with the result, never in place of it
      // (finding D: a later failure must not hide committed material from the final build).
      result.committed = true;
      try {
        syncValidators(ctx, { store, cfg: cfg2, O, result, pend: typeof transport.takeValidators === 'function' ? transport.takeValidators() : {} });
        if ([...canFetch].some(id => result.sources[id].status === 'ok')) health.lastSuccessfulRefresh = refreshStartedAt ? new Date(refreshStartedAt).toISOString() : result.at;
        atomicWrite(ctx, rel.health, health);
      } catch (e) { if (!commitGate) throw e; result.bookkeepingError = e.code || e.message || 'error'; }
      result.quarantine = r.state.quarantine;
      result.digest = D0;
      return result;
    });
    return commitGate ? withLockWaiting(ctx, 'standing', commit, 3000, mono) : commit();
  });
}
