// RESEARCH ONLY. group-2 story grouping (M2 PR 2). It FAILED its held-out
// acceptance criteria and is not used by production: nothing outside
// research/grouping/ may import this file. See research/grouping/README.md.
// Relative to commit 65462c0 (PR #12) the only changes are this header and the
// lexicon import path; the algorithm and PARAMS are byte-for-byte the same.
// Deterministic and precision-first.
//
// 1. Features. Headline words are lower-cased, stemmed and mapped through
//    standard synonyms (lexicon.mjs). Distinctive numbers, named
//    reporting periods, places and an event type are extracted from the
//    headline. A summary is read only where the source register explicitly
//    permits it (summaryGroupingAllowed in summary-scope.mjs, a proposal); only hashed word keys
//    are kept from it, never its text.
// 2. Weights. TF-IDF, with document frequencies over the reports published in
//    the PARAMS.windowHours before each report (a sliding window, so a rebuild
//    and an incremental run see the same statistics).
// 3. Candidates. An inverted index of the report's rarest words, limited to
//    reports within the window either side.
// 4. Vetoes, checked against every member of a group: more than the window
//    apart; incompatible event types (an arrest and a charge, a scrubbed
//    launch and a launch); different reporting periods (October and
//    September); places that share nothing (Leeds and Bristol), unless the two
//    reports also share a distinctive name (a storm's name).
// 5. Joining, counted by publishing organisation, never by article. A report
//    joins a group only if no member vetoes it, its best member match is
//    strong, at least half of the organisations in the group support it, and
//    it matches the group's centre, built with each organisation weighted
//    equally however many articles it wrote.
// 6. Order. New reports are taken in publication time, then id order.
//    Assigned group ids are never changed.
import { createHash } from 'node:crypto';
import * as L from './lexicon.mjs';

export const GROUP_RULES = 'group-2';
// Frozen on 30 November 2026 after development-only tuning (four grid rounds,
// scripts/tune-grouping.mjs); held-out results were not seen before freezing.
export const PARAMS = Object.freeze({
  windowHours: 72,       // maximum candidate window (decision 7): never evidence of belonging
  seedExtraHours: 24,    // extra history reloaded so late reports see a full window
  queryTerms: 8,         // rarest words used to find candidates
  maxPosting: 400,       // a word in more reports than this is too common to search on
  summaryWeight: 0.5,    // weight of permitted summary words against headline words
  strong: 0.4,           // best single member match
  support: 0.2,         // a member match that counts as an organisation's support
  supportShare: 0.5,     // share of the group's organisations that must support
  centroid: 0.2,        // match to the group's organisation-weighted centre
  anchorBonus: 0.2,     // per shared distinctive name, at most two
  numberBonus: 0.1,      // for any shared distinctive number
  decayPerDay: 0.05,     // per day between the two reports
  longGapHours: 36,      // beyond this, a pair needs a shared distinctive name and no repeat marker
  minShared: 2,          // a pair needs this many shared words or numbers (places excluded), or a shared distinctive name
  placeWeight: 0.5,      // place words say where, not what: they weigh less than other words
});

const H = 3_600_000;
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phraseRe = list => new RegExp(`(?<![a-z0-9])(${list.map(esc).join('|')})(?![a-z0-9])`, 'g');
const PLACE_RE = phraseRe(L.PLACE_PHRASES);
const PHRASE_RE = phraseRe(L.PHRASES.map(p => p[0]).sort((a, b) => b.length - a.length));
const PHRASE_MAP = new Map(L.PHRASES);
const QUARTER_RE = phraseRe(L.QUARTER_PHRASES.map(q => q[0]));
const QUARTER_MAP = new Map(L.QUARTER_PHRASES);
const MONTH_RE = phraseRe(L.MONTHS);
const TYPE_OF = new Map(Object.entries(L.TYPE_WORDS).flatMap(([t, ws]) => ws.map(w => [w, t])));
const PLACE_WORDS = new Set(L.PLACE_PHRASES.flatMap(p => p.split(/[\s-]+/)).map(L.stem));

const normalise = t => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

// Numbers with their unit, e.g. "£1.5bn" -> "#gbp:1500000000", "3.1pc" -> "#%:3.1".
// Years and bare small counts are not distinctive and are skipped.
const NUM_RE = /(£|\$|€)?(\d+(?:,\d{3})*(?:\.\d+)?)\s?(%|pc\b|per cent|bn\b|billion|m\b|million|k\b|mph|km\b|mm\b|c\b)?/g;
function numbers(lower) {
  const out = new Set();
  for (const m of lower.matchAll(NUM_RE)) {
    const [, cur, digits, unitRaw] = m;
    let v = Number(digits.replace(/,/g, ''));
    if (!Number.isFinite(v)) continue;
    const unit = unitRaw === 'pc' || unitRaw === 'per cent' ? '%' : unitRaw || '';
    if (unit === 'bn' || unit === 'billion') v *= 1e9; else if (unit === 'm' || unit === 'million') v *= 1e6; else if (unit === 'k') v *= 1e3;
    const kind = cur ? { '£': 'gbp', $: 'usd', '€': 'eur' }[cur] : ['%', 'mph', 'km', 'mm', 'c'].includes(unit) ? unit : 'n';
    if (kind === 'n' && !unit && (v < 11 || (v >= 1900 && v <= 2100 && Number.isInteger(v)))) continue;
    out.add(`#${kind}:${+v.toPrecision(6)}`);
  }
  return out;
}

function words(lower) {
  return lower.replace(PHRASE_RE, (_, p) => ` ${PHRASE_MAP.get(p)} `)
    .split(/[^a-z0-9%]+/).flatMap(w => w.split('-'))
    .map(w => w.replace(/'s$/, '').replace(/'/g, ''))
    .filter(w => w.length >= 2 && !/^\d+$/.test(w) && !L.STOP.has(w));
}

// Capitalisation evidence for distinctive names: a word written with a capital
// in the middle of a sentence-case headline. Title-case and all-caps words carry
// no evidence.
function capitals(raw) {
  const ws = raw.split(/\s+/).filter(Boolean);
  const letters = ws.filter(w => /^[A-Za-z]/.test(w) && w.replace(/[^A-Za-z]/g, '').length > 3 && !L.STOP.has(w.toLowerCase()));
  const titleCase = letters.length >= 3 && letters.filter(w => /^[A-Z]/.test(w)).length / letters.length >= 0.75;
  const cap = new Set(), low = new Set();
  if (titleCase) return { cap, low };
  ws.forEach((w, i) => {
    const clean = w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (clean.length < 2 || /^[A-Z]{2,}$/.test(clean)) return;                      // all caps: a tabloid tag or acronym
    if (i === 0 || /[:.?!]$/.test(ws[i - 1])) return;                               // sentence start
    const k = L.stem(clean.toLowerCase().replace(/'s$/, ''));
    if (L.STOP.has(clean.toLowerCase()) || L.NOT_NAMES.has(clean.toLowerCase()) || L.MONTHS.includes(clean.toLowerCase())) return;
    (/^[A-Z]/.test(clean) ? cap : low).add(fnv(k));
  });
  return { cap, low };
}

export function headlineFeatures(title) {
  const raw = normalise(title), lower = ` ${raw.toLowerCase()} `;
  const nums = numbers(lower);
  const months = new Set([...lower.matchAll(MONTH_RE)].map(m => L.MONTHS.indexOf(m[1]) + 1));
  const quarters = new Set([...lower.matchAll(QUARTER_RE)].map(m => QUARTER_MAP.get(m[1])));
  const places = new Set([...lower.replace(/[^a-z0-9\s'-]/g, ' ').matchAll(PLACE_RE)].map(m => m[1]));
  const stems = words(lower).map(L.stem);
  let type = null;
  for (const t of L.TYPE_ORDER) if (stems.some(s => TYPE_OF.get(s) === t)) { type = t; break; }
  const keys = new Set([...stems.map(fnv), ...nums]);
  const { cap, low } = capitals(raw);
  const placeKeys = new Set(stems.filter(s => PLACE_WORDS.has(s)).map(fnv));
  const repeat = L.REPEAT_RE.test(lower);
  return { keys: [...keys].sort(), nums: [...nums].sort(), months: [...months], quarters: [...quarters], places: [...places].sort(), type, repeat, cap: [...cap], low: [...low], placeKeys: [...placeKeys] };
}
// Permitted summary text -> hashed word keys only (stored; the text is not).
export function summaryKeys(summary) {
  const lower = ` ${normalise(summary).toLowerCase()} `;
  return [...new Set([...words(lower).map(L.stem).map(fnv), ...numbers(lower)])].sort().slice(0, 60);
}

const monthQuarter = m => Math.ceil(m / 3);
function periodsConflict(a, b) {
  if (a.months.length && b.months.length && !a.months.some(m => b.months.includes(m))) return true;
  if (a.quarters.length && b.quarters.length && !a.quarters.some(q => b.quarters.includes(q))) return true;
  if (a.months.length && b.quarters.length && !a.months.some(m => b.quarters.includes(monthQuarter(m)))) return true;
  if (b.months.length && a.quarters.length && !b.months.some(m => a.quarters.includes(monthQuarter(m)))) return true;
  return false;
}
const placeCompatible = (p, q) => L.ancestors(p).includes(q) || L.ancestors(q).includes(p);

export class Grouper2 {
  constructor({ nextId = 1, params = PARAMS } = {}) {
    this.P = params; this.W = params.windowHours * H;
    this.groups = new Map(); this.byUrl = new Map(); this.next = nextId; this.comparisons = 0;
    this.seeded = []; this.index = new Map();
    this.trace = null;   // optional (event) => void, for development diagnostics only
  }
  #group(gid, t) {
    if (!this.groups.has(gid)) this.groups.set(gid, { id: gid, firstSeen: t, lastSeen: t, items: [], refs: [], owners: new Set() });
    return this.groups.get(gid);
  }
  #attach(ref) {
    const g = this.#group(ref.gid, ref.at);
    g.items.push(ref.id); g.refs.push(ref); g.owners.add(ref.owner);
    if (ref.at > g.lastSeen) g.lastSeen = ref.at;
    if (ref.at < g.firstSeen) g.firstSeen = ref.at;
    if (ref.url) this.byUrl.set(ref.url, ref.gid);
    if (ref.f) for (const k of ref.vec.keys()) (this.index.get(k) || this.index.set(k, []).get(k)).push(ref);
  }
  #ref({ id, url, at, owner, gid, f, sum }) {
    const vec = new Map();
    if (f) { const pk = new Set(f.placeKeys); for (const k of sum || []) vec.set(k, this.P.summaryWeight); for (const k of f.keys) vec.set(k, pk.has(k) ? this.P.placeWeight : 1); }
    return { id, url, at, t: Date.parse(at), owner, gid, f, vec };
  }
  // A stored report and its existing group. `groupable` is false when its source
  // does not (or no longer) permit grouping: it then joins only by exact URL.
  seed(rec, gid, { groupable = true } = {}) {
    const n = Number(String(gid).slice(1)); if (n >= this.next) this.next = n + 1;
    const f = groupable && rec.title ? headlineFeatures(rec.title) : null;
    const ref = this.#ref({ id: rec.id, url: rec.url, at: rec.publishedAt, owner: rec.ownerGroup, gid, f, sum: groupable ? rec.gs : null });
    this.seeded.push(ref); this.#attach(ref);
  }

  // Assigns a group to each new report. items: [{ id, url, publishedAt,
  // ownerGroup, groupText, groupSummary }]. Returns Map(id -> { gid, gs }).
  addBatch(items) {
    const P = this.P, W = this.W, out = new Map();
    const list = [...items].sort((a, b) => (a.publishedAt < b.publishedAt ? -1 : a.publishedAt > b.publishedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // Sliding-window statistics: document frequencies and capitalisation evidence.
    const df = new Map(), cap = new Map(), low = new Map(); let N = 0;
    const bump = (m, k, d) => { const v = (m.get(k) || 0) + d; if (v) m.set(k, v); else m.delete(k); };
    const enter = r => { if (!r.f) return; N++; for (const k of r.vec.keys()) bump(df, k, 1); for (const k of r.f.cap) bump(cap, k, 1); for (const k of r.f.low) bump(low, k, 1); };
    const leave = r => { if (!r.f) return; N--; for (const k of r.vec.keys()) bump(df, k, -1); for (const k of r.f.cap) bump(cap, k, -1); for (const k of r.f.low) bump(low, k, -1); };
    const pending = [...this.seeded].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    const active = []; let pi = 0, head = 0;

    for (const it of list) {
      const t = Date.parse(it.publishedAt);
      if (this.byUrl.has(it.url)) { out.set(it.id, { gid: this.byUrl.get(it.url), gs: null }); continue; }
      while (pi < pending.length && pending[pi].t <= t) { enter(pending[pi]); active.push(pending[pi]); pi++; }
      while (head < active.length && active[head].t < t - W) { leave(active[head]); head++; }
      const f = it.groupText ? headlineFeatures(it.groupText) : null;
      const gs = f && it.groupSummary ? summaryKeys(it.groupSummary) : null;
      const x = this.#ref({ id: it.id, url: it.url, at: it.publishedAt, owner: it.ownerGroup, gid: null, f, sum: gs });
      let gid = null;
      if (f) {
        const idf = k => Math.log(1 + (N + 1) / (1 + (df.get(k) || 0)));
        const anchor = k => (cap.get(k) || 0) > 0 && (cap.get(k) || 0) >= (low.get(k) || 0);
        const weights = r => { const w = new Map(); let n = 0; for (const [k, v] of r.vec) { const z = v * idf(k); w.set(k, z); n += z * z; } return { w, n: Math.sqrt(n) || 1 }; };
        const cache = new Map();
        const W_ = r => cache.get(r) || cache.set(r, weights(r)).get(r);
        const cos = (a, b) => { const A = W_(a), B = W_(b); let s = 0; const [sm, lg] = A.w.size < B.w.size ? [A.w, B.w] : [B.w, A.w]; for (const [k, v] of sm) { const u = lg.get(k); if (u) s += v * u; } return s / (A.n * B.n); };
        const sharedAnchors = (a, b) => { let n = 0; const pk = new Set([...a.f.placeKeys, ...b.f.placeKeys]); for (const k of a.f.keys) if (k[0] !== '#' && !pk.has(k) && b.f.keys.includes(k) && anchor(k)) n++; return n; };
        const veto = (a, b) => {
          if (Math.abs(a.t - b.t) > W) return 'window';
          if (a.f.type && b.f.type && a.f.type !== b.f.type && L.INCOMPATIBLE.has(`${a.f.type}|${b.f.type}`)) return 'type';
          if (periodsConflict(a.f, b.f)) return 'period';
          if (a.f.places.length && b.f.places.length && !a.f.places.some(p => b.f.places.some(q => placeCompatible(p, q))) && sharedAnchors(a, b) === 0) return 'place';
          return null;
        };
        // A valid pair: close in time, or sharing a distinctive name with no
        // sign that the newer report is a repeat of the older occurrence.
        const sharedKeys = (a, b) => { let n = 0; const pk = new Set([...a.f.placeKeys, ...b.f.placeKeys]); for (const k of a.f.keys) if (!pk.has(k) && b.f.keys.includes(k)) n++; return n; };
        const pairOk = (a, b) => {
          const sa = sharedAnchors(a, b);
          if (sharedKeys(a, b) < P.minShared && sa === 0) return false;
          return Math.abs(a.t - b.t) <= P.longGapHours * H || (sa > 0 && !(a.t > b.t ? a : b).f.repeat);
        };
        const score = (a, b) => {
          this.comparisons++;
          if (!pairOk(a, b)) return -Infinity;
          const sa = Math.min(2, sharedAnchors(a, b)), sn = a.f.nums.some(n => b.f.nums.includes(n)) ? 1 : 0;
          return cos(a, b) + P.anchorBonus * sa + P.numberBonus * sn - P.decayPerDay * Math.abs(a.t - b.t) / (24 * H);
        };
        // Candidate reports: share one of x's rarest words, within the window.
        const query = [...x.vec.keys()].filter(k => k[0] !== '#').sort((a, b) => idf(b) - idf(a) || (a < b ? -1 : 1)).slice(0, P.queryTerms);
        const cands = new Set();
        for (const k of query) { const post = this.index.get(k) || []; if (post.length > P.maxPosting) continue; for (const r of post) if (r.f && Math.abs(r.t - t) <= W) cands.add(r); }
        const groupIds = [...new Set([...cands].map(r => r.gid))].sort();
        let best = null;
        for (const g of groupIds) {
          const G = this.groups.get(g);
          const members = G.refs.filter(r => r.f);
          const vetoed = members.map(m => veto(x, m)).find(Boolean) || (L.DECISION_TYPES.has(x.f.type) && !members.some(m => m.f.type === x.f.type) ? 'decision' : null);
          if (!members.length || vetoed) { if (this.trace) this.trace({ x: it, g, why: `veto:${vetoed}` }); continue; }
          const byOwner = new Map();
          let top = -Infinity;
          for (const m of members) { const s = score(x, m); top = Math.max(top, s); byOwner.set(m.owner, Math.max(byOwner.get(m.owner) ?? -Infinity, s)); }
          if (top < P.strong) { if (this.trace) this.trace({ x: it, g, why: 'weak', top }); continue; }
          const support = [...byOwner.values()].filter(s => s >= P.support).length / byOwner.size;
          if (support < P.supportShare) { if (this.trace) this.trace({ x: it, g, why: 'support', top, support }); continue; }
          // Organisation-weighted centre: each owner's articles averaged, owners summed.
          const centre = new Map();
          const owners = [...new Set(members.map(m => m.owner))];
          for (const o of owners) {
            const ms = members.filter(m => m.owner === o);
            for (const m of ms) { const A = W_(m); for (const [k, v] of A.w) centre.set(k, (centre.get(k) || 0) + v / A.n / ms.length); }
          }
          const X = W_(x); let dot = 0, cn = 0;
          for (const v of centre.values()) cn += v * v;
          for (const [k, v] of X.w) { const c = centre.get(k); if (c) dot += v * c; }
          // A distinctive name that most of the group's organisations carry is
          // part of the group's identity, so it counts towards the centre match.
          const pk = new Set(x.f.placeKeys);
          const namesOf = o => new Set(members.filter(m => m.owner === o).flatMap(m => m.f.keys));
          const ownerNames = owners.map(namesOf);
          const groupNames = x.f.keys.filter(k => k[0] !== '#' && !pk.has(k) && anchor(k) && ownerNames.filter(ns => ns.has(k)).length * 2 > owners.length).length;
          const c = dot / (X.n * (Math.sqrt(cn) || 1)) + P.anchorBonus * Math.min(2, groupNames);
          if (c < P.centroid) { if (this.trace) this.trace({ x: it, g, why: 'centroid', top, support, c }); continue; }
          if (this.trace) this.trace({ x: it, g, why: 'ok', top, support, c });
          if (!best || c > best.c || (c === best.c && (G.firstSeen < this.groups.get(best.g).firstSeen || (G.firstSeen === this.groups.get(best.g).firstSeen && g < best.g)))) best = { g, c };
        }
        if (best) gid = best.g;
      }
      if (!gid) gid = `g${this.next++}`;
      x.gid = gid;
      this.#attach(x);
      if (f) { enter(x); active.push(x); }
      out.set(it.id, { gid, gs });
    }
    return out;
  }
}
