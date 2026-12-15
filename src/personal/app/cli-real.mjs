// Observable Personal: the REAL home's command line, for the controlled first trial (prepared 10 December 2026). `npm run personal:real -- <command>`
//
// Every safeguard stays where it is. This file collects nothing itself and accepts no transport, fetch function, clock, mode or address: the only
// way it reaches a publisher is the real session's Refresh, which calls the guarded approved run entry (plan, typed hash, single-use approval,
// expiry, identifier, per-request permission and endpoint checks, robots.txt, rate limits, network guard). It refuses a fictional preview home.
//
//   init       [--home DIR]                     create an EMPTY real home (default %LOCALAPPDATA%\Observable\personal); no configuration, no identifier
//   configure  --file FILE [--replace]          record a reviewed configuration (the proposed-inactive file's `configuration`), bound to this home
//   identify   --contact-route-monitored no|yes [--contact-url URL]
//                                                record the operator identifier, truthfully; prints the identifier each source would send
//   plan       --file FILE [--hours N]          prepare the exact single-use plan (from the file's `firstRunPlan`) for this home and a window of N hours
//                                                (default 24, at most 168), check it, save it, and print it with its hash. Nothing is approved.
//   approve    --hash HASH [--minutes N]        record the approval after the person has typed the hash shown by `plan` (default 60 min, at most 1440)
//   start      [--port N]                       start an EVERYDAY session: Refresh collects through standing approvals only (PR 2); no request until Refresh
//   start      --no-refresh                     the same, without the one Refresh on open for this session (the setting is unchanged)
//   start --trial [--port N]                    start the single-use TRIAL session: Refresh runs the prepared, approved plan once; no request until Refresh
//   refresh-on-open [--enable | --disable]       Refresh on open (default off): show it; turn it on after a typed confirmation listing the standing
//                                                approvals it covers; or turn it off. When on, `start` counts as one press of Refresh for those sources.
//   collection-lock                            READ-ONLY: what the home's collection lock says and what can be proved about it (it never breaks one)
//   status                                     configuration, identifier, plan and approval state, suspensions, last refresh, standing approvals
//                                                (content-free; writes nothing)
//   stop                                       ask the running session to close (it stops any run in flight)
//
// Standing per-source approvals (PR 1 records them; since PR 2 an everyday session's manual Refresh collects through them). See docs/product/PERSONAL-STANDING-APPROVALS.md
// and docs/product/PERSONAL-STANDING-REFRESH.md.
//   eligibility [--source ID]                  READ-ONLY: for each configured source, whether a successful single-use trial of its exact feed address is
//                                                verified by the trial's own files, and whether eligibility is recorded. Writes nothing.
//   eligibility --record --source ID           record that verified trial evidence in state/trial-eligibility.json (content-free; never changes the trial files)
//   grant --source ID                          show the exact scope a standing approval would bind, then record it if the person types the source id
//   renew --source ID                          the same, for a source that already has a standing approval (re-confirmation; never resets the terms age)
//   withdraw --source ID                       withdraw the source's standing approval
//   approvals                                  list the standing approvals, after lowering any ceiling a narrowing requires (never widens anything)
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import http from 'node:http';
import { installNetworkGuard } from './guard.mjs';
import { initPersonalHome } from '../../product/context.mjs';
import { openHome, atomicWrite, readJson, defaultUser, rel, loadHealth } from './home.mjs';
import { emptyStore } from '../retention.mjs';
import { validatePersonalConfig } from '../config.mjs';
import { identificationOf } from '../identification.mjs';
import { IDENTIFIER_RECORD, identifierStatus, userAgentFor } from './operator-id.mjs';
import { validatePlan, planHash, describePlan, recordApproval, checkApproval, APPROVALS_FILE } from './run-plan.mjs';
import { checkProjectPolicy } from './project-policy.mjs';
import { holdsFor } from './fetch-state.mjs';
import { startRealSession } from './real-session.mjs';
import { inspectCollectionLock } from './collection-lock.mjs';
import { prepareGrant, confirmGrant, withdrawStanding, listStanding, commitHomeChange, readLedger, approvalStatus, currentScopes } from './standing-ledger.mjs';
import { scopeCode } from './standing-scope.mjs';
import { refreshOnOpenStatus, prepareEnable, confirmEnable, disableRefreshOnOpen, coverGrantedApproval, grantCoverLine, readRefreshOnOpen } from './refresh-on-open.mjs';
import { attemptWords } from './frame.mjs';
import { findTrialEvidence, verifyEligibility, recordEligibility, readEligibility, keepPlanCopy, preserveCurrentPlan } from './trial-eligibility.mjs';

export const PLAN_FILE = 'state/trial-plan.json';   // the prepared plan and, once approved, its nonce (the approval itself is in the approval ledger)
const programVersion = () => JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;

// `harness` exists for the offline tests only (not a command-line option): it marks a temporary test home, which the program refuses to create outside the
// system's temporary folder and which is the only kind of home allowed in CI.
// `ask` (tests only) answers a confirmation prompt; the command line reads the answer from the terminal.
async function askTerminal(question) {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
}
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

// `startSession` (tests only, like `ask`): the session with the run entries' offline seams, so `start` and Refresh on open run against fictional servers.
export async function main(argv, { env = process.env, out = s => console.log(s), now = () => Date.now(), onSession = null, harness = false, ask = askTerminal, startSession = startRealSession } = {}) {
  installNetworkGuard();
  const cmd = argv[0] || 'help', flag = n => { const i = argv.indexOf('--' + n); return i > 0 ? argv[i + 1] : null; }, has = n => argv.includes('--' + n);
  const base = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Observable') : join(homedir(), '.observable');
  const home = resolve(flag('home') || join(base, 'personal'));
  const open = () => {
    if (!existsSync(home)) throw new Error(`No Personal home at ${home}. Create it with: npm run personal:real -- init`);
    const ctx = openHome(home);
    if (ctx.fictionalPreview) throw new Error(`${home} is a fictional preview home; these commands work only on the real home.`);
    return ctx;
  };
  const record = join(home, 'state', 'server.json');
  const readFile = f => JSON.parse(readFileSync(resolve(f), 'utf8'));
  switch (cmd) {
    case 'init': {
      const real = initPersonalHome(home, { harness });   // refuses a home inside the repository, a synced folder, a link on the path, or a folder that is not empty
      const ctx = openHome(real);
      atomicWrite(ctx, rel.user, { ...defaultUser(), subscriptions: {} }); atomicWrite(ctx, rel.store, emptyStore()); atomicWrite(ctx, rel.health, { sources: {}, lastSuccessfulRefresh: null });
      out(`Empty Observable Personal home created: ${real}\nHome id: ${ctx.homeId}\nNo configuration, identifier, plan or approval has been recorded. Nothing has been requested.`);
      return { home: real, homeId: ctx.homeId };
    }
    case 'configure': {
      const ctx = open(), f = flag('file'); if (!f) throw new Error('--file is required');
      if (existsSync(join(ctx.home, rel.config)) && !has('replace')) throw new Error('This home already has a configuration. Use --replace to replace it with a reviewed one.');
      const raw = readFile(f), cfg = raw.kind === 'proposed-inactive-real-configuration' ? raw.configuration : raw;
      const c = { ...JSON.parse(JSON.stringify(cfg)), homeId: ctx.homeId, fictional: false };
      validatePersonalConfig(c, { today: new Date(now()).toISOString().slice(0, 10) });
      for (const s of c.sources) if (!identificationOf(s)) throw new Error(`${s.id}: its identification requirement is unresolved; a source must have a reviewed requirement before it is configured for real use.`);
      // Committed with the standing approvals under their lock (standing-ledger.mjs commitHomeChange): the home as it is now is evaluated and recorded,
      // then the configuration is written, then evaluated again. A narrowing lowers the ceiling; a widening or restoration needs review. No ledger: only the write.
      await commitHomeChange(ctx, { now: now(), write: () => atomicWrite(ctx, rel.config, c) });
      const u = readJson(ctx, rel.user, defaultUser()); u.subscriptions = Object.fromEntries(c.sources.map(s => [s.id, true])); atomicWrite(ctx, rel.user, u);
      out(`Configuration recorded for this home (${c.sources.length} source(s), subscribed): ${c.sources.map(s => s.id).join(', ')}.\nNothing has been requested.`);
      return { sources: c.sources.map(s => s.id) };
    }
    case 'identify': {
      const ctx = open(), m = flag('contact-route-monitored');
      if (m !== 'no' && m !== 'yes') throw new Error('State truthfully whether the contact route is monitored: --contact-route-monitored no   (or yes)');
      const url = flag('contact-url'), rec = { activatedAt: new Date(now()).toISOString(), contactRouteMonitored: m === 'yes', ...(url ? { contactUrl: url } : {}) };
      const st = identifierStatus(rec); if (!st.active) throw new Error(`The identifier record is not valid: ${st.reason}`);
      const cfg = readJson(ctx, rel.config, null), lines = [];
      for (const s of (cfg && cfg.sources) || []) { let ua; try { ua = userAgentFor(rec, programVersion(), identificationOf(s)); } catch (e) { ua = `not usable (${e.code})`; } lines.push(`  ${s.id} (${identificationOf(s) || 'unresolved'}): ${ua}`); }
      await commitHomeChange(ctx, { now: now(), write: () => atomicWrite(ctx, IDENTIFIER_RECORD, rec) });   // as for configure
      out(`Operator identifier recorded. Contact route monitored: ${m}.${url ? ` Contact URL: ${url}.` : ' No contact URL.'}\nEach configured source would be sent:\n${lines.join('\n') || '  (no source configured yet)'}`);
      return rec;
    }
    case 'plan': {
      const ctx = open(), f = flag('file'); if (!f) throw new Error('--file is required');
      const hours = Number(flag('hours') || 24); if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('--hours must be a whole number from 1 to 168');
      const raw = readFile(f), tpl = raw.firstRunPlan || raw, t = now();
      const plan = { ...JSON.parse(JSON.stringify(tpl)), homeId: ctx.homeId, createdAt: new Date(t - 60_000).toISOString(), expiresAt: new Date(t + hours * 3600_000).toISOString() };
      validatePlan(plan); checkProjectPolicy(plan);
      const cfg = readJson(ctx, rel.config, null); if (!cfg) throw new Error('Record the configuration first (configure).');
      for (const p of plan.sources) { const s = cfg.sources.find(x => x.id === p.sourceId); if (!s || !(s.scope.feedUrls || []).includes(p.feedUrl)) throw new Error(`${p.sourceId}: the plan's feed address is not the configured one`); }
      // The plan being replaced is kept under its own hash FIRST (it may be the only copy of a successful trial's plan), then the new one, and only then is
      // trial-plan.json replaced: a copy that cannot be kept stops the command before anything is replaced.
      preserveCurrentPlan(ctx);
      try { keepPlanCopy(ctx, plan); } catch (e) { throw new Error(`The new plan could not be kept under state/trial-plans/ (${e.code || e.message}); nothing was replaced.`); }
      atomicWrite(ctx, PLAN_FILE, { plan, nonce: null });
      out(`${describePlan(plan)}\n\nPlan hash:\n${planHash(plan)}\n\nNothing is approved. To approve this exact plan, type its hash:  npm run personal:real -- approve --hash <the hash above>`);
      return { plan, hash: planHash(plan) };
    }
    case 'approve': {
      const ctx = open(), saved = readJson(ctx, PLAN_FILE, null); if (!saved || !saved.plan) throw new Error('No prepared plan. Run plan first.');
      const typed = flag('hash'); if (!typed) throw new Error('--hash is required: type the hash that plan printed');
      const minutes = Number(flag('minutes') || 60);
      const nonce = recordApproval(ctx, saved.plan, { typedHash: typed, now: now(), validForMinutes: minutes });   // refuses a hash that is not this plan's
      atomicWrite(ctx, PLAN_FILE, { plan: saved.plan, nonce });
      const a = readJson(ctx, APPROVALS_FILE, { approvals: {} }).approvals[nonce];
      out(`Approved: plan ${planHash(saved.plan)}, for one run, until ${a.expiresAt}.\nNothing has been requested. Start the session (start) and press Refresh to run it.`);
      return { nonce };
    }
    case 'status': {
      const ctx = open(), cfg = readJson(ctx, rel.config, null), id = identifierStatus(readJson(ctx, IDENTIFIER_RECORD, null)), saved = readJson(ctx, PLAN_FILE, null), h = loadHealth(ctx);
      let approval = 'none';
      if (saved && saved.nonce) { try { checkApproval(ctx, saved.plan, saved.nonce, now()); approval = 'approved and unused'; } catch (e) { approval = `not usable (${e.code})`; } }
      const st = { home: ctx.home, homeId: ctx.homeId, sources: cfg ? cfg.sources.map(s => ({ id: s.id, identification: identificationOf(s) || 'unresolved' })) : [], identifier: id.active ? { active: true, contactRouteMonitored: id.contactRouteMonitored, contactUrl: id.contactUrl } : { active: false, reason: id.reason }, plan: saved && saved.plan ? planHash(saved.plan) : null, approval, suspended: cfg ? holdsFor(ctx, cfg.sources) : {}, lastSuccessfulRefresh: h.lastSuccessfulRefresh, standing: standingSummary(ctx, now()) };
      out(JSON.stringify(st, null, 2)); return st;
    }
    case 'start': {
      // `start` opens an everyday (standing) session; `start --trial` the single-use trial session. Neither falls back to the other (decision 6).
      const ctx = open(), port = Number(flag('port') || 4398), trial = has('trial');
      if (!trial) {
        let down;
        const s = await startSession(ctx, { mode: 'standing', port, log: m => console.error(m), onStop: async () => { await down(); if (!onSession) process.exit(0); } });
        mkdirSync(dirname(record), { recursive: true });
        writeFileSync(record, JSON.stringify({ port: s.port, token: s.token, instance: s.instance, home: ctx.home, mode: 'standing', startedAt: new Date().toISOString() }), { mode: 0o600 });
        let usable = 0; try { const { ledger } = readLedger(ctx); usable = ledger.approvals.filter(r => r.supersededBy === null && r.state === 'active').length; } catch { /* reported on the page */ }
        out(`Observable Personal is running: ${s.url}/\nEveryday refresh session. No publisher has been contacted. ${usable ? `Refresh collects the ${usable} source${usable === 1 ? '' : 's'} with an active standing approval, within their limits.` : 'No source has a standing approval yet, so Refresh sends nothing.'}\nClose: Ctrl+C here, or  npm run personal:real -- stop\n${rooStartLine(refreshOnOpenStatus(ctx, { now: now() }), has('no-refresh'))}`);
        down = async () => { try { rmSync(record, { force: true }); } catch { /* ignore */ } await s.close(); };
        // Refresh on open: once, now that the session listens and its record is written. The server reads the setting afresh and makes one ordinary
        // Refresh only if it is on and covers a source; `--no-refresh` skips it for this session. Nothing here repeats or retries it.
        const opening = s.openingRefresh({ skip: has('no-refresh') }).then(r => { if (r && r.attempt) out(`${attemptWords(r.attempt)}.`); return r; }, e => ({ status: 'failed', code: e.code || 'error' }));
        if (onSession) return onSession(s, down, opening);
        process.on('SIGINT', async () => { await down(); process.exit(0); }); process.on('SIGTERM', async () => { await down(); process.exit(0); });
        return s;
      }
      const saved = readJson(ctx, PLAN_FILE, null);
      let approved = null;
      if (saved && saved.nonce) { try { checkApproval(ctx, saved.plan, saved.nonce, now()); approved = { plan: saved.plan, nonce: saved.nonce }; } catch (e) { out(`The prepared approval is not usable (${e.code}); the session starts without one, so Refresh will say no approved run is available.`); } }
      let down;
      const s = await startSession(ctx, { mode: 'trial', approved, port, log: m => console.error(m), onStop: async () => { await down(); if (!onSession) process.exit(0); } });
      mkdirSync(dirname(record), { recursive: true });
      writeFileSync(record, JSON.stringify({ port: s.port, token: s.token, instance: s.instance, home: ctx.home, mode: 'trial', startedAt: new Date().toISOString() }), { mode: 0o600 });
      out(`Observable Personal is running: ${s.url}/\nSingle-use trial session. No publisher has been contacted. ${approved ? 'Press Refresh in the page to run the approved plan once.' : 'No approved run is available.'}\nClose: Ctrl+C here, or  npm run personal:real -- stop${readRefreshOnOpen(ctx).state === 'on' ? '\nRefresh on open does not apply to a trial session: it never collects on its own.' : ''}`);
      down = async () => { try { rmSync(record, { force: true }); } catch { /* ignore */ } await s.close(); };
      if (onSession) return onSession(s, down);
      process.on('SIGINT', async () => { await down(); process.exit(0); }); process.on('SIGTERM', async () => { await down(); process.exit(0); });
      return s;
    }
    case 'stop': {
      open(); let rec = null; try { rec = JSON.parse(readFileSync(record, 'utf8')); } catch { /* none */ }
      if (!rec) { out('Not running.'); return null; }
      const ok = await new Promise(r => { const q = http.request({ host: '127.0.0.1', port: rec.port, method: 'POST', path: '/api/stop', timeout: 2000, headers: { host: `127.0.0.1:${rec.port}`, origin: `http://127.0.0.1:${rec.port}`, 'content-type': 'application/json', 'x-obs-token': rec.token } }, m => { m.resume(); r(m.statusCode === 200); }); q.on('error', () => r(false)); q.on('timeout', () => { q.destroy(); r(false); }); q.end('{}'); });
      if (!ok) rmSync(record, { force: true });
      out(ok ? 'Closing Observable Personal.' : 'Not running (the old record was removed). No process was touched.'); return ok;
    }
    case 'eligibility': {
      const ctx = open(), only = flag('source'), cfg = readJson(ctx, rel.config, null);
      if (!cfg) throw new Error('Record the configuration first (configure).');
      if (has('record')) {
        if (!only) throw new Error('--record needs --source ID');
        const s = cfg.sources.find(x => x.id === only); if (!s) throw new Error(`${only}: not a configured source`);
        const r = await recordEligibility(ctx, s.id, (s.scope && s.scope.feedUrls || [])[0], { now: now() });
        out(`${r.created ? 'Recorded' : 'Already recorded'}: ${s.id} is eligible for a standing approval at ${r.entry.feedUrl}, from the single-use trial run ${r.entry.runRecord} (plan ${r.entry.planHash}, approval ${r.entry.approval}, consumed ${r.entry.approvalUsedAt}).\nThe trial ledger, plan file and run records were not changed. No approval was granted. Nothing has been requested.`);
        return r;
      }
      // Read-only: nothing in this branch writes to the home.
      let recorded = null; try { recorded = readEligibility(ctx); } catch (e) { recorded = { error: e.code || e.message }; }
      const rows = cfg.sources.filter(s => !only || s.id === only).map(s => {
        const feed = (s.scope && s.scope.feedUrls || [])[0] || null;
        let rec; try { const e = verifyEligibility(ctx, s.id, feed); rec = { verified: true, runRecord: e.runRecord, planHash: e.planHash, approval: e.approval }; } catch (e) { rec = { verified: false, reason: e.code || e.message }; }
        const ev = feed ? findTrialEvidence(ctx, s.id, feed) : { found: [], problems: [] };
        return { sourceId: s.id, feedUrl: feed, recorded: rec, trialEvidence: ev.found.map(f => ({ runRecord: f.runRecord, runAt: f.runAt, planHash: f.planHash, approval: f.approval, approvalUsedAt: f.approvalUsedAt, userAgent: f.userAgent, outcome: f.outcome })), notVerified: ev.problems };
      });
      const res = { homeId: ctx.homeId, eligibilityRecord: recorded && recorded.error ? recorded : recorded && recorded.absent ? 'absent' : 'present', sources: rows };
      out(JSON.stringify(res, null, 2) + '\nRead only: nothing was written. To record verified evidence: eligibility --record --source ID');
      return res;
    }
    case 'grant': case 'renew': {
      const ctx = open(), id = flag('source'); if (!id) throw new Error('--source ID is required');
      let prepared = prepareGrant(ctx, id, { now: now(), mode: cmd });
      for (let round = 0; round < 3; round++) {
        // Refresh on open: the setting as shown in this text is the consent; coverage is decided against exactly this, never re-read after the answer.
        const shownRoo = readRefreshOnOpen(ctx);
        out(`${prepared.text}\n\nIf you confirm, future refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied. With Refresh on open turned on, starting Observable counts as starting one. ${grantCoverLine(shownRoo)}\n\nNothing is recorded yet. ${cmd === 'renew' ? 'Renewing never resets the terms evidence age.' : ''} To ${cmd} exactly the scope above, type the source id; anything else cancels.`);
        const typed = String(await ask(`Type ${id} to ${cmd} scope ${prepared.code}: `) || '').trim();
        if (typed !== id) { out('Cancelled. Nothing was recorded.'); return { recorded: false }; }
        try {
          const coverShown = shownRoo.state === 'on';   // what the text above said, as it was shown
          const r = await confirmGrant(ctx, prepared, typed, { now: now() });
          // Refresh on open: covered only by the setting the text above displayed, and only if that same setting is still in force (refresh-on-open.mjs).
          let covered = false; if (coverShown) { try { covered = await coverGrantedApproval(ctx, r.id, { shown: shownRoo }); } catch { covered = false; } }
          out(`Recorded: standing approval ${r.id} for ${id}, scope code ${scopeCode(r.digest)}.\nFuture refreshes you start may collect this source while its standing approval is active and its retrieval conditions are satisfied. With Refresh on open turned on, starting Observable counts as starting one.${coverShown ? (covered ? ' Refresh on open covers this approval.' : ' Refresh on open changed while this was open, so this approval is not covered. To include it: refresh-on-open --enable.') : ''} Nothing has been requested.`);
          return { recorded: true, ...r, refreshOnOpen: covered };
        } catch (e) {
          if (e.code === 'scope-changed-while-open') { out('The reviewed record changed while this was open. Nothing was recorded. This is the scope now:'); prepared = e.prepared; continue; }
          if (e.code === 'approvals-changed-while-open') { out('The standing approvals changed while this was open. Nothing was recorded. This is the scope now:'); prepared = prepareGrant(ctx, id, { now: now(), mode: cmd }); continue; }
          throw e;
        }
      }
      out('The record kept changing while it was open. Nothing was recorded.'); return { recorded: false };
    }
    case 'refresh-on-open': {
      const ctx = open();
      if (has('enable') && has('disable')) throw new Error('Give --enable or --disable, not both.');
      if (has('disable')) {
        const r = await disableRefreshOnOpen(ctx);
        out(r.changed ? 'Refresh on open is off. From the next start, starting Observable collects nothing; press Refresh when you want news. Nothing has been requested.' : 'Refresh on open was already off. Nothing was changed.');
        return r;
      }
      if (!has('enable')) {   // read only
        const st = refreshOnOpenStatus(ctx, { now: now() });
        out(`${rooStartLine(st, false).replace('collecting the sources that are due', `on, for ${st.covered.length} source${st.covered.length === 1 ? '' : 's'}: ${st.covered.map(c => c.sourceId).join(', ')}`)}\nTurn it on: refresh-on-open --enable   Turn it off: refresh-on-open --disable`);
        return st;
      }
      let prepared = prepareEnable(ctx, { now: now() });
      for (let round = 0; round < 3; round++) {
        if (!prepared.rows.length) { out('No subscribed source has an active standing approval, so Refresh on open would collect nothing. Nothing was recorded.'); return { recorded: false }; }
        out(`${prepared.text}\n\nNothing is recorded yet. To turn on Refresh on open for exactly the ${prepared.rows.length === 1 ? 'approval' : `${prepared.rows.length} approvals`} above, type enable; anything else cancels.`);
        const typed = String(await ask('Type enable to turn on Refresh on open: ') || '').trim();
        if (typed !== 'enable') { out('Cancelled. Nothing was recorded. Refresh on open is unchanged.'); return { recorded: false }; }
        try {
          const rec = await confirmEnable(ctx, prepared, typed, { now: now() });
          out(`Refresh on open is on, for ${rec.confirmedApprovals.length} standing approval${rec.confirmedApprovals.length === 1 ? '' : 's'}. From the next start, starting Observable counts as one press of Refresh for them. Nothing has been requested.`);
          return { recorded: true, ...rec };
        } catch (e) {
          if (e.code === 'approvals-changed-while-open') { out('The standing approvals changed while this was open. Nothing was recorded. This is what it would cover now:'); prepared = prepareEnable(ctx, { now: now() }); continue; }
          throw e;
        }
      }
      out('The standing approvals kept changing while this was open. Nothing was recorded.'); return { recorded: false };
    }
    case 'withdraw': {
      const ctx = open(), id = flag('source'); if (!id) throw new Error('--source ID is required');
      const r = await withdrawStanding(ctx, id, { now: now(), by: 'command' });
      out(`Withdrawn: the standing approval for ${id} (${r.id}). Kept stories, saved links and notes are unchanged.`); return r;
    }
    case 'approvals': {
      const ctx = open(), r = await listStanding(ctx, { now: now() });
      const lines = r.absent ? ['No standing approvals: this home has no standing-approval ledger yet. Nothing is collected through one.'] : r.rows.map(x => `${x.sourceId}: ${x.state}${x.usable ? '' : ' (not usable)'}, ${x.kind} ${x.since}, ceiling ${x.ceiling}${x.narrowings ? `, narrowed ${x.narrowings} time(s)` : ''}${x.evidence && x.evidence.retrievedAt ? `; terms reviewed ${x.evidence.retrievedAt}${x.evidence.state === 'reminder' ? ' (project policy: consider re-reading them)' : ''}` : ''}${x.reasons && x.reasons.length ? `; ${x.reasons.map(q => `${q.path}: ${q.detail}`).join('; ')}` : ''}`);
      out(lines.join('\n') || 'No current standing approvals.'); return r;
    }
    case 'collection-lock': {   // read only: what the collection lock says now and what can be proved about it; it never breaks a lock
      const ctx = open(), r = await inspectCollectionLock(ctx);
      const words = { none: 'No collection lock has been taken in this home.', free: 'Free: the last collection released it.', held: 'Held: an Observable session is collecting now.', recoverable: 'Free to recover: its owner is provably gone; the next Refresh takes it over.', ambiguous: 'Not provably free: its owner process may still be running, so no Refresh will take it over.' };
      out(`${words[r.state] || r.state}${r.reason ? ` (${r.reason})` : ''}\n${JSON.stringify(r, null, 2)}${r.state === 'ambiguous' ? '\nRecovery: close every Observable window, then restart the computer. The lock is then provably abandoned and the next Refresh recovers it. Nothing here removes it.' : ''}`);
      return r;
    }
    default: out('Commands: init | configure | identify | plan | approve | start [--trial | --no-refresh] | status | stop | eligibility | grant | renew | withdraw | approvals | refresh-on-open | collection-lock   (see the top of src/personal/app/cli-real.mjs)'); return null;
  }
}

// The line `start` prints about Refresh on open (the session itself decides, reading the setting again; this only says what to expect).
function rooStartLine(st, skip) {
  const n = st.covered.length, u = st.uncovered.length, uncov = u ? ` ${u} source${u === 1 ? '' : 's'} with a standing approval ${u === 1 ? 'is' : 'are'} not covered until you confirm again (refresh-on-open --enable).` : '';
  if (st.state === 'on' && n) return skip ? `Refresh on open: skipped for this session (--no-refresh). It stays on, for ${n} source${n === 1 ? '' : 's'}.${uncov}` : `Refresh on open: collecting the sources that are due.${uncov}`;
  if (st.state === 'on') return `Refresh on open is on but covers no source now, so nothing is collected.${uncov || ' Confirm it again: refresh-on-open --enable'}`;
  if (st.state === 'unreadable') return 'Refresh on open: off (its setting could not be read).';
  if (st.state === 'unknown') return 'Refresh on open: the standing approvals cannot be read, so nothing is collected on opening.';
  return 'Refresh on open: off.';
}

// What `status` shows of the standing approvals: in memory only (status writes nothing; `approvals` persists a narrowing).
function standingSummary(ctx, nowMs) {
  let r; try { r = readLedger(ctx); } catch (e) { return { ledger: 'not usable', reason: e.code || e.message }; }
  if (r.absent) return { ledger: 'absent', approvals: [] };
  const today = isoDay(nowMs), cur = currentScopes(ctx, today);
  return { ledger: 'present', revision: r.ledger.revision, approvals: r.ledger.approvals.filter(x => x.supersededBy === null).map(x => { const st = approvalStatus(x, cur.scopes ? cur.scopes.get(x.sourceId) : undefined, today); return { sourceId: x.sourceId, state: st.state, usable: !cur.unusable && st.usable }; }) };
}
