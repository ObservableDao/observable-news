// P3 local server. Binds only to 127.0.0.1; validates Host, Origin and Sec-Fetch-Site; needs a per-launch token for every state change;
// serves only the live generation through the P1 path safeguards; sets a strict CSP and no-store caching; no analytics, fonts or third-party requests.
// Permissions are re-checked whenever the state is recomputed (every request whose inputs changed, compared by content for the small control files): when they changed since the live generation was made (or the configuration is unusable) the
// generation and every content-bearing workspace path are removed at once, retained material is swept, and content routes answer "updating"
// until a generation made under the decisions now in force replaces it.
import { laneBrandingState } from './lane.mjs';
import http from 'node:http';
import { readFileSync, existsSync, lstatSync, statSync } from 'node:fs';
import { join, sep, extname } from 'node:path';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { loadConfig, loadStore, loadUser, saveUser, loadHealth, atomicWrite, rel, pathIn, withLock } from './home.mjs';
import { refresh, reconcileStore, persistStore, isoDate } from './refresh.mjs';
import { adoptTransient, adoptRun } from './transient-handoff.mjs';
import { acquireCollectionLock, holdsCollection } from './collection-lock.mjs';
import { disableRefreshOnOpen, REFRESH_ON_OPEN_FILE } from './refresh-on-open.mjs';
import { STANDING_FILE, STANDING_MARKER, standingContentAuthorised, withdrawStanding, readLedger, currentRecord, approvalStatus, currentScopes } from './standing-ledger.mjs';
import { buildGeneration, retireGenerations, currentGeneration, generationDir, readMaps, readTaxonomy, realRunner, presentationRevision } from './build.mjs';
import { categoryFor, kickerHtml, sectionIndex } from './category.mjs';
import { decisionDigest } from './decision.mjs';
import { readShellTemplate, readShellAsset, verifyStoredShell, MAIN_MARK } from './shell.mjs';
import { FIRST_RUN_JS, PERSONAL_JS, PERSONAL_CSS } from './patches.mjs';
import { refreshOnOpenView, ROO_OFF_BUTTON, frameView, fillFrame, attemptWords, readinessFrom, readLastAttempt, readLastSuccess, attemptRecord, countsFromOutcomes, countsFromStatuses, londonWhen, todayLong, shortWhen, BAR_MARKUP } from './frame.mjs';
import { renderReadingNow, readingSignature, itemKey, laneKey, slotHtml, countWords, SLOT_RE, VARIANTS, LABEL_PAGE } from './reading-now.mjs';
import { intervalWait } from './refresh.mjs';
import { opts, derivedSource } from './register.mjs';
import { NO_ITEM_POLICY } from '../../ingest/item-policy.mjs';
import { decideTransient } from '../item-level.mjs';
import { capabilities, featureStatus, viewItem } from '../permissions.mjs';
import { bookmark, deleteSource, hostOk } from '../retention.mjs';
import { topicsOf, cleanPreferences, setLevel, emptyPreferences, levelOf, LEVELS } from '../preferences.mjs';
import { refuseUnsafeForm, canonicalPath, isInside, hasLinkBelow } from '../../product/paths.mjs';
import { clearValidators, holdsFor, FETCH_STATE_FILE } from './fetch-state.mjs';
import { IDENTIFIER_RECORD } from './operator-id.mjs';
import { ELIGIBILITY_FILE } from './trial-eligibility.mjs';
import { performance } from 'node:perf_hooks';

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
// Reading now, when a configured pass-through lane has a reviewed channel image: the same policy with exactly those files added to img-src, so the
// image shows whenever the lane does (also after an in-place update). The page only ever names it when the feed names that exact address.
const laneImageCsp = cfg => { const urls = [...new Set(((cfg && cfg.sources) || []).filter(s => s.lane === 'pass-through' && s.scope && s.scope.laneBranding && s.scope.laneBranding.channelImage).map(s => s.scope.laneBranding.channelImage.url))];
  return urls.length ? CSP.replace("img-src 'self';", `img-src 'self' ${urls.join(' ')};`) : null; };
const SECURITY = {
  'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', 'Cache-Control': 'no-store, max-age=0', Pragma: 'no-cache',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.pf_meta': 'application/octet-stream', '.pf_index': 'application/octet-stream', '.pf_fragment': 'application/octet-stream', '.pf_filter': 'application/octet-stream', '.pagefind': 'application/octet-stream' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_BODY = 16 * 1024;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

// Names reserved so that they never resolve (RFC 2606 and 6761): the fictional preview's publishers use them. A real publisher host is never one of these.
export const isReservedHost = h => /\.(example|invalid|test)$/i.test(String(h || ''));

// The fictional preview (unchanged): a preview home, an injected fixture transport, nothing collected from the internet.
export async function startServer(ctx, opts = {}) { return serve(ctx, { ...opts, mode: 'preview' }); }

// The real Personal session's server. Called ONLY by real-session.mjs (startRealSession), which supplies `runOnce`: one call of the guarded approved
// run entry, at most once per approval. A real session takes no transport, never serves a fictional preview home, and adopts only run
// results it produced itself, for this home. This module does not import the run entry, so the preview and the command line cannot reach it.
export async function __serveRealSession(ctx, opts = {}) { return serve(ctx, { ...opts, mode: 'real' }); }

async function serve(ctx, { port = 0, transport, runOnce, runStanding, readiness = null, refreshOnOpen = null, sessionMode = null, mode, now = () => Date.now(), autoStart = true, onStop = null, builder = buildGeneration, runner = realRunner, log = () => {}, attemptWriter = null, presentation = undefined } = {}) {
  try { verifyStoredShell(ctx, { remove: true }); } catch { /* a shell that cannot be read is simply not used */ }   // runtime safeguard: a stored shell that holds anything this program holds is removed before any page is served
  const real = mode === 'real';
  if (real) {
    if (transport) throw new Error('a real session takes no transport: requests go only through the approved run entry');
    if (ctx.fictionalPreview) throw new Error('a real session never serves a fictional preview home');
    if (sessionMode === 'standing' ? typeof runStanding !== 'function' || runOnce : sessionMode !== 'trial' || typeof runOnce !== 'function' || runStanding) throw new Error('a real session needs exactly one run entry for its mode');
  } else {
    if (mode !== 'preview') throw new Error('unknown server mode');
    if (!transport) throw new Error('the server needs an injected fixture transport (P3 allows no real collection)');
    if (!ctx.fictionalPreview) throw new Error('P3 serves only a fictional preview home');
  }
  const startedAt = now(), ownRuns = new WeakSet();   // real session: the run results this session itself produced
  let closed = false; const stop = new AbortController();   // real session: closing stops the run in flight and anything after it
  const token = randomBytes(24).toString('hex'), instance = randomBytes(8).toString('hex');
  const session = { transient: [], refreshing: false, building: false, lastError: null, lastRefresh: null, refreshInfo: {}, sweptKey: null, failedClosed: false, buildFailedAt: 0, mode: real ? sessionMode : 'preview', progress: null, adopted: 0, lockOwnerId: null, abortSource: null,
    // U1 corrections (finding B): what the frame needs beyond health.json. `buildProblem`: the last build failed (content-free code and time), cleared by
    // the next successful build. `latestAttempt`: this session's newest attempt record, shown even if saving it failed (`attemptSaveFailed`).
    // `presentationTried`: the presentation revision a rebuild was already started for in this run (finding A), so a failure is not retried on every request.
    buildProblem: null, latestAttempt: null, attemptSaveFailed: false, presentationTried: null,
    // Refresh on open: what this session did with its one opening Refresh (null until the command line asks; then 'started', 'skipped' or 'not-started').
    opening: null };
  const presentationNow = presentation !== undefined ? presentation : presentationRevision(ctx.repoRoot);
  let boundPort = 0;
  const allowedHosts = () => new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
  const allowedOrigins = () => new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
  const byId = cfg => Object.fromEntries(cfg.sources.map(s => [s.id, s]));
  let topicList = null;   // P4: the reviewed topic list, read once from the taxonomy file
  const topics = () => topicList || (topicList = topicsOf(JSON.parse(readFileSync(join(ctx.repoRoot, 'config/taxonomy.json'), 'utf8'))));
  // The category label beside a story (category.mjs): what the live build assigned, else the source's reviewed section, else nothing.
  let taxCache = null;
  const labels = st => { const taxonomy = taxCache || (taxCache = readTaxonomy(ctx)), maps = st.generation ? readMaps(ctx, st.generation.id) : null, index = sectionIndex(taxonomy); return (sourceId, ...keys) => categoryFor({ keys: keys.flatMap(k => [k, maps && maps.groupOf && maps.groupOf[k]]), source: st.S[sourceId], maps, taxonomy, index, categorise: !!st.S[sourceId] && featureStatus(st.S[sourceId], 'categorise', st.O).available }); };
  const logSafe = m => log(String(m).slice(0, 200));   // generic messages only: never publisher wording

  // ---- permissions, re-checked whenever the inputs change (reconcile caches its result only while they are unchanged) ----
  function failClosed(why) {
    if (!session.failedClosed) { try { retireGenerations(ctx); } catch { /* nothing more to remove */ } session.failedClosed = true; logSafe(`failing closed: ${why}`); }
    session.transient = []; session.sweptKey = null;
  }
  // The transient items are re-decided against what is permitted now: reading, subscription, excerpt scope and limit, link hosts.
  // A policy-required source's stories are then decided again item by item against the CURRENT item policy, from the provenance each holds in memory:
  // an excluded organisation's story goes at once even though the source stays readable, a narrowed one loses its excerpt, and one with no provenance goes.
  function reassessTransient(S, user, O, cfg) {
    const policy = cfg.itemPolicy || NO_ITEM_POLICY, t = now();
    const held = holdsFor(ctx, cfg.sources);   // a source suspended by the publisher's answer, or whose origin is under review, shows nothing it was given earlier
    // A story collected under a standing approval is shown only while that approval still authorises it (withdrawal, needs review, lapse, a new grant:
    // gone at once; a new grant does not bring it back). Decided once per approval per recompute.
    const approvalOk = new Map(), standingOk = x => { if (!x.approval) return session.mode !== 'standing'; if (!approvalOk.has(x.approval)) approvalOk.set(x.approval, standingContentAuthorised(ctx, x.source, x.approval, t).ok); return approvalOk.get(x.approval); };
    session.transient = session.transient.flatMap(x => {
      const s = S[x.source]; if (!s || user.subscriptions[x.source] !== true || held[x.source] || !standingOk(x)) return [];
      if ((x.lane === 'pass-through') !== (s.lane === 'pass-through')) return [];   // a lane story exists only while its source is a pass-through lane
      // A lane story is re-decided as a lane: reading still permitted, and its link (when it has one) still on the source's reviewed hosts.
      if (x.lane) return featureStatus(s, 'read-headlines', O).available && (!x.url || hostOk(s, x.url)) ? [x] : [];
      const v = viewItem({ id: x.id, title: x.title, summary: x.excerpt || '', url: x.url, publishedAt: x.publishedAt }, s, O);
      if (!v.headline || !v.url || v.retainable || !hostOk(s, v.url)) return [];
      const d = decideTransient({ ...x, title: v.headline, excerpt: v.excerpt, url: v.url }, s, derivedSource(s, O), policy, t);
      return d ? [d] : [];
    });
  }
  let cache = null;
  // What decides whether the cached interface state is still current. The small control files (configuration, user choices, item policy, fetch state:
  // where permissions, withdrawals, subscriptions, policies and suspensions live) are compared by CONTENT, so a change that keeps the same size and
  // modification time still invalidates at once; the larger store and generation pointer by size and time.
  const sig = () => {
    const f = n => { try { const st = statSync(pathIn(ctx, n)); return `${st.mtimeMs}:${st.size}`; } catch { return 'x'; } };
    const h = n => { try { return createHash('sha256').update(readFileSync(pathIn(ctx, n))).digest('hex').slice(0, 16); } catch { return 'x'; } };
    // Every file that decides a standing approval's effect too (review of PR #65, finding C): the ledger and its marker, the operator-identifier record
    // (part of every approval's scope) and the trial-eligibility record.
    return `${h(rel.config)}|${h(rel.user)}|${f(rel.current)}|${f(rel.store)}|${h(rel.itemPolicy)}|${h(FETCH_STATE_FILE)}|${h(STANDING_FILE)}|${h(STANDING_MARKER)}|${h(IDENTIFIER_RECORD)}|${h(ELIGIBILITY_FILE)}|${isoDate(now())}`;   // the standing ledger too: a withdrawal in another window applies at once
  };
  function reconcile() {
    const t = now(), asOf = isoDate(t), key = sig();
    if (cache && cache.key === key && cache.ok && !cache.dirty) return cache.st;
    let cfg, user;
    try { cfg = loadConfig(ctx); user = loadUser(ctx); } catch (e) { failClosed(e.code || 'configuration'); cache = null; return { ok: false, error: e.code || 'configuration-unusable' }; }
    const O = opts(cfg, asOf), S = byId(cfg), dd = decisionDigest(cfg, user, asOf);
    try {
      if (session.sweptKey !== dd) { reconcileStore(ctx, t); session.sweptKey = dd; }
    } catch (e) { failClosed(e.code || 'store'); cache = null; return { ok: false, error: e.code || 'store-unusable' }; }
    session.failedClosed = false;
    reassessTransient(S, user, O, cfg);
    let cur = currentGeneration(ctx);
    // What may be shown decides whether the live site is withdrawn. A change of topic levels does not: it changes order and prominence only, so the
    // site (still permitted, and made under the same permissions) stays up while the new one is built; a generation with no recorded basis is withdrawn.
    const bd = decisionDigest(cfg, user, asOf, { withPreferences: false });
    if (cur && cur.id && (cur.basis !== bd || asOf >= cur.validUntil)) { retireGenerations(ctx); cur = null; }
    const st = { ok: true, cfg, user, O, S, asOf, dd, generation: cur && cur.id ? cur : null };
    st.prefsStale = !!(st.generation && st.generation.caps !== dd);
    // Presentation staleness (U1 corrections, finding A) is not a permission matter: the pages stay up, and ONE rebuild is started in this program run
    // (no request is made; the build reads only what is kept). If it fails, the pages keep their earlier layout, the frame says so, and the next
    // Refresh or start tries again. A generation from before U1 records no revision and so is out of date.
    st.presentationStale = !!(st.generation && presentationNow && st.generation.presentation !== presentationNow);
    if (st.presentationStale && session.presentationTried !== presentationNow && !st.prefsStale) { session.presentationTried = presentationNow; const b = scheduleBuild({ force: true }); if (b) b.catch(() => {}); }
    if (!st.generation || st.prefsStale) scheduleBuild();
    cache = { key, ok: true, st, dirty: !st.generation || st.prefsStale };
    return st;
  }
  const invalidate = () => { cache = null; };
  // `currentGeneration` is null before a first successful build; a failed first build must leave a recoverable page, not an unhandled rejection.
  const liveGenerationId = () => { try { const g = currentGeneration(ctx); return (g && g.id) || null; } catch { return null; } };
  // One build at a time. A request made while a build runs is answered by ONE follow-up build that starts after it (review of PR #65, finding F): the
  // running build took its snapshot before the request, so returning it would leave whatever was committed since (a Refresh's retained stories) out of
  // every generation. Further requests while the follow-up waits share it. Each promise resolves to what that build did: { ok, superseded, error }.
  let buildPromise = null, followUp = null;
  function scheduleBuild({ force = false } = {}) {
    if (buildPromise) {
      if (!followUp) { const next = () => { followUp = null; return runBuild(); }; followUp = buildPromise.then(next, next); }
      return followUp;
    }
    if (!force && Date.now() - session.buildFailedAt < 5000) return null;
    return runBuild();
  }
  function runBuild() {
    session.building = true;
    buildPromise = (async () => {
      try {
        let r = null;
        for (let i = 0; i < 3; i++) { r = await builder(ctx, { now: now(), clock: now, runner }); if (!r || !r.superseded) break; }
        if (r && r.superseded) {   // the permissions kept changing while it built: nothing new is shown, and that is said
          session.lastError = 'The pages could not be updated because what may be shown kept changing; they will be rebuilt at the next change.'; session.buildFailedAt = Date.now(); session.buildProblem = { code: 'build-superseded', at: new Date(now()).toISOString() };
          return { ok: false, superseded: true, error: 'superseded' };
        }
        session.lastError = null; session.buildFailedAt = 0; session.buildProblem = null;
        return { ok: true, superseded: false, id: r && r.id };
      } catch (e) { session.buildProblem = { code: 'build-failed', at: new Date(now()).toISOString() }; session.lastError = `The site could not be rebuilt (${e.code || 'error'}). ${liveGenerationId() ? 'The pages shown are from before your last change; they are still permitted.' : 'Nothing was shown from before the change.'}`; session.buildFailedAt = Date.now(); logSafe(`build failed: ${e.code || 'error'}`); return { ok: false, superseded: false, error: e.code || 'error' }; }
      finally { session.building = false; invalidate(); }
    })().finally(() => { buildPromise = null; });
    return buildPromise;
  }
  // Real session: Refresh runs the approved run entry once (the controlled trial). Its reading-only stories are adopted through the one-shot hand-over,
  // and only the content-free part (statuses and counts) is kept for the status line.
  // The collection lock (collection-lock.mjs), for both modes: held from before selection until the last batch has committed, been handed over and its
  // connector revoked; released before the final build (which needs no exclusivity: the build and generation handling have their own guards).
  async function takeCollection() {
    try { const l = await acquireCollectionLock(ctx, { instance, port: boundPort, mode: sessionMode }); session.lockOwnerId = l.ownerId; return { lock: l }; }
    catch (e) {
      const why = e.code === 'busy' ? (e.detail === 'this-session-or-process-is-collecting' ? 'already-refreshing' : 'another-collection-running')
        : e.code === 'unsupported-filesystem' ? 'unsupported-filesystem' : e.code === 'ambiguous' ? 'collection-lock-ambiguous' : 'collection-lock-refused';
      session.lastError = why === 'another-collection-running' ? 'Another Observable window is collecting for this home now. Nothing was sent. Try again when it has finished.'
        : why === 'collection-lock-ambiguous' ? `A collection lock from an earlier Observable process could not be proved abandoned (${e.detail}). Nothing was sent. Close every Observable window and restart the computer; see "npm run personal:real -- collection-lock".`
        : why === 'unsupported-filesystem' ? 'This Personal home is on a volume without hard links, which the collection lock needs. Nothing was sent. Use a local NTFS or ext4 volume.' : `The collection lock could not be taken (${e.code || 'error'}). Nothing was sent.`;
      invalidate(); return { refused: why };
    }
  }
  async function giveBackCollection(l) { if (!l) return; try { await l.release(); } catch { /* the next contender proves it gone */ } session.lockOwnerId = null; }
  async function doRealRefresh(only = null) {
    if (closed) return { status: 'closed' };
    if (session.refreshing) return { status: 'already-refreshing' };
    if (sessionMode === 'standing') return doStandingRefresh(only);
    session.refreshing = true; const pressedAt = now();
    const taken = await takeCollection();
    if (taken.refused) { session.refreshing = false; return { status: taken.refused }; }
    let lockHeld = taken.lock;
    try {
      const res = await runOnce(stop.signal);
      if (!res) { session.lastError = 'No approved run is available. A real refresh needs a new, separately approved run.'; invalidate(); return { status: 'no-approved-run' }; }
      ownRuns.add(res);
      // Closed while the run was in flight: nothing is adopted, and the hand-over is discarded. (The approval was spent before the first request.)
      if (closed) { try { res.takeTransient(); } catch { /* already empty */ } return { status: 'closed' }; }
      const n = adoptOwnRun(res);
      await giveBackCollection(lockHeld); lockHeld = null;   // committed, handed over and its connector revoked: exclusivity ends before the build
      session.refreshInfo = Object.fromEntries(Object.entries(res.sources || {}).map(([id, v]) => [id, { status: v.status === 'ok' ? 'ok' : v.status === 'skipped' || v.status === 'unavailable' ? v.status : 'error', ...(v.reason || v.code ? { reason: String(v.reason || v.code).slice(0, 60) } : {}) }]));
      const o = outcomeOf(res); session.lastAttempt = { at: new Date(now()).toISOString(), startedAt: new Date(pressedAt).toISOString(), readableAfterMs: now() - pressedAt, ...o };   // readableAfterMs: from Refresh to the stories being on Reading now
      if (o.ok > 0) session.lastRefresh = session.lastAttempt.at;   // the last SUCCESSFUL refresh: at least one source read
      session.lastError = o.ok === 0 ? `No source could be read in this refresh: ${o.summary}.` : null;
      invalidate();
      if (o.ok > 0 || !liveGenerationId()) await scheduleBuild({ force: true });
      return { status: res.superseded ? 'superseded' : o.kind, transient: n, ...o, sources: session.refreshInfo };
    } catch (e) { session.lastAttempt = { at: new Date(now()).toISOString(), kind: 'failed', ok: 0, summary: `the approved run did not start or did not finish (${e.code || 'error'})` }; session.lastError = `The approved run did not start or did not finish (${e.code || 'error'}).`; logSafe(`approved run refused: ${e.code || 'error'}`); invalidate(); return { status: 'failed', error: session.lastError, code: e.code || 'error' }; }
    finally { await giveBackCollection(lockHeld); session.refreshing = false; }
  }

  // ---- the everyday Refresh, through standing approvals (PR 2) ----
  // Each origin's batch is handed over as it finishes (gate 4 here, before anything is shown), so reading-only stories become readable origin by origin.
  // One build at the end, only if retained stories changed or no site exists. The attempt records honest per-source outcomes and the actual times.
  function adoptStandingBatch(res) {
    const take = res && res.takeTransient;
    if (!ownRuns.has(res) || typeof take !== 'function' || take.taken) throw Object.assign(new Error('result-not-from-this-session'), { code: 'result-not-from-this-session' });
    if (closed) { take(); throw Object.assign(new Error('session-closed'), { code: 'session-closed' }); }
    if (res.homeId !== ctx.homeId || !(Date.parse(res.at) >= startedAt)) { take(); throw Object.assign(new Error('result-not-from-this-session'), { code: 'result-not-from-this-session' }); }
    const items = take();
    if (res.superseded) return 0;
    const read = Object.entries(res.sources || {}).filter(([, v]) => v && v.status === 'ok').map(([k]) => k), t = now();
    const allowed = new Set(read.filter(id => res.approvals && res.approvals[id] && standingContentAuthorised(ctx, id, res.approvals[id].approvalId, t).ok));   // gate 4 (the approval, and no publisher hold on the source or its origin)
    adoptTransient(session, new Set(read), items.filter(x => x && allowed.has(x.source) && x.approval === res.approvals[x.source].approvalId));
    return items.filter(x => x && allowed.has(x.source)).length;
  }
  const OUTCOME_WORDS = { read: 'read', 'not-due': 'not due yet', deferred: 'deferred to the next refresh', blocked: 'blocked', held: 'held by the publisher\'s answer or for review', cancelled: 'cancelled', failed: 'failed', superseded: 'superseded by a change during the refresh' };
  // Timings are on the monotonic clock from the press (review of PR #65, findings E and F):
  //   firstReadableMs      the first stories a reader can actually open: reading-only stories once handed over to Reading now, or kept stories once a
  //                        generation containing them is live (a committed store write alone is not readable);
  //   finalReadingOnlyMs   the last hand-over of reading-only stories;
  //   retainedCommitMs     the first commit of kept stories (written, not yet readable);
  //   retainedReadableMs   the moment the build that includes them succeeded;
  //   collectionMs, buildMs, buildOutcome ('ok', 'failed', 'superseded' or 'not-needed'), totalMs.
  async function doStandingRefresh(only = null) {
    session.refreshing = true; const pressedMono = performance.now(), since = () => Math.round(performance.now() - pressedMono);
    const taken = await takeCollection();
    if (taken.refused) { session.refreshing = false; return { status: taken.refused }; }
    let lockHeld = taken.lock;
    const marks = { readingFirst: null, readingLast: null, retainedCommit: null, retainedReadable: null }; let stored = 0, adopted = 0;
    session.progress = { read: 0, batches: 0, adopted: 0 }; invalidate();
    try {
      const sum = await runStanding({ signal: stop.signal, pressedAt: pressedMono, ...(only ? { onlyApprovals: only } : {}), registerAbort: f => { session.abortSource = f; }, onPlan: p => { if (session.progress && Number.isInteger(p && p.eligible)) { session.progress = { ...session.progress, eligible: p.eligible }; invalidate(); } }, onBatch: async b => {
        ownRuns.add(b);
        let n = 0; try { n = adoptStandingBatch(b); } catch (e) { logSafe(`hand-over refused: ${e.code || 'error'}`); }
        const read = Object.values(b.sources || {}).filter(v => v && v.status === 'ok').length;
        stored += b.retainedCount || 0; adopted += n; session.adopted += n;
        if (n > 0) { const t = since(); if (marks.readingFirst === null) marks.readingFirst = t; marks.readingLast = t; }
        if ((b.retainedCount || 0) > 0 && marks.retainedCommit === null) marks.retainedCommit = since();
        if (b.bookkeepingError) logSafe(`batch bookkeeping: ${String(b.bookkeepingError).slice(0, 60)}`);
        session.progress = { ...session.progress, read: session.progress.read + read, batches: session.progress.batches + 1, adopted: (session.progress.adopted || 0) + n };
        invalidate();
      } });
      session.abortSource = null;
      await giveBackCollection(lockHeld); lockHeld = null;
      const collectionMs = since(), counts = {};
      for (const v of Object.values(sum.outcomes)) counts[v.outcome] = (counts[v.outcome] || 0) + 1;
      session.refreshInfo = Object.fromEntries(Object.entries(sum.outcomes).map(([id, v]) => [id, { status: v.outcome, ...(v.reason ? { reason: String(v.reason).slice(0, 80) } : {}), ...(v.until ? { nextAllowedAt: v.until } : {}) }]));
      const ok = counts.read || 0, total = Object.keys(sum.outcomes).length;
      const summary = Object.entries(counts).map(([k, n]) => `${n} ${OUTCOME_WORDS[k] || k}`).join(', ') || 'no source has a usable standing approval';
      // One build, after the collection lock is released, if anything was kept (or no site exists yet). It is a build that STARTS now, so it contains
      // every commit of this Refresh even if another build was already running (scheduleBuild).
      let buildMs = null, buildOutcome = 'not-needed', buildError = null;
      if (stored > 0 || !liveGenerationId()) {
        const b0 = since(), r = await scheduleBuild({ force: true });
        buildMs = since() - b0; buildOutcome = r && r.ok ? 'ok' : r && r.superseded ? 'superseded' : 'failed';
        if (buildOutcome === 'ok') { if (stored > 0) marks.retainedReadable = since(); } else buildError = session.lastError;
      }
      const firstReadableMs = [marks.readingFirst, marks.retainedReadable].filter(x => x !== null).reduce((m, x) => (m === null || x < m ? x : m), null);
      const kind = total && ok === total ? 'ok' : ok > 0 ? 'partial' : 'failed';
      session.lastAttempt = { at: new Date(now()).toISOString(), startedAt: sum.startedAt, kind, ok, total, counts, summary, requests: sum.requests, refreshId: sum.refreshId, ...(sum.persistenceFailure ? { persistenceFailure: sum.persistenceFailure } : {}),
        timings: { firstReadableMs, finalReadingOnlyMs: marks.readingLast, retainedCommitMs: marks.retainedCommit, retainedReadableMs: marks.retainedReadable, collectionMs, buildMs, buildOutcome, buildOk: buildMs === null ? null : buildOutcome === 'ok', totalMs: since() },
        readableAfterMs: firstReadableMs };
      if (ok > 0) session.lastRefresh = session.lastAttempt.at;
      // A build that failed is reported apart from the collection, which succeeded or not on its own.
      session.lastError = sum.persistenceFailure ? 'The retrieval record on this computer could not be saved, so the refresh stopped and nothing more was requested. Check that the disk has space and that no other program holds the Observable folder, then refresh again.'
        : ok === 0 && total > 0 && !counts['not-due'] ? `No source could be read in this refresh: ${summary}.` : buildError;
      invalidate();
      return { status: kind, ...session.lastAttempt, outcomes: sum.outcomes, transient: adopted };
    } catch (e) {
      session.lastAttempt = { at: new Date(now()).toISOString(), startedAt: new Date(now()).toISOString(), kind: 'failed', ok: 0, summary: `the refresh did not start or did not finish (${e.code || 'error'})` };
      session.lastError = `The refresh did not start or did not finish (${e.code || 'error'}).`; logSafe(`standing refresh refused: ${e.code || 'error'}`); invalidate();
      return { status: 'failed', error: session.lastError, code: e.code || 'error' };
    } finally { session.abortSource = null; await giveBackCollection(lockHeld); session.progress = null; session.refreshing = false; invalidate(); }
  }
  // An honest account of a run: how many sources were read, suspended, unavailable or failed. Content-free (counts and codes).
  function outcomeOf(res) {
    const v = Object.values(res.sources || {}), ok = v.filter(x => x.status === 'ok').length;
    const why = x => String(x.reason || x.code || '');
    const suspended = v.filter(x => x.status !== 'ok' && /suspended|manual-review/.test(why(x))).length;
    const waiting = v.filter(x => x.status !== 'ok' && !/suspended|manual-review/.test(why(x)) && (x.status === 'skipped' || x.status === 'unavailable' || /interval|batch|retry-after|budget|robots|blocked/.test(why(x)))).length;
    const failed = v.length - ok - suspended - waiting, parts = [];
    if (ok) parts.push(`${ok} of ${v.length} read`); if (suspended) parts.push(`${suspended} suspended by the publisher's answer or held for review`);
    if (waiting) parts.push(`${waiting} not available now (permission, robots.txt, back-off or interval)`); if (failed) parts.push(`${failed} failed`);
    const kind = v.length && ok === v.length ? 'ok' : ok > 0 ? 'partial' : 'failed';
    return { kind, ok, suspended, waiting, failed, total: v.length, summary: parts.join(', ') || 'no source in the run' };
  }
  // A run result is adopted only if THIS session produced it, for THIS home, after the session started: a result from another session or home, or a
  // stale one, is refused. (The preview keeps the plain adoption its tests use.)
  function adoptOwnRun(res) {
    if (closed) throw Object.assign(new Error('session-closed'), { code: 'session-closed' });
    if (!ownRuns.has(res)) throw Object.assign(new Error('result-not-from-this-session'), { code: 'result-not-from-this-session' });
    if (res.homeId !== ctx.homeId) throw Object.assign(new Error('result-from-another-home'), { code: 'result-from-another-home' });
    if (!(Date.parse(res.at) >= startedAt)) throw Object.assign(new Error('result-older-than-this-session'), { code: 'result-older-than-this-session' });
    return adoptRun(session, res);
  }
  // Every press of Refresh, whatever its outcome, leaves a small content-free record of the attempt in health.json (U1, decision D9): when it was,
  // what came of it (counts per outcome class) and, if it did not run or stopped early, a fixed reason code. Nothing else in health.json changes.
  // `trigger` 'open' and `only` (approval ids) come only from openingRefresh below, never from a page: the HTTP route always presses.
  async function doRefresh(trigger = 'press', only = null) {
    if (session.refreshing) return { status: 'already-refreshing' };
    const r = await refreshOnce(only);
    if (r && !['already-refreshing', 'closed'].includes(r.status)) {
      const rec = attemptOf(r, trigger); await recordAttempt(rec);
      if (session.presentationTried && liveGenerationId() && (currentGeneration(ctx) || {}).presentation !== presentationNow) { session.presentationTried = null; invalidate(); }   // a failed layout upgrade is tried again
      return { ...r, attempt: rec, words: attemptWords(rec) };
    }
    return r;
  }
  const REFUSED = ['another-collection-running', 'collection-lock-ambiguous', 'collection-lock-refused', 'unsupported-filesystem', 'no-approved-run'];
  function attemptOf(r, trigger = 'press') {
    const at = now();
    if (REFUSED.includes(r.status)) return attemptRecord({ at, refused: r.status, trigger });
    if (r.status === 'superseded') return attemptRecord({ at, refused: 'superseded', trigger });
    if (r.outcomes) return attemptRecord({ at, counts: countsFromOutcomes(r.outcomes), reason: r.persistenceFailure ? 'retrieval-state-write-failed' : null, trigger });
    if (r.sources && Object.keys(r.sources).length) return attemptRecord({ at, counts: countsFromStatuses(r.sources), trigger });
    if (['error', 'failed'].includes(r.status)) return attemptRecord({ at, refused: r.code || 'error', trigger });
    return attemptRecord({ at, counts: null, trigger });
  }
  // Refresh on open: the one Refresh a standing session makes because it was started, asked for once by the command line (cli-real.mjs start) as soon
  // as the session listens. It is an ordinary Refresh (doRefresh, every gate, the collection lock), narrowed to the approvals the setting covers, read
  // afresh here; nothing here waits, repeats or retries. A second call, a call in a trial or preview session, or a call with the setting off does nothing.
  // `skip` (start --no-refresh): this session makes no opening Refresh; the setting is unchanged.
  async function openingRefresh({ skip = false } = {}) {
    if (!real || sessionMode !== 'standing' || typeof refreshOnOpen !== 'function') return { status: 'not-a-standing-session' };
    if (session.opening !== null) return { status: 'already-used' };
    if (skip) { session.opening = 'skipped'; invalidate(); return { status: 'skipped' }; }
    let st; try { st = refreshOnOpen(now()); } catch (e) { st = { state: 'unknown', covered: [], code: e.code || 'error' }; }
    if (st.state !== 'on' || !st.covered.length) { session.opening = 'not-started'; invalidate(); return { status: st.state === 'on' ? 'nothing-covered' : st.state, code: st.code || null }; }
    if (closed) { session.opening = 'not-started'; return { status: 'closed' }; }
    session.opening = 'started'; invalidate();
    const r = await doRefresh('open', st.covered.map(c => c.approvalId));
    if (r && r.status === 'already-refreshing') { session.opening = 'not-started'; invalidate(); }   // a Refresh was already running: this one did not happen
    return r;
  }
  // Read from the files on each use, cached while every input (the setting and everything sig() covers) is unchanged.
  let rooCache = null;
  function rooNow(t) {
    if (!real || typeof refreshOnOpen !== 'function') return null;
    let key; try { const r = statSync(pathIn(ctx, REFRESH_ON_OPEN_FILE)); key = `${sig()}|${r.mtimeMs}:${r.size}`; } catch { key = `${sig()}|x`; }
    let st;
    if (rooCache && rooCache.key === key) st = rooCache.st;
    else { try { st = refreshOnOpen(t); } catch (e) { st = { state: 'unknown', covered: [], uncovered: [] }; } rooCache = { key, st }; }
    if (sessionMode === 'trial') return st.state === 'on' ? { session: 'trial' } : null;
    return { state: st.state, covered: st.covered.length, uncovered: st.uncovered.length, session: session.opening };
  }
  // The record is kept in memory as well (finding B): if saving it fails, the frame still shows THIS attempt (and says it was not saved), never an older
  // record from health.json as if it were the latest. The refresh itself is unaffected; nothing is retried.
  async function recordAttempt(rec) {
    session.latestAttempt = rec;
    try { await withLock(ctx, 'state', async () => { const h = loadHealth(ctx); h.lastRefreshAttempt = rec; (attemptWriter || atomicWrite)(ctx, rel.health, h); }); session.attemptSaveFailed = false; }
    catch (e) { session.attemptSaveFailed = true; logSafe(`the attempt record could not be saved: ${e.code || 'error'}`); }
    readyCache = null;
  }
  async function refreshOnce(only = null) {
    if (real) return doRealRefresh(only);
    if (session.refreshing) return { status: 'already-refreshing' };
    session.refreshing = true;
    try {
      const r = await refresh(ctx, { transport, now: now() });
      if (r.superseded) { session.lastError = null; invalidate(); return { status: 'superseded', sources: {} }; }
      const fetched = new Set(Object.entries(r.sources).filter(([, v]) => v.status === 'ok').map(([k]) => k));
      adoptTransient(session, fetched, r.transient);
      session.refreshInfo = r.sources; session.lastRefresh = r.at; session.lastError = null; invalidate();
      if (Object.values(r.sources).some(v => v.status === 'ok') || !liveGenerationId()) await scheduleBuild({ force: true });   // nothing was read, nothing to rebuild
      return { status: 'ok', sources: r.sources, transient: r.transient.length };
    } catch (e) { session.lastError = `The refresh could not finish (${e.code || 'error'}).`; logSafe(`refresh failed: ${e.code || 'error'}`); return { status: 'error', error: session.lastError, code: e.code || 'error' }; }
    finally { session.refreshing = false; }
  }

  // ---- responses ----
  const send = (res, code, body, type = 'text/html; charset=utf-8', extra = {}) => { res.writeHead(code, { ...SECURITY, 'Content-Type': type, ...extra }); res.end(body); };
  const json = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
  const deny = (res, code, why) => json(res, code, { ok: false, error: why });

  // ---- safe reads from the live generation (P1 path safeguards; no links; regular files only) ----
  function safeFile(genId, urlPath) { let dir; try { dir = generationDir(ctx, genId); } catch { return { bad: true }; } return safeFileIn(dir, urlPath); }
  // The stored layout files (stylesheets, scripts, fonts, icons: no page and no story), only from a shell that verifies against its manifest at this read. Used for an asset the live generation does not have or while there is none.
  const shellAsset = urlPath => readShellAsset(ctx, urlPath);
  function safeFileIn(dirRel, urlPath) {
    let p; try { p = decodeURIComponent(urlPath); } catch { return { bad: true }; }
    if (p.includes('\0') || p.includes('\\') || p.includes(':')) return { bad: true };
    const segs = p.split('/').filter((x, i, a) => x !== '' || i === a.length - 1);
    for (const seg of segs) { if (seg === '..' || seg === '.' || (seg.startsWith('.') && seg !== '') || /[. ]$/.test(seg) || WINDOWS_DEVICE.test(seg) || seg.includes('~')) return { bad: true }; }
    let rootDir; try { rootDir = ctx.resolveRead(dirRel); } catch { return { bad: true }; }
    const find = rel0 => {
      const target = join(rootDir, ...rel0.split('/').filter(Boolean));
      try { refuseUnsafeForm(target, ctx.platform); } catch { return { bad: true }; }
      let real; try { real = canonicalPath(target, { platform: ctx.platform }); } catch { return { bad: true }; }
      if (real !== rootDir && !isInside(real, rootDir, ctx.platform)) return { bad: true };
      try { if (hasLinkBelow(rootDir, target, { platform: ctx.platform })) return { bad: true }; } catch { return { bad: true }; }
      let st; try { st = lstatSync(target); } catch { return { missing: true, target }; }
      if (st.isSymbolicLink()) return { bad: true };
      if (st.isDirectory()) return find(`${rel0.replace(/\/$/, '')}/index.html`);
      if (!st.isFile() || st.nlink !== 1) return { bad: true };
      if (!TYPES[extname(target).toLowerCase()]) return { bad: true };   // only the file types a generated site contains
      return { file: target };
    };
    let r = find(p);
    if (r.missing && !p.endsWith('/') && !extname(p)) r = find(p + '.html');
    return r;
  }

  // A saved link's title (19 December 2026), in this order: the person's own label; the publisher's headline while it may be kept; the headline
  // of the same story among this session's reading-only stories (memory only, never written, and only while that story may be shown); else neutral.
  function savedTitle(b, sessionT) {
    if (b.label) return { title: b.label, from: 'label' };
    if (b.headline) return { title: b.headline, from: 'kept' };
    const t = (b.itemId && sessionT.get(b.itemId)) || sessionT.get(b.url);
    return t ? { title: t.title, key: t.key, from: 'session' } : { title: null, from: 'none' };
  }
  // Only for the Saved page, which marks each such title with the story's key so the page script turns it back to the neutral title as soon as the
  // story may no longer be shown (the same signal that removes reading-only stories). Never in the saved list shown on other pages.
  function sessionTitles(st) { const m = new Map(); try { for (const x of readingItems(st)) { const v = { title: x.title, key: itemKey(x) }; if (x.id) m.set(x.id, v); if (x.url) m.set(x.url, v); } } catch { /* none */ } return m; }
  function savedMeta(st) {
    const sessionT = new Map(), store = loadStore(ctx), maps = st.generation ? readMaps(ctx, st.generation.id) : null, out = {}, catOf = labels(st);
    for (const b of store.bookmarks) {
      const key = (maps && b.itemId && maps.groupOf && maps.groupOf[b.itemId]) || b.itemId || b.groupId; if (!key) continue;
      let host = ''; try { host = new URL(b.url).hostname; } catch { /* keep blank */ }
      const c = catOf(b.source, b.itemId, b.groupId);
      // decision D4: a link-only entry is titled neutrally, with the destination host; never a headline rebuilt from the address
      const t = savedTitle(b, sessionT);
      out[key] = { title: t.title || `Saved article link (${host})`, href: `/go/${encodeURIComponent(key)}`, cat: c ? c.name : '', tok: c ? c.token : '', cb: c ? c.basis : '', src: (st.S[b.source] || {}).name || '', meta: b.note || '', savedAt: 0 };
    }
    return out;
  }
  // Map of kept stories' publisher links to ids, so a deliberate click on one can record a read (ids only).
  function linkMap(st) { const out = {}; for (const i of loadStore(ctx).items) { const s = st.S[i.source]; if (s && safeTarget({ url: i.url, source: i.source }, st)) out[i.url] = i.id; } return out; }
  // ---- the frame (U1): today's date, the freshness line and the Refresh control on every page, written when the page is served ----
  // Readiness is worked out from the persisted record (retrieval state, approvals, holds; the last attempt for the preview's interval), never by a
  // request, and is cached until one of its inputs changes, the next eligible time passes, or a minute has gone by.
  let readyCache = null;
  function computeReadiness(t) {
    if (real && sessionMode === 'trial') return { kind: 'trial', state: 'trial' };
    if (real) {
      if (typeof readiness !== 'function') return { kind: 'standing', state: 'unknown', unknown: 'not-known' };
      const r = readiness(t);
      return r && r.sources ? readinessFrom(r.sources, { kind: 'standing', estimatedRequests: r.estimatedRequests ?? null, maxRequests: r.maxRequests ?? null }) : { kind: 'standing', state: 'unknown', unknown: (r && r.unknown) || 'not-known' };
    }
    const cfg = loadConfig(ctx), user = loadUser(ctx), health = loadHealth(ctx), O = opts(cfg, isoDate(t)), per = {};
    for (const src of cfg.sources.filter(x => user.subscriptions[x.id] === true)) {
      if (!featureStatus(src, 'auto-refresh', O).available) { per[src.id] = { state: 'blocked', reason: 'permission-not-effective' }; continue; }
      const wait = intervalWait(src, health, t);
      per[src.id] = wait ? { state: 'not-due', until: wait } : { state: 'due' };
    }
    return readinessFrom(per, { kind: 'preview' });
  }
  function readinessNow(t) {
    let key; try { key = `${sig()}|${statSync(pathIn(ctx, rel.health)).mtimeMs}`; } catch { key = `${sig()}|x`; }
    if (readyCache && readyCache.key === key && t >= readyCache.at && t - readyCache.at < 60_000 && (readyCache.r.next === null || t < readyCache.r.next)) return readyCache.r;
    let r; try { r = computeReadiness(t); } catch (e) { r = { state: 'unknown', unknown: e.code || 'not-known', next: null }; }
    if (r.next === undefined) r.next = null;
    readyCache = { key, at: t, r }; return r;
  }
  function frameNow() {
    const t = now(); let health = null; try { health = loadHealth(ctx); } catch { /* shown as unknown below */ }
    const p = session.progress || null;
    // The newest attempt wins: this session's (even if saving it failed) over an older one read from health.json.
    const saved = readLastAttempt(health), mine = session.latestAttempt;
    const attempt = mine && (!saved || Date.parse(mine.at) >= Date.parse(saved.at)) ? mine : saved;
    let g = null; try { g = currentGeneration(ctx); } catch { g = null; }
    const presentationStale = !!(g && g.id && presentationNow && g.presentation !== presentationNow);
    return frameView({ now: t, refreshing: session.refreshing, building: session.building, progress: p && Number.isInteger(p.eligible) ? p : null, adopted: (p && p.adopted) || 0,
      readiness: readinessNow(t), attempt, lastSuccess: readLastSuccess(health), trialUsed: real && sessionMode === 'trial' && !!session.lastAttempt,
      attemptUnsaved: session.attemptSaveFailed && attempt === mine, buildProblem: session.buildProblem, presentationStale, pagesBuiltAt: g && g.builtAt, roo: rooNow(t) });
  }
  // A page from a generation built before U1 (finding A), served while its rebuild runs or after one failed: the current stylesheet and script, and the
  // frame in place of the earlier notice bar (replaced, never doubled; inserted after <body> if there is none).
  const OLD_BAR = /<div class="pbar"[^>]*>\s*<div class="wrap pbar-in">[\s\S]*?<\/div>\s*<\/div>/;
  const upgradeOld = html => {
    if (/data-obs="status"/.test(html)) return html;
    const h = html.replace(/<link rel="stylesheet" href="\/css\/personal\.css">/, '<link rel="stylesheet" href="/_personal/personal.css">')
      .replace(/<script is:inline src="\/js\/personal\.js"><\/script>|<script src="\/js\/personal\.js"><\/script>/, '<script src="/_personal/personal.js"></script>');
    return OLD_BAR.test(h) ? h.replace(OLD_BAR, () => BAR_MARKUP) : h.replace(/<body[^>]*>/, m => `${m}${BAR_MARKUP}`);
  };
  const injectMeta = (html, st) => fillFrame(upgradeOld(injectMetaOnly(html, st)), frameNow(), now());
  const injectMetaOnly = (html, st) => html.replace(/<head[^>]*>/, m => `${m}<meta name="obs-token" content="${token}"><meta name="obs-instance" content="${instance}"><meta name="obs-kept" content="${esc(keptSig())}"><meta name="obs-saved" content="${esc(JSON.stringify(st && st.ok ? savedMeta(st) : {}))}"><meta name="obs-links" content="${esc(JSON.stringify(st && st.ok ? linkMap(st) : {}))}">`);

  // ---- U2: reading-only stories on the home page and Reading now (design H2), rendered from memory on each response ----
  // What the kept pages show (build.mjs contentDigest: the stories' wording and order, not only their ids; U2 corrections, finding C) and their layout.
  // A page compares it after a Refresh: unchanged, the page stays and only its reading-only sections update in place; changed, the page reloads. A
  // generation made before this digest existed gives its id, so a page from it reloads once after a rebuild, which is safe.
  const keptSig = () => { try { const g = currentGeneration(ctx); return g && g.id ? `${g.content || g.id}|${g.presentation || ''}` : 'none'; } catch { return 'none'; } };
  const attributionOf = src => (src && src.scope && Array.isArray(src.scope.attribution) && src.scope.attribution[0]) || null;
  function readingItems(st) {
    const saved = new Set(); try { for (const b of loadStore(ctx).bookmarks) if (b.itemId) saved.add(b.itemId); } catch { /* shown as not saved */ }
    // The label beside a story is the source's reviewed section (P6), never anything worked out from the story's wording.
    const catOf = labels(st);
    return session.transient.filter(x => st.S[x.source] && !x.lane).map(x => ({ id: x.id, title: x.title, url: x.url, excerpt: x.excerpt || '', sourceName: st.S[x.source].name, sectionHtml: kickerHtml(catOf(x.source, x.id)),
      attribution: attributionOf(st.S[x.source]), publishedAt: Number.isFinite(Date.parse(x.publishedAt)) ? Date.parse(x.publishedAt) : null, saved: saved.has(x.id) }));
  }
  // Whether any subscribed source may keep stories: the note under Read now never says that none can when one can.
  const canKeep = st => st.cfg.sources.some(s => st.user.subscriptions[s.id] === true && capabilities(s, st.O)['local-retention'].available);
  const nextEligible = () => { const r = readinessNow(now()); return r && Number.isFinite(r.next) ? r.next : null; };
  // The pass-through lanes (BBC News): each source's stories in its feed's order, as supplied, with its credit. Shown only on Reading now.
  function readingLanes(st) {
    const by = new Map();
    for (const x of session.transient) if (x.lane === 'pass-through' && st.S[x.source]) { if (!by.has(x.source)) by.set(x.source, []); by.get(x.source).push(x); }
    // Branding (lane.mjs laneBrandingState): the feed's channel image is shown only from the one reviewed address; any other withholds the stories.
    return [...by].map(([id, xs]) => ({ id, name: st.S[id].name, credit: attributionOf(st.S[id]), homepage: st.S[id].homepage || null,
      branding: laneBrandingState(xs[0].channelImage || null, st.S[id].scope && st.S[id].scope.laneBranding), items: xs.slice().sort((a, b) => a.position - b.position).map(x => ({ id: x.id, title: x.title, description: x.description || '', url: x.url || null, partial: !!x.partial })) })).map(l => (l.branding.state === 'withheld' ? { ...l, items: [] } : l));   // a withheld lane shows, lists and keys no story
  }
  // Every story key the page may show: the reading-only stories' and the lanes' (the page removes any it shows that is not listed).
  function readingKeysOf(st, ro = readingItems(st)) {
    return [...ro.map(itemKey), ...readingLanes(st).flatMap(l => l.items.map(x => laneKey(l, x)))];
  }
  const readingNow = (variant, st) => renderReadingNow({ variant, items: readingItems(st), lanes: readingLanes(st), now: now(), canKeep: canKeep(st), next: nextEligible() });
  // The home page's markers (one per home page, placed by patches.mjs): Read now leads when nothing is kept, and sits above Top stories otherwise.
  const fillReading = (html, st) => html.replace(SLOT_RE, (m, kept) => { const v = kept === 'yes' ? 'band' : 'lead'; return slotHtml(v, readingNow(v, st)); });

  // Marks the Saved entry (rail, phone tab bar and menu) as the current page on the Saved page.
  const markSaved = html => html.replace(/ aria-current="page"/g, '').replace(/(<a [^>]*href="?\/saved\/"?)/g, '$1 aria-current="page"');
  // Every page this program writes itself (the dynamic pages, the updating page, a missing story, a configuration problem) uses the stored,
  // content-free application shell, whatever the state of the news pages: the layout does not depend on a generation being live.
  const FIRST_RUN_CSS = ':root{color-scheme:light dark}body{margin:0;font:16px/1.6 system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:44rem;margin:0 auto;padding:24px 18px}h1{font-size:1.9rem;line-height:1.2}a{color:LinkText}button,.btnk{font:inherit;padding:8px 14px;min-height:44px}.pbar{border-bottom:2px solid #E1462B;padding:8px 18px}.pbar-in{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;max-width:44rem;margin:0 auto}.pbar-line,.pbar-sub{margin:0}.pbar-line{font-weight:700}.pbar-sub{font-size:14px}.pbtn{display:inline-flex;align-items:center;gap:8px;font-weight:700}';
  function shell(st, title, bodyHtml, extraHead = '', { wide = false } = {}) {
    const page = readShellTemplate(ctx);
    const main = `<main id="main" class="wrap page-pad stack gap22 personal-page"><header class="ph"><div class="hr2"></div><div class="ph-row"><div><span class="kk c-ink3">Observable Personal</span><h1 class="h1p">${esc(title)}</h1></div></div></header>${wide ? `<div class="ro-wide">${bodyHtml}</div>` : `<div class="prose">${bodyHtml}</div>`}</main>`;
    if (page && page.includes(MAIN_MARK)) return injectMeta((title === 'Saved stories' ? markSaved : x => x)(page).replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)} · Observable Personal</title>${extraHead}`).replace(MAIN_MARK, () => main), st);
    // before the first site has ever been built there is no layout to reuse: a minimal page with this program's own small stylesheet
    return injectMeta(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)} · Observable Personal</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/_personal/first-run.css"><script src="/_personal/first-run.js"></script><script src="/_personal/personal.js"></script>${extraHead}</head><body>${BAR_MARKUP}${main}</body></html>`, st);
  }
  // The page asks the browser to try again by itself in two ways: its script watches the program (see patches.mjs) and a meta refresh covers a browser without scripts.
  // While no site exists the page says so truthfully: rebuilding, or (after a failed build) that the build failed and will be tried again.
  const updatingPage = st => session.lastError && !session.building
    ? shell(st, 'Updating', `<p class="body-s c-red" role="alert" data-build-failed>${esc(session.lastError)} Nothing from before the change is shown. It is tried again automatically every few seconds while this page is open; if it keeps failing, close and reopen Observable Personal.</p>`, '<meta http-equiv="refresh" content="6">')
    : shell(st, 'Updating', '<p class="body-s" role="status" data-rebuilding>Observable Personal is rebuilding after a change to what may be shown. Nothing from before the change is shown. This page updates by itself as soon as it is ready; there is nothing to do.</p>', '<meta http-equiv="refresh" content="4">');

  function sourceChips(s, O) {
    const cap = capabilities(s, O); const names = { 'read-headlines': 'Reads', 'auto-refresh': 'Refreshes', 'local-retention': 'Keeps', 'show-excerpts': 'Excerpts', categorise: 'Categorises', group: 'Groups', analyse: 'Analyses' };
    return Object.entries(names).map(([k, n]) => `<span class="meta-s ${cap[k].available ? 'c-grn' : 'c-ink3'}">${esc(n)}: ${cap[k].available ? 'yes' : esc(cap[k].missing.map(m => m.reason).join(', '))}</span>`).join(' · ');
  }
  const when = iso => iso && Number.isFinite(Date.parse(iso)) ? esc(londonWhen(Date.parse(iso))) : 'never';   // Europe/London, GMT or BST (U1, decision D5)
  const statusLine = health => {
    if (session.refreshing) return session.progress ? `Refreshing: ${session.progress.read} source${session.progress.read === 1 ? '' : 's'} read so far` : 'Refreshing now';
    const ok = health.lastSuccessfulRefresh ? `Last successful refresh ${when(health.lastSuccessfulRefresh)}` : 'Not refreshed successfully yet';
    const a = session.lastAttempt;   // real session: the last ATTEMPT, kept apart from the last success
    if (!a || (a.kind === 'ok' && health.lastSuccessfulRefresh === a.at)) return ok;
    return `${ok}. Last attempt ${when(a.at)}: ${a.kind === 'partial' ? 'partly successful' : a.kind === 'ok' ? 'successful' : 'not successful'} (${esc(a.summary)})${a.timings && a.timings.firstReadableMs !== null ? `; first stories readable after ${(a.timings.firstReadableMs / 1000).toFixed(1)} s` : ''}${a.timings && a.timings.buildOk === false ? '; the pages could not be rebuilt' : ''}`;
  };

  // Deleting kept stories is destructive, so each Delete control only opens a confirmation. Nothing is sent until the confirm button inside it is used;
  // Cancel (or Escape) closes it and changes nothing. The region is hidden until opened, and the script in patches.mjs shows and hides it.
  const confirmOpener = (id, label) => `<button type="button" class="toggle" data-confirm-open aria-expanded="false" aria-controls="${id}">${label}</button>`;
  const confirmRegion = (id, heading, scopeText, api, body, confirmLabel) => `<div class="confirm" id="${id}" role="group" aria-labelledby="${id}-h" data-confirm hidden><p class="hl hC" id="${id}-h">${heading}</p><p class="body-s">${scopeText} The copies kept on this computer cannot be recovered once deleted. This does not unsubscribe you from any source and does not remove your saved links. It does not stop a later refresh from fetching a source's current stories again, if its rules allow and you are still subscribed.</p><div class="row gap16"><button type="button" class="btnk" data-api="${api}" data-body="${esc(JSON.stringify(body))}">${confirmLabel}</button><button type="button" class="toggle" data-confirm-cancel>Cancel</button></div></div>`;
  // The approval state on Sources and health (standing sessions only): one plain line, and whether it can be withdrawn here.
  function standingLine(sourceId, st) {
    if (session.mode !== 'standing') return null;
    let ledger; try { ({ ledger } = readLedger(ctx)); } catch (e) { return { state: 'unusable', text: `Standing approvals cannot be read (${e.code || 'error'}): nothing is collected.`, withdrawable: false }; }
    const r = currentRecord(ledger, sourceId);
    if (!r) return { state: 'none', text: 'No standing approval: not collected. Granting is done at the command line.', withdrawable: false };
    if (r.state === 'withdrawn') return { state: 'withdrawn', text: `Standing approval withdrawn ${when(r.stateAt)}: not collected.`, withdrawable: false };
    const cur = currentScopes(ctx, st.asOf), a = approvalStatus(r, cur.scopes ? cur.scopes.get(sourceId) : undefined, st.asOf);
    const reason = (a.reasons || [])[0];
    if (!a.usable) return { state: a.state, text: a.state === 'needs-review' ? `Standing approval needs review${reason ? `: ${reason.path} (${reason.detail})` : ''}. Not collected until granted again.` : a.state === 'lapsed' ? 'Standing approval lapsed: terms evidence over 24 months old (project policy). Not collected.' : `Standing approval ${a.state}: not collected.`, withdrawable: true };
    const ri = session.refreshInfo[sourceId];
    const next = ri && ri.nextAllowedAt ? ` Next refresh possible after ${when(ri.nextAllowedAt)}.` : '';
    const remind = a.evidence && a.evidence.state === 'reminder' ? ` Terms reviewed ${a.evidence.retrievedAt}: project policy suggests re-reading them.` : '';
    return { state: 'active', text: `Standing approval: active since ${when(r.grantedAt)}${a.narrowed ? ', narrowed' : ''}.${next}${remind}`, withdrawable: true };
  }
  const statusBlock = health => {
    const modeLine = session.mode === 'standing' ? '<p class="meta-s" data-session-mode="standing">Everyday refresh session: sources with a standing approval</p>' : session.mode === 'trial' ? '<p class="meta-s" data-session-mode="trial">Single-use trial session</p>' : '';
    return `${modeLine}<p class="meta" data-personal-status>${statusLine(health)}</p>${session.lastError ? `<p class="body-s c-red" role="alert">${esc(session.lastError)}</p>` : ''}`;
  };
  // Reading now's panel facts: the status, the next possible refresh (from the stored restrictions, never invented), how many stories are in memory,
  // and each subscribed source's state.
  function panelFacts(st, count) {
    const { cfg, user } = st, health = loadHealth(ctx), next = nextEligible(), held = holdsFor(ctx, cfg.sources);
    const srcs = cfg.sources.filter(s => user.subscriptions[s.id] === true).map(s => {
      const h = health.sources[s.id] || {}, ri = session.refreshInfo[s.id] || {};
      const word = held[s.id] ? 'Suspended: see Sources'
        : h.error ? 'Could not be read at the last attempt'
          : ri.nextAllowedAt && Date.parse(ri.nextAllowedAt) > now() ? `Next possible after ${esc(shortWhen(Date.parse(ri.nextAllowedAt), now()))}`
            : h.lastOk ? `Read ${esc(shortWhen(Date.parse(h.lastOk), now()))}` : 'Not read yet';
      return `<li><span class="ro-src-n">${esc(s.name)}</span><span class="ro-src-s">${word}</span></li>`;
    });
    return `${statusBlock(health)}<dl class="ro-facts">${next && next > now() ? `<dt>Next refresh possible</dt><dd>${esc(londonWhen(next))}</dd>` : ''}<dt>To read now</dt><dd><span data-ro-count>${esc(countWords(count))}</span>, in memory only</dd></dl>`
      + `<h2 class="ro-side-h">Your sources</h2>${srcs.length ? `<ul class="ro-srcs">${srcs.join('')}</ul>` : '<p class="body-s">No source is subscribed. <a class="hl" href="/subscriptions/">Subscriptions</a></p>'}`;
  }
  function dynamicPage(path, st) {
    const { cfg, user, O, S } = st; const store = loadStore(ctx), health = loadHealth(ctx);
    const status = statusBlock(health);
    if (path === '/live/') {
      // U2 reading layout: the stories in a reading column (the shared renderer), and a side panel with the freshness facts, each source's state and
      // Refresh. The reading-only status is said once, in the label above the list. The source's reviewed attribution is a credit line on each story.
      const r = readingNow('page', st), f = frameNow();
      // The facts are their own part, updated in place with the stories (finding C): Refresh and the link stay put, so a pressed button keeps the focus.
      const panel = `<aside class="ro-side" aria-labelledby="ro-side-h"><details class="ro-panel" data-ro-panel><summary class="ro-sum"><span id="ro-side-h" class="ro-sum-t">Freshness and sources</span><span class="ro-sum-s" data-ro-sum>${esc(f.short || '')} · ${esc(countWords(r.count))}</span></summary><div class="ro-panel-in">`
        + `<div data-ro-facts>${panelFacts(st, r.count)}</div>`
        + `<p class="ro-act"><button type="button" class="btnk" data-personal-refresh>Refresh</button></p><p class="meta-s"><a class="hl" href="/sources/">Sources and health</a></p></div></details></aside>`;
      return shell(st, 'Reading now', `<div class="ro-page">${panel}<div class="ro-main min0"><p class="ro-label ro-label-page">${LABEL_PAGE}</p>${slotHtml('page', r)}</div></div>`, '', { wide: true });
    }
    if (path === '/saved/') {
      // The one Saved list: the server-side bookmark store, nothing from the browser. A bookmark keeps the link and the person's own note; the
      // publisher's wording appears only while it may be kept, and the entry stays usable (link, note, removal) when it has expired.
      const catOf = labels(st), sessionT = sessionTitles(st);
      const rows = store.bookmarks.slice().reverse().map((b, n) => {
        const key = b.itemId || b.groupId; if (!key) return '';
        let host = ''; try { host = new URL(b.url).hostname; } catch { /* blank */ }
        // Decision D4: a link-only entry (reading-only, or its wording no longer kept) has a neutral title, the publisher and the destination host,
        // and says exactly what is kept. No headline is rebuilt from the address.
        const src = (S[b.source] || {}).name || b.source, t = savedTitle(b, sessionT), title = t.title || 'Saved article link';
        const from = t.from === 'session' ? `<span class="meta-s" data-title-from="session" data-ro-title-note="${t.key}">Headline shown from this session only: it is not saved.</span>` : t.from === 'label' ? '<span class="meta-s" data-title-from="label">Your label.</span>' : '';
        const labelForm = `<details class="saved-label"><summary><span>${b.label ? 'Change your label' : 'Add your own label'}</span></summary><form data-bookmark-label data-key="${esc(key)}"><label for="saved-label-${n}">Your label for this link, kept on this computer until you remove it. Leave it empty to remove it.</label><input id="saved-label-${n}" name="label" type="text" maxlength="120" autocomplete="off" value="${esc(b.label || '')}"><button type="submit">Save label</button></form></details>`;
        return `<li class="saved-row" data-saved-entry="${esc(key)}"${b.headline ? '' : ' data-link-only'}><div class="stack gap2"><span class="kk-s c-ink3">${kickerHtml(catOf(b.source, b.itemId, b.groupId), esc(src))}</span><a class="hl hD" href="/go/${encodeURIComponent(key)}">${t.from === 'session' ? `<span data-ro-title="${t.key}" data-neutral="Saved article link">${esc(title)}</span>` : esc(title)}</a>${b.headline ? '' : `<span class="meta-s">${esc(src)}${host ? ` · <span class="code">${esc(host)}</span>` : ''}</span><span class="meta-s" data-retention>Only the link is saved. Publisher wording is not retained.</span>`}${from}${b.note ? `<span class="body-s">${esc(b.note)}</span>` : ''}</div><button type="button" class="toggle tap" data-api="/api/bookmark" data-body="${esc(JSON.stringify({ key, remove: true }))}" aria-label="Remove from saved: ${esc(title)}${b.headline ? '' : ` (${esc(host || src)})`}"${t.from === 'session' ? ` data-ro-title-aria="${t.key}" data-neutral-aria="Remove from saved: Saved article link (${esc(host || src)})"` : ''}>Remove</button>${labelForm}</li>`;
      }).filter(Boolean);
      const SAVED_EXPLAIN = '<p class="body-s" data-explain="saved">A saved story is a link you chose to keep, with any note you wrote. It stays until you remove it. The publisher\'s wording on it stays only while its source\'s rules allow, and the entry keeps working without it. This is separate from the stories Observable Personal keeps by itself for the news pages, which are removed when their keeping time ends.</p>';
      return shell(st, 'Saved stories', rows.length
        ? `<p class="body-s">Kept by Observable Personal on this computer, never in the browser. <span data-saved-total>${rows.length}</span> saved.</p>${SAVED_EXPLAIN}<ul class="stack gap16" data-saved-page>${rows.join('')}</ul>`
        : '<p class="body-s" data-saved-empty>Nothing saved yet. Use the bookmark on any story to keep its link here.</p>' + SAVED_EXPLAIN + '<p class="body-s"><a class="hl" href="/">Back to the front page</a></p>');
    }
    if (path === '/history/') {
      const byItem = new Map(store.items.map(i => [i.id, i])), catOf = labels(st);
      const rows = user.history.slice().reverse().map(h => { const it = byItem.get(h.id); return `<li class="saved-row"><div class="stack gap2"><span class="kk-s c-ink3">${kickerHtml(S[h.source] ? catOf(h.source, h.id) : null, esc(S[h.source] ? S[h.source].name : h.source), when(h.at))}</span><span class="hl hD">${esc(it ? it.headline : 'Story no longer kept')}</span></div></li>`; });
      return shell(st, 'Reading history', `<p class="body-s">Only the story's identity and the time are recorded here, never the publisher's wording.</p>${rows.length ? `<p><button type="button" class="toggle" data-api="/api/history/clear" data-body="{}">Clear reading history</button></p><ul class="stack gap16">${rows.join('')}</ul>` : '<p class="body-s">Nothing read yet. Opening a story from Observable Personal records it here.</p>'}`);
    }
    if (path === '/preferences/') {
      const prefs = cleanPreferences(user.preferences, topics()), anyMarked = Object.keys(prefs.topics).length > 0;
      const label = { more: 'More', normal: 'Normal', less: 'Less' };
      const rows = topics().map(t => { const cur = levelOf(prefs, t.id); return `<li class="saved-row" data-topic="${esc(t.id)}"><div class="stack gap2"><span class="hl hD">${esc(t.name)}</span><span class="meta-s">${t.general ? (cur === 'more' ? 'General news: shown earlier, and a minimum share is kept whatever you choose' : cur === 'less' ? 'General news: shown later, but a minimum share is kept whatever you choose' : 'General news: a minimum share is kept whatever you choose') : cur === 'more' ? (t.kind === 'tag' ? 'Shown earlier in your briefing, even if its section is marked less' : 'Shown earlier in your briefing') : cur === 'less' ? (t.kind === 'tag' ? 'Shown later in your briefing, even if its section is marked more' : 'Shown later in your briefing') : (t.kind === 'tag' ? 'Follows the section each story is in' : 'Placed by coverage and recency')}</span></div><div class="row gap8" role="group" aria-label="${esc(t.name)}">${LEVELS.map(l => `<button type="button" class="toggle tap" aria-pressed="${cur === l}" data-level="${l}" data-api="/api/preferences" data-body="${esc(JSON.stringify({ topic: t.id, level: l }))}">${label[l]}</button>`).join('')}</div></li>`; });
      return shell(st, 'Your topics', `<p class="body-s">Mark a topic <b>More</b> to see its stories earlier in your daily briefing, or <b>Less</b> to see them later. This changes order and prominence only. Whatever you choose, the briefing keeps up to three top stories and a minimum share of general news (UK, World and Business), as far as eligible stories exist that day; when there are too few, the briefing says so rather than filling the gap. A topic you mark here decides over the broader section it sits in. Nothing here is learned from what you read. Only the topic and the level are kept, on this computer.</p><ul class="stack gap16" data-topic-list>${rows.join('')}</ul><p>${anyMarked ? '<button type="button" class="toggle tap" data-reset-topics data-api="/api/preferences" data-body="{&quot;reset&quot;:true}">Reset all topics to normal</button>' : '<span class="meta-s" data-no-marks>No topic is marked. The briefing follows coverage and recency.</span>'} <a class="hl" href="/briefing/">See the briefing</a></p>`);
    }
    if (path === '/subscriptions/') {
      const rows = cfg.sources.map((s, i) => { const on = user.subscriptions[s.id] === true; return `<li class="saved-row"><div class="stack gap2"><span class="hl hD">${esc(s.name)}</span><span>${sourceChips(s, O)}</span></div><div class="row gap16"><button type="button" class="toggle" aria-pressed="${on}" data-api="/api/subscribe" data-body="${esc(JSON.stringify({ sourceId: s.id, on: !on }))}">${on ? 'Subscribed' : 'Subscribe'}</button>${confirmOpener(`confirm-src-${i}`, 'Delete kept stories')}</div>${confirmRegion(`confirm-src-${i}`, `Delete the kept stories from ${esc(s.name)}?`, `This removes the headlines, links, excerpts, groups and search entries kept from ${esc(s.name)}.`, '/api/delete-source', { sourceId: s.id }, 'Yes, delete these kept stories')}</li>`; });
      const feeds = user.customFeeds.map(f => `<li class="body-s">${esc(f.url)}: requested ${when(f.addedAt)}, pending. Nothing is fetched from it in this version.</li>`);
      return shell(st, 'Subscriptions', `<p class="body-s" data-explain="subscriptions">Subscribing lets Observable Personal fetch a source when its rules allow it. Unsubscribing stops new requests to it and takes it off the news pages. It does not delete anything: stories already kept stay on this computer, out of sight, until their keeping time ends or you delete them. Subscribing again does not bring back what you deleted, but a later refresh may fetch the source's current stories again if its rules allow.</p><ul class="stack gap16">${rows.join('')}</ul><h2 class="hl hC">Deleting kept stories</h2><p class="body-s" data-explain="deletion">Each Delete button first asks you to confirm, and Cancel changes nothing. Confirming removes kept stories from this computer straight away: headlines, links, excerpts, groups and search entries. That cannot be undone. Your saved stories stay, but one whose publisher's wording is no longer kept shows only its link and your note. Deleting is not a block: while a source stays subscribed and its rules allow, a later refresh may fetch its current stories again, including earlier ones its feed still lists. Reading history and topic choices are separate and are cleared on their own pages.</p><h2 class="hl hC">Add a feed address</h2><p class="body-s">An address you add is only written down, as pending. Nothing is requested, and it gains no permission until its terms have been assessed.</p><form class="row gap16" data-custom-feed><label class="gh" for="cf">Feed address</label><input id="cf" name="url" type="url" placeholder="https://" required><button class="btnk" type="submit">Add</button></form><ul class="stack gap8">${feeds.join('')}</ul><div class="stack gap8"><p>${confirmOpener('confirm-all', 'Delete all kept stories')}</p>${confirmRegion('confirm-all', 'Delete all kept stories from every source?', 'This removes every headline, link, excerpt, group and search entry kept from all your sources.', '/api/delete-retained', {}, 'Yes, delete all kept stories')}</div>`);
    }
    if (path === '/sources/') {
      const held = holdsFor(ctx, cfg.sources);
      const rows = cfg.sources.map(s => {
        const h = health.sources[s.id] || {}, sub = user.subscriptions[s.id] === true, ri = session.refreshInfo[s.id] || {};
        let state; const hold = held[s.id];
        if (hold) state = `<b>Suspended</b> since ${when(hold.at)}: ${hold.httpStatus ? `the publisher answered HTTP ${hold.httpStatus}` : `held for review (${esc(hold.code)})`}${hold.scope === 'origin' ? ', for every reviewed feed at this address' : ''}. Not requested again until you review it; a refresh does not change this.`;
        else if (!sub) state = 'Not subscribed.';
        else if (h.error) state = `Could not be read at the last attempt (${esc(h.error)}). Your kept stories are unchanged; it is tried again at the next refresh${h.lastAttemptMs ? '' : ''}.`;
        else if (ri.status === 'skipped') state = `Skipped: ${esc(ri.reason)}. Next allowed ${when(ri.nextAllowedAt)}.`;
        else if (['not-due', 'deferred', 'blocked', 'cancelled', 'superseded'].includes(ri.status)) state = `Last refresh: ${esc(OUTCOME_WORDS[ri.status] || ri.status)}${ri.reason ? ` (${esc(ri.reason)})` : ''}.${h.lastOk ? ` Last read ${when(h.lastOk)}.` : ''}`;
        else if (ri.status === 'unavailable') state = `Not refreshed: ${esc(ri.reason)}.`;
        else state = h.lastOk ? `Working. Last read ${when(h.lastOk)}.` : 'Not read yet.';
        const ap = standingLine(s.id, st), i = cfg.sources.indexOf(s);
        const control = ap && ap.withdrawable ? `${confirmOpener(`confirm-wd-${i}`, 'Withdraw standing approval')}<div class="confirm" id="confirm-wd-${i}" role="group" aria-labelledby="confirm-wd-${i}-h" data-confirm hidden><p class="hl hC" id="confirm-wd-${i}-h">Withdraw the standing approval for ${esc(s.name)}?</p><p class="body-s">Refresh stops collecting this source, and a request to it in progress is cancelled. Its reading-only stories leave Reading now. Kept stories, saved links and notes stay. Granting again is done at the command line.</p><div class="row gap16"><button type="button" class="btnk" data-api="/api/standing/withdraw" data-body="${esc(JSON.stringify({ sourceId: s.id }))}">Withdraw</button><button type="button" class="toggle" data-confirm-cancel>Cancel</button></div></div>` : '';
        return `<li class="saved-row"><div class="stack gap2"><span class="hl hD">${esc(s.name)}</span><span class="meta">${state}</span>${ap ? `<span class="meta-s" data-standing="${esc(ap.state)}">${esc(ap.text)}</span>` : ''}<span>${sourceChips(s, O)}</span></div>${control}</li>`;
      });
      const rv = refreshOnOpenView(rooNow(now())), rooBlock = rv ? `<p class="body-s" id="refresh-on-open"><span data-roo-page>${esc(rv.text)}</span>${rv.canTurnOff ? ` ${ROO_OFF_BUTTON.replace('pbar-roo-off', 'roo-off')}` : ''}</p>` : '';
      return shell(st, 'Sources and health', `${status}${rooBlock}<p class="body-s" data-explain="sources">Each line shows what a source's rules allow here. <b>Keeps: yes</b> means its headlines and links may stay on this computer for a limited time and are then removed. A source that does not say so is read while this program runs and is never stored.</p><ul class="stack gap16">${rows.join('')}</ul>`);
    }
    return null;
  }

  // The item behind an id: a kept item, a reading-only item in memory, or a bookmark (whose wording may have expired but whose URL is the person's).
  function itemFor(id, st) {
    const rec = loadStore(ctx).items.find(i => i.id === id);
    if (rec) return { id: rec.id, title: rec.headline, url: rec.url, source: rec.source, ...(rec.org !== undefined ? { org: rec.org, orgFrom: rec.orgFrom } : {}) };   // provenance only for a source that needs it: a bookmark of its story carries the same minimum
    const t = session.transient.find(x => x.id === id && !x.lane); if (t) return { id: t.id, title: null, url: t.url, source: t.source };
    const b = loadStore(ctx).bookmarks.find(x => x.itemId === id || x.groupId === id); if (b) return { id: b.itemId || id, title: null, url: b.url, source: b.source };
    return null;
  }
  const safeTarget = (it, st) => { const s = it && st.S[it.source]; try { const x = new URL(it.url); return !!s && x.protocol === 'https:' && !x.username && !x.password && hostOk(s, x.href) ? x.href : null; } catch { return null; } };
  const keyToItem = (key, st) => { const maps = st.generation ? readMaps(ctx, st.generation.id) : null; const lead = maps && maps.leadOf && maps.leadOf[key]; return itemFor(lead || key, st); };
  const recordRead = (st, it) => { st.user.history.push({ id: it.id, source: it.source, at: new Date(now()).toISOString() }); st.user.history = st.user.history.slice(-500); saveUser(ctx, st.user); invalidate(); };

  async function api(req, res, path, body, st) {
    const { cfg, user, O, S } = st;
    switch (path) {
      case '/api/state': { const h = loadHealth(ctx), g = currentGeneration(ctx), ro = readingItems(st); return json(res, 200, { instance, frame: frameNow(), readingSig: readingSignature(ro, readingLanes(st)), readingKeys: readingKeysOf(st, ro), readingCount: ro.length, kept: keptSig(), today: todayLong(now()), mode: session.mode, progress: session.progress, adopted: session.adopted, refreshing: session.refreshing, building: session.building, pending: !st.generation || !!st.prefsStale || (!!st.presentationStale && session.building), lastSuccessfulRefresh: h.lastSuccessfulRefresh, lastAttempt: session.lastAttempt || null, generation: (g && g.id) || null, error: session.lastError, status: statusLine(h), sources: Object.fromEntries(cfg.sources.map(s => [s.id, { ...(h.sources[s.id] || {}), refresh: session.refreshInfo[s.id] || null }])) }); }
      case '/api/bookmarks': return json(res, 200, { saved: savedMeta(st) });
      case '/api/refresh': { const r = await doRefresh(); return json(res, 200, { ok: ['ok', 'already-refreshing', 'superseded'].includes(r.status), ...r }); }
      case '/api/preferences': return withLock(ctx, 'state', async () => {   // P4: a topic level, or a reset; nothing else is accepted
        let next;
        if (body.reset === true) next = emptyPreferences();
        else { try { next = setLevel(loadUser(ctx).preferences, topics(), body.topic, body.level); } catch (e) { return deny(res, 400, e.code || 'bad-request'); } }
        const u = loadUser(ctx); u.preferences = next; saveUser(ctx, u); invalidate(); reconcile(); return json(res, 200, { ok: true });
      });
      case '/api/subscribe': return withLock(ctx, 'state', async () => {
        if (!S[body.sourceId] || typeof body.on !== 'boolean') return deny(res, 400, 'bad-request');
        const u = loadUser(ctx); u.subscriptions[body.sourceId] = body.on; u.epoch = (u.epoch || 0) + 1; saveUser(ctx, u); invalidate(); reconcile(); return json(res, 200, { ok: true });
      });
      case '/api/bookmark': return withLock(ctx, 'state', async () => {
        const store = loadStore(ctx);
        if (typeof body.key !== 'string') return deny(res, 400, 'bad-request');
        if (body.remove) {
          const maps = st.generation ? readMaps(ctx, st.generation.id) : null, lead = maps && maps.leadOf && maps.leadOf[body.key];
          store.bookmarks = store.bookmarks.filter(b => ![body.key, lead].filter(Boolean).includes(b.itemId) && b.groupId !== body.key);
          persistStore(ctx, store, cfg, O); invalidate(); return json(res, 200, { ok: true });
        }
        const it = keyToItem(body.key, st); if (!it) return deny(res, 404, 'unknown-item');
        const note = typeof body.note === 'string' ? body.note.slice(0, 500) : '', tags = Array.isArray(body.tags) ? body.tags.filter(t => typeof t === 'string').slice(0, 10).map(t => t.slice(0, 40)) : [];
        try { bookmark(store, it, S, { note, tags, groupId: body.key !== it.id ? body.key : null }, O); } catch (e) { return deny(res, 400, e.code || 'refused'); }
        persistStore(ctx, store, cfg, O); invalidate(); return json(res, 200, { ok: true });
      });
      // The person's own label for a saved link: their words, kept with the bookmark until they change or remove it. Never filled from the
      // publisher's wording; plain text, one line, at most 120 characters.
      case '/api/bookmark-label': return withLock(ctx, 'state', async () => {
        if (typeof body.key !== 'string' || typeof body.label !== 'string') return deny(res, 400, 'bad-request');
        const store = loadStore(ctx), b = store.bookmarks.find(x => x.itemId === body.key || x.groupId === body.key); if (!b) return deny(res, 404, 'unknown-item');
        const label = body.label.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
        if (label) b.label = label; else delete b.label;
        persistStore(ctx, store, cfg, O); invalidate(); return json(res, 200, { ok: true });
      });
      case '/api/opened': return withLock(ctx, 'state', async () => {   // a click on an article link in a generated page: record the read
        const target = typeof body.key === 'string' ? keyToItem(body.key, st) : null;
        if (target && safeTarget(target, st)) recordRead(st, target);
        return json(res, 200, { ok: !!target });
      });
      case '/api/history/clear': return withLock(ctx, 'state', async () => { const u = loadUser(ctx); u.history = []; saveUser(ctx, u); invalidate(); return json(res, 200, { ok: true }); });
      case '/api/delete-source': return withLock(ctx, 'state', async () => {
        if (!S[body.sourceId]) return deny(res, 400, 'bad-request');
        const store = loadStore(ctx); deleteSource(store, body.sourceId); persistStore(ctx, store, cfg, O); clearValidators(ctx, [body.sourceId]);
        const u = loadUser(ctx); u.epoch = (u.epoch || 0) + 1; saveUser(ctx, u);
        session.transient = session.transient.filter(x => x.source !== body.sourceId); retireGenerations(ctx); invalidate(); scheduleBuild({ force: true }); return json(res, 200, { ok: true });
      });
      case '/api/delete-retained': return withLock(ctx, 'state', async () => {
        const store = loadStore(ctx); for (const s of cfg.sources) deleteSource(store, s.id); persistStore(ctx, store, cfg, O); clearValidators(ctx, cfg.sources.map(x => x.id));
        const u = loadUser(ctx); u.epoch = (u.epoch || 0) + 1; saveUser(ctx, u);
        session.transient = []; retireGenerations(ctx); invalidate(); scheduleBuild({ force: true }); return json(res, 200, { ok: true });
      });
      case '/api/custom-feed': return withLock(ctx, 'state', async () => {
        const url = typeof body.url === 'string' ? body.url.trim() : ''; let ok = false; try { const x = new URL(url); ok = x.protocol === 'https:' && !x.username && !x.password && url.length <= 300; } catch { /* invalid */ }
        if (!ok) return deny(res, 400, 'not-an-https-address');
        const u = loadUser(ctx); if (!u.customFeeds.some(f => f.url === url)) u.customFeeds.push({ url, addedAt: new Date(now()).toISOString(), status: 'pending' });
        saveUser(ctx, u); invalidate(); return json(res, 200, { ok: true, status: 'pending-not-fetched' });
      });
      case '/api/standing/withdraw': {   // PR 2: one source's standing approval, withdrawn from the page; a request of it on the wire is cancelled
        if (session.mode !== 'standing') return json(res, 409, { ok: false, error: 'not-a-standing-session' });
        const id = body && body.sourceId; if (typeof id !== 'string' || !S[id]) return json(res, 400, { ok: false, error: 'unknown-source' });
        try { await withdrawStanding(ctx, id, { by: 'app' }); } catch (e) { return json(res, 409, { ok: false, error: e.code || 'refused' }); }
        if (typeof session.abortSource === 'function') session.abortSource(id);
        invalidate(); return json(res, 200, { ok: true });
      }
      case '/api/refresh-on-open/disable': {   // Refresh on open: turned off from the page (token required, as every POST). Nothing can turn it on here.
        if (!real) return json(res, 409, { ok: false, error: 'not-a-real-session' });
        try { const r = await disableRefreshOnOpen(ctx); invalidate(); return json(res, 200, { ok: true, changed: r.changed }); } catch (e) { return json(res, 409, { ok: false, error: e.code || 'refused' }); }
      }
      case '/api/stop': json(res, 200, { ok: true }); setTimeout(() => (onStop ? onStop() : shutdown()), 20); return;
      default: return deny(res, 404, 'not-found');
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '').toLowerCase();
      if (!allowedHosts().has(host)) return deny(res, 421, 'bad-host');
      const origin = req.headers.origin; if (origin !== undefined && !allowedOrigins().has(origin)) return deny(res, 403, 'bad-origin');
      const sfs = req.headers['sec-fetch-site']; if (sfs !== undefined && !['same-origin', 'none'].includes(sfs)) return deny(res, 403, 'cross-site');
      if (!['GET', 'HEAD', 'POST'].includes(req.method)) return deny(res, 405, 'method');
      const u = new URL(req.url, `http://${host}`); const path = u.pathname;
      // The collection lock's live challenge (collection-lock.mjs): read-only, no token, nothing changed. It says whether THIS session holds the named lock.
      // The owner challenge (collection-lock.mjs): read-only, no token. It answers from this process's own registry, which is filled BEFORE a lock record
      // exists and emptied only after its release record exists, so there is no moment at which a lock this process is taking or holding is called "not
      // held" (review of PR #65: answering from session.lockOwnerId, set only once acquisition returned, left such a moment). It names the owner id it
      // was asked about, so the answer cannot be mistaken for one about another lock.
      if (path === '/api/collection-owner' && req.method === 'GET') { const id = String(u.searchParams.get('ownerId') || ''); return json(res, 200, { instance, homeId: ctx.homeId, ownerId: /^[0-9a-f]{32}$/.test(id) ? id : null, holding: /^[0-9a-f]{32}$/.test(id) && holdsCollection(id, ctx.homeId) }); }
      const st = reconcile();
      if (!st.ok && path.startsWith('/api/')) return deny(res, 503, 'configuration-unusable');
      if (!st.ok) return send(res, 503, shell(null, 'Configuration problem', `<p class="body-s">The permission configuration cannot be used (${esc(st.error)}). Nothing is shown until it is fixed; nothing from before is shown once it is.</p>`));
      if (req.method === 'POST') {
        const t = Buffer.from(String(req.headers['x-obs-token'] || '')), tk = Buffer.from(token);
        if (t.length !== tk.length || !timingSafeEqual(t, tk)) return deny(res, 403, 'token');
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return deny(res, 415, 'content-type');
        const chunks = []; let n = 0;
        for await (const c of req) { n += c.length; if (n > MAX_BODY) return deny(res, 413, 'too-large'); chunks.push(c); }
        let body = {}; try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { return deny(res, 400, 'bad-json'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return deny(res, 400, 'bad-json');
        if (!path.startsWith('/api/')) return deny(res, 404, 'not-found');
        return await api(req, res, path, body, st);
      }
      // U2: one reading-only section, rendered from memory for an in-place update. Read-only and content-bearing only for this loopback page: no token,
      // as for /api/state; the Host, Origin and Sec-Fetch-Site checks above apply, and the answer is never cached.
      if (path === '/api/reading-now' && req.method === 'GET') {
        // Every answer names this session (finding B): a page keeps only answers from the session that served it.
        const v = String(u.searchParams.get('variant') || '');
        if (v === 'panel') { const items = readingItems(st); return json(res, 200, { instance, variant: v, count: items.length, html: panelFacts(st, items.length) }); }
        if (!VARIANTS.includes(v)) return deny(res, 400, 'bad-variant');
        const items = readingItems(st), r = readingNow(v, st); return json(res, 200, { instance, variant: v, sig: r.sig, keys: readingKeysOf(st, items), count: r.count, words: countWords(r.count), html: r.html });
      }
      if (path.startsWith('/api/')) { if (!['/api/state', '/api/bookmarks'].includes(path)) return deny(res, 404, 'not-found'); return await api(req, res, path, {}, st); }
      if (path === '/_personal/first-run.css') return send(res, 200, FIRST_RUN_CSS, 'text/css; charset=utf-8');
      if (path === '/_personal/first-run.js') return send(res, 200, FIRST_RUN_JS, 'text/javascript; charset=utf-8');
      if (path === '/_personal/personal.js') return send(res, 200, PERSONAL_JS, 'text/javascript; charset=utf-8');
      if (path === '/_personal/personal.css') return send(res, 200, PERSONAL_CSS, 'text/css; charset=utf-8');   // for pages made before U1 (see upgradeOld)   // the first-run page's Refresh control (no generated layout exists yet)
      if (path === '/bookmarks/') { res.writeHead(302, { ...SECURITY, Location: '/saved/' }); return res.end(); }
      if (path.startsWith('/go/')) {
        let id; try { id = decodeURIComponent(path.slice(4)); } catch { return deny(res, 400, 'bad-path'); }
        const it = keyToItem(id, st), target = it && safeTarget(it, st);
        if (!target) return send(res, 404, shell(st, 'Not found', '<p class="body-s">That story is no longer available here.</p>'));
        // Only a deliberate, user-initiated navigation records a read: never HEAD, a prefetch or prerender, or a script/resource request.
        const h = req.headers, purpose = `${h.purpose || ''} ${h['sec-purpose'] || ''}`.toLowerCase();
        const deliberate = req.method === 'GET' && h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document' && h['sec-fetch-user'] === '?1' && !/prefetch|prerender/.test(purpose);
        if (deliberate) await withLock(ctx, 'state', async () => recordRead({ ...st, user: loadUser(ctx) }, it));
        // A fictional preview's publishers use reserved names (.example and similar) that can never resolve. Rather than send the browser to a
        // page that does not exist, say so here; the read has been recorded exactly as for a real destination.
        if (!real && isReservedHost(new URL(target).hostname)) {
          const name = (st.S[it.source] || {}).name || 'the publisher', host = new URL(target).hostname;
          return send(res, 200, shell(st, 'Fictional destination', `<p class="body-s" role="status">This is a fictional preview. <strong>${esc(name)}</strong> is an invented publisher, so there is no article at <span class="code">${esc(host)}</span>. With a real source this link would open the publisher's own article.</p><p class="body-s">The open was recorded in your reading history, as it would be for a real story.</p><p class="row gap16"><a class="btnk" href="/history/">Reading history</a><a class="btnl" href="/saved/">Saved stories</a><a class="btnl" href="/">Front page</a></p>`));
        }
        res.writeHead(302, { ...SECURITY, Location: target }); return res.end();
      }
      const dyn = ['/live/', '/saved/', '/history/', '/subscriptions/', '/sources/', '/preferences/'].includes(path) ? dynamicPage(path, st) : null;
      // Reading now may load exactly the reviewed channel images of the lanes it shows, nothing else from outside (a CSP path source is one exact file).
      const laneCsp = dyn && path === '/live/' ? laneImageCsp(st.cfg) : null;
      if (dyn) return send(res, 200, dyn, undefined, laneCsp ? { 'Content-Security-Policy': laneCsp } : {});
      const isAsset = /\.(?!html?$)[a-z0-9]{2,5}$/i.test(path);
      const sendFile = (file, headOnly) => { const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream', b = readFileSync(file); res.writeHead(200, { ...SECURITY, 'Content-Type': type, 'Content-Length': b.length }); res.end(headOnly ? undefined : b); };
      const sendShellAsset = (a, name, headOnly) => { const type = TYPES[extname(name).toLowerCase()] || 'application/octet-stream'; res.writeHead(200, { ...SECURITY, 'Content-Type': type, 'Content-Length': a.body.length }); res.end(headOnly ? undefined : a.body); };
      if (!st.generation) {
        // The layout files (no story among them) are still served, so the updating page and the other pages keep their look. Anything else asked for
        // while rebuilding must not receive a web page (the browser would report a type error).
        if (isAsset) { const f = shellAsset(path); if (f.body) return sendShellAsset(f, path, req.method === 'HEAD'); return send(res, 503, 'Updating', 'text/plain; charset=utf-8', { 'Retry-After': '3' }); }
        return send(res, 503, updatingPage(st), 'text/html; charset=utf-8', { 'Retry-After': '3' });
      }
      const r = safeFile(st.generation.id, path);
      if (r.bad) return deny(res, 400, 'bad-path');
      if (!r.file && isAsset) { const f = shellAsset(path); if (f.body) return sendShellAsset(f, path, req.method === 'HEAD'); }
      if (!r.file) { const nf = safeFile(st.generation.id, '/404.html'); return send(res, 404, nf.file ? injectMeta(readFileSync(nf.file, 'utf8'), st) : '<!doctype html><title>Not found</title><p>Not found.</p>'); }
      const type = TYPES[extname(r.file).toLowerCase()] || 'application/octet-stream';
      let body = readFileSync(r.file);
      // The home page holds the reading-only slot, which may show a pass-through lane (approved 17 December 2026): the same one-file image exception
      // as Reading now, for exactly the reviewed channel images and nothing else.
      let homeCsp = null;
      if (type.startsWith('text/html')) { const html = body.toString('utf8'); SLOT_RE.lastIndex = 0; if (SLOT_RE.test(html)) homeCsp = laneImageCsp(st.cfg); SLOT_RE.lastIndex = 0; body = Buffer.from(injectMeta(fillReading(html, st), st)); }
      res.writeHead(200, { ...SECURITY, ...(homeCsp ? { 'Content-Security-Policy': homeCsp } : {}), 'Content-Type': type, 'Content-Length': body.length }); res.end(req.method === 'HEAD' ? undefined : body);
    } catch (e) { logSafe(`request error: ${(e && e.code) || 'error'}`); if (!res.headersSent) deny(res, 500, 'internal'); else res.end(); }
  });
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, '127.0.0.1', ok); });
  boundPort = server.address().port;
  function shutdown() { return new Promise(r => { closed = true; stop.abort(); session.transient = []; server.closeAllConnections?.(); server.close(() => r()); }); }
  // Opening a real session makes NO request: it loads the existing state and builds the pages if there are none. Only Refresh starts the approved run.
  if (real) { if (!liveGenerationId()) (async () => { try { await scheduleBuild({ force: true }); } catch { /* reported on the page */ } })(); }
  // An existing home is looked at once at start (U1 corrections, finding A): pages made with an older presentation are rebuilt now, from what is kept,
  // without waiting for the first page to be asked for. No request is made.
  if (liveGenerationId()) { try { reconcile(); } catch { /* reported on the page */ } }
  else if (autoStart) (async () => { await doRefresh(); })();
  return {
    port: boundPort, url: `http://127.0.0.1:${boundPort}`, token, instance, session,
    // Inert until P5C: nothing in the program calls it. It takes the stories a run handed over (transient-handoff.mjs) and keeps them in memory only.
    adoptTransient: (fetchedIds, items) => { const n = adoptTransient(session, fetchedIds, items); invalidate(); return n; },
    // An approved run's result (P5C, not started): the one-shot hand-over, adopted once, re-decided whenever the state is recomputed, never written. Returns a count.
    adoptRun: result => { const n = real ? adoptOwnRun(result) : adoptRun(session, result); invalidate(); return n; },
    refresh: () => doRefresh(), openingRefresh, rebuild: () => scheduleBuild({ force: true }), reconcile,
    idle: async () => { while (session.refreshing || buildPromise || followUp) await (buildPromise || followUp || new Promise(r => setTimeout(r, 10))); },
    close: shutdown,   // closing stops a run in flight and ends every reading-only story
  };
}
