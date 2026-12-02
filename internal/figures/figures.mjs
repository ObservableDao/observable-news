// INTERNAL editorial-assistance flags for figures that appear to differ between reports of the same story (M2A step A5).
//
// This is a prompt for an editor to look, not a fact-check. It never says which figure is right, never says a report is wrong,
// and nothing here is ever shown to readers. It lives outside src/, scripts/, site/ and .github/ so the public build cannot reach
// it, and test/figure-flags.test.mjs fails if any public path names it.
//
// Rules, all conservative: ABSTAIN unless every test below passes.
//   * Only figures that may plausibly be the same measure are compared: same unit kind (percent, percentage points, a currency,
//     a counted noun), same role (a level or a change), the same period markers, sentences that share at least two content words
//     (Jaccard >= 0.5) and no contrasting qualifier (men/women, England/Wales, gross/net, ...).
//   * Different numbers alone prove nothing: figures become intervals (exact, rounded, approximate, bounded or a range) and are
//     flagged only if the intervals do not overlap.
//   * Dates, times, years, ordinals and durations are never figures. Percent and percentage-point changes are different units.
//   * Reports of a claim, forecast, target or estimate are different claims, not conflicts. Reports more than three hours apart
//     may be later updates, not conflicts. Two reports from the same source are not compared (that is revision history, A3).
//   * An item with more than one figure of a unit and role, or with no clear single figure, is not compared.
//   * Only items whose EFFECTIVE analyse right is confirmed are read, and only the text Observable already retains for them (the
//     headline and, where the excerpt right holds, the excerpt). Nothing new is retained, and the output holds NO publisher text:
//     item ids, normalised numbers, unit kinds and reason codes only.
//   * Grouping, thresholds and the state are never touched.
import { decideItem, sourceRightsMap, mayGroup } from '../../src/ingest/item-policy.mjs';

export const FIGURES_VERSION = 2;
// A report is a working note for one editorial review. It is stale after a day: permissions, holds and groups can all change.
export const STALE_AFTER_MS = 24 * 3600_000;
export const CLOCK_SKEW_MS = 5 * 60_000;
const TIME_FLOOR = Date.UTC(1990, 0, 1);
export const MAX_GAP_MS = 3 * 3600_000;
const STOP = new Set('the a an and or but of in on at to for from by with as is are was were be been has have had it its this that these those after before over under into than then so not no new says said say will would could may might more most less least about around some per cent percent into out up down off year years month months week weeks day days today yesterday tomorrow'.split(' '));
const MONTH = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)$/;
const MULT = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12 };
// A bare "$" or "dollars" names no currency (US, Australian, Canadian, New Zealand, Hong Kong and others all use it): it is kept as a
// figure, so it still counts as a candidate, but marked ambiguous, and two reports are never compared on it. "US$", "USD" and
// "US dollars" are the US dollar; "A$", "C$", "NZ$" and "HK$" are theirs.
const AMBIGUOUS_DOLLAR = 'DOLLAR?';
const DOLLAR_PREFIX = { us: 'USD', 'u.s.': 'USD', a: 'AUD', au: 'AUD', c: 'CAD', ca: 'CAD', nz: 'NZD', hk: 'HKD', s: 'SGD', sg: 'SGD' };
const CURRENCY = { '£': 'GBP', '€': 'EUR', pounds: 'GBP', pound: 'GBP', sterling: 'GBP', gbp: 'GBP', dollars: AMBIGUOUS_DOLLAR, dollar: AMBIGUOUS_DOLLAR, usd: 'USD', euros: 'EUR', euro: 'EUR', eur: 'EUR' };
const DURATION = /^(years?|months?|weeks?|days?|hours?|minutes?|seconds?|decades?|centuries)$/;
const NOUN_STOP = new Set(['said', 'says', 'told', 'also', 'did', 'does', 'will', 'of', 'in', 'to', 'and', 'or', 'at', 'on', 'for', 'by', 'with', 'from', 'per', 'the', 'a', 'an', 'as', 'is', 'are', 'was', 'were', 'after', 'before', 'than', 'that', 'which', 'who', 'will', 'has', 'have', 'had', 'but', 'so', 'if']);
const APPROX = /\b(about|around|roughly|approximately|approx|nearly|almost|some|estimated|circa|c\.)\s*$/;
const LOWER = /\b(more than|over|above|at least|exceeding|upwards of|in excess of|no fewer than|no less than)\s*$/;
const UPPER = /\b(less than|under|below|up to|at most|fewer than|no more than|no greater than)\s*$/;
const CHANGE = /\b(rose|rise|rises|rising|fell|fall|falls|falling|up|down|increase|increased|increases|decrease|decreased|decreases|grew|grow|grows|growth|jump|jumped|jumps|drop|dropped|drops|cut|cuts|surge|surged|plunge|plunged|slump|slumped|climb|climbed|gain|gained|lose|lost|slip|slipped|hike|hiked|reduction|reduced)\b[^.]{0,24}$/;
const CLAIM = /\b(says|said|say|claims|claimed|claim|alleges|alleged|according to|estimates|estimated|predicts|predicted|forecast|forecasts|expects|expected|target|targets|aims|plans|warns|warned|suggests|suggested|reportedly|projected|projects|could|may|might)\b/i;
const PERIOD = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|q[1-4]|quarter|half|annual|monthly|weekly|quarterly|today|yesterday|tonight|week|month|year|19\d\d|20\d\d)\b/g;
// Words that mark a different population, place or definition. If one text has one and the other has its counterpart (or one of
// them differs), the figures are not the same measure.
const CONTRAST = [['men', 'women', 'boys', 'girls', 'children', 'adults', 'pensioners', 'students'], ['england', 'scotland', 'wales', 'ireland', 'london', 'britain', 'uk', 'eu', 'us', 'usa', 'europe'], ['gross', 'net'], ['nominal', 'real'], ['first', 'second', 'third', 'fourth', 'final'], ['male', 'female'], ['public', 'private'], ['core', 'headline'], ['total', 'average', 'median'], ['deaths', 'injured', 'missing', 'wounded', 'arrested', 'charged']];
const CONTRAST_OF = new Map(CONTRAST.flatMap((set, i) => set.map(w => [w, i])));

const words = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
const content = s => new Set(words(s).filter(w => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w) && !MONTH.test(w) && !(w in MULT) && !(w in CURRENCY)));
const sentences = text => text.split(/(?<=[.!?])\s+(?=[A-Z“"'‘])/).map(s => s.trim()).filter(Boolean);
const num = (digits, frac) => Number(digits.replace(/,/g, '') + (frac || ''));
const sig = str => { const m = /^(\d[\d,]*)(\.(\d+))?$/.exec(str); return m ? (m[3] ? m[3].length : 0) : 0; };   // decimal places as written

// The currency written immediately before a number ("£", "US$", "A$", a bare "$"; a sign after the symbol, "£-5m", is allowed), as a
// unit, or null.
const CUR_ONLY = /(?:(?<![A-Za-z])(US|U\.S\.|AU|CA|NZ|HK|SG|A|C|S))?([£$€])\s?$/;
const CUR_SIGNED = /(?:(?<![A-Za-z])(US|U\.S\.|AU|CA|NZ|HK|SG|A|C|S))?([£$€])\s?[-−–+]?\s?$/;
function currencyBefore(prefix) {
  const m = CUR_SIGNED.exec(prefix);
  if (!m) return null;
  if (m[2] === '£') return 'GBP';
  if (m[2] === '€') return 'EUR';
  return m[1] ? DOLLAR_PREFIX[m[1].toLowerCase()] : AMBIGUOUS_DOLLAR;
}
// Why a figure is not reliable enough to compare, or null. A sign written before the number ("-3%", "+0.4 points", "£-5m") or a
// figure in brackets ("(3.2%)", an accounting loss) changes what the number means, and a bare "$" or "dollars" names no currency.
// Such a figure is KEPT, so it still counts as a candidate (it cannot leave a second figure standing alone), and two reports are
// never compared on it. A sign counts only where it stands alone: "10-12" is a range, "COVID-19" is a name.
const SIGN_END = /[-−–+]$/, WORDCHAR_END = /[\p{L}\p{N}]$/u;
function signedBefore(prefix) {
  if (/[£$€]\s?[-−–+]\s?$/.test(prefix)) return true;                // "£-5m"
  const p = prefix.replace(CUR_ONLY, '');
  return SIGN_END.test(p) && !WORDCHAR_END.test(p.slice(0, -1));
}
const bracketed = (prefix, tail) => /\(\s?$/.test(prefix.replace(CUR_ONLY, '')) && /^\s?\)/.test(tail);

// One figure from one sentence. Returns null for anything that is not a plain figure (dates, times, years, ordinals, durations).
function figureAt(s, m, symbolHint = null) {
  const lower = s.toLowerCase();
  const start = m.index, end = m.index + m[0].length;
  const after = lower.slice(end), before = lower.slice(0, start);
  if (/^\s?(:\d{2}|[ap]\.?m\b)/.test(after) || /\d:$/.test(before)) return null;                       // a time
  if (/^[a-z]/.test(after) && !/^(k|m|mn|bn)\b/.test(after) && !/^(per ?cent|percent|pp)\b/.test(after)) return null;   // 3rd, 5G, 4x4
  const prefix = s.slice(0, start), symbol = currencyBefore(prefix) || symbolHint;
  const raw = m[1] + (m[2] || '');
  let value = num(m[1], m[2]), places = sig(raw), cut = end, rest = after;
  let mult = 1;
  const mm = /^\s?(thousand|million|billion|trillion|mn|bn|m|k)\b/.exec(rest);
  if (mm) { mult = MULT[mm[1]]; value *= mult; cut += mm[0].length; rest = lower.slice(cut); }
  let unit = null, kind = null;
  const pc = /^\s?(%|per ?cent\b|percent\b)/.exec(rest), pp = /^\s?(percentage points?|pp\b)/.exec(rest);
  if (pp) { kind = 'percentage-point'; unit = 'pp'; cut += pp[0].length; }
  else if (pc) { kind = 'percent'; unit = 'percent'; cut += pc[0].length; }
  else {
    const cw = /^\s?((?:us|u\.s\.)\s?dollars?|pounds?|sterling|gbp|dollars?|usd|euros?|eur)\b/.exec(rest);
    if (symbol) { kind = 'currency'; unit = symbol; }
    else if (cw) { kind = 'currency'; unit = /^(us|u\.s\.)/.test(cw[1]) ? 'USD' : CURRENCY[cw[1]]; cut += cw[0].length; }
    else {
      const nw = /^\s?([a-z][a-z-]{2,})/.exec(rest);
      const noun = nw && !NOUN_STOP.has(nw[1]) ? nw[1] : null;
      if (noun && DURATION.test(noun)) return null;                                                      // durations are not compared
      if (noun && MONTH.test(noun)) return null;                                                         // 12 March
      if (!noun) {
        if (!mm && !raw.includes(',') && !m[2] && value >= 1900 && value <= 2100) return null;          // a year
        return null;                                                                                     // a bare number: nothing says what it counts
      }
      kind = 'count'; unit = noun.replace(/s$/, ''); cut += nw[0].length;
    }
  }
  if (MONTH.test((/([a-z]+)\s*$/.exec(before) || [])[1] || '') && kind === 'count') return null;       // March 12 people
  if (kind === 'count' && /\b(number|no\.?|page|chapter|section|room|route|bus|flight|track|channel|top|series|season|episode|level|grade|phase|stage|version|v|apollo|article)\s*$/.test(before)) return null;   // an identifier, not a count
  const pre = before.slice(Math.max(0, before.length - 30));
  let qualifier = 'exact';
  if (APPROX.test(pre)) qualifier = 'approx'; else if (LOWER.test(pre)) qualifier = 'lower'; else if (UPPER.test(pre)) qualifier = 'upper';
  // "rose to 3.2%" states a level; "rose by 0.3%" or "up 0.3%" states a change.
  const lead = before.slice(Math.max(0, before.length - 40)) + ' ';
  const role = CHANGE.test(lead) && !/\b(to|at|reach(?:ed|es)?|hit|hits|stand(?:s|ing)?|stood)\s+[£$€]?\s*$/.test(lead) ? 'change' : 'level';
  const unreliable = signedBefore(prefix) ? 'signed' : unit === AMBIGUOUS_DOLLAR ? 'ambiguous-currency' : bracketed(prefix, lower.slice(cut)) ? 'bracketed' : null;
  return { kind, unit, role, value, places, mult, qualifier, start, end: cut, symbol: !!symbol, unreliable };
}

// Figures of one text. Ranges ("10 to 12 per cent", "between 5 and 7 million") become one figure with a low and a high.
export function extractFigures(text) {
  const out = [];
  for (const s of sentences(text)) {
    const lower = s.toLowerCase(), nums = [...s.matchAll(/(?<![\w.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/g)];
    const found = [];
    for (let i = 0; i < nums.length; i++) {
      const m = nums[i], n = nums[i + 1];
      const end = m.index + m[0].length;
      // A pair joined by "to", a dash or "between ... and ..." is ONE range, and it shares the unit written after the second.
      if (n) {
        const gap = lower.slice(end, n.index), lead = lower.slice(0, m.index);
        const joined = /^\s*(-|–|to)\s*[£$€]?\s*$/.test(gap) || (/^\s*and\s*[£$€]?\s*$/.test(gap) && /(between|from)\s*[£$€]?\s*$/.test(lead));
        if (joined) {
          const hint = currencyBefore(s.slice(0, m.index));
          const f2 = figureAt(s, n, hint);
          if (f2) {
            const a = num(m[1], m[2]) * f2.mult, b = f2.value;
            found.push({ ...f2, range: true, value: Math.min(a, b), high: Math.max(a, b), places: Math.max(sig(m[1] + (m[2] || '')), f2.places), unreliable: f2.unreliable || (signedBefore(s.slice(0, m.index)) ? 'signed' : null) });
            i++; continue;
          }
        }
      }
      const f = figureAt(s, m); if (f) found.push(f);
    }
    const ctx = content(s), periods = new Set((lower.match(PERIOD) || [])), claim = CLAIM.test(s);
    for (const f of found) out.push({ ...f, ctx, periods, claim });
  }
  return out;
}

// The interval a figure covers. Exact figures are as written (a rounded figure covers its rounding); "about" widens by 10%;
// "more than" and "less than" are open-ended; a range is its ends.
export function intervalOf(f) {
  const half = 0.5 * Math.pow(10, -f.places) * (f.mult || 1);
  // A rounded figure covers its rounding, half-open: 3.2 covers [3.15, 3.25), so 3.2 and 3.3 are different published values.
  const rounded = f.places > 0 || f.mult > 1 ? half : 0, eps = rounded * 1e-6;
  if (f.range) return { lo: f.value - rounded, hi: f.high + rounded - eps };
  if (f.qualifier === 'approx') return { lo: f.value * 0.9 - rounded, hi: f.value * 1.1 + rounded - eps };
  if (f.qualifier === 'lower') return { lo: f.value, hi: Infinity };
  if (f.qualifier === 'upper') return { lo: 0, hi: f.value };
  return { lo: f.value - rounded, hi: f.value + rounded - eps };
}
const disjoint = (a, b) => a.hi < b.lo || b.hi < a.lo;

// The reasons two figures are NOT compared, or null when they may be.
function notComparable(a, b) {
  if (a.kind !== b.kind || a.unit !== b.unit) return 'different-unit';
  if (a.role !== b.role) return 'different-role';
  if (a.claim || b.claim) return 'claim-or-forecast';
  const pa = [...a.periods].sort().join(','), pb = [...b.periods].sort().join(',');
  if (pa !== pb) return a.periods.size && b.periods.size ? 'different-period' : 'period-unstated-on-one-side';
  const shared = [...a.ctx].filter(w => b.ctx.has(w)), union = new Set([...a.ctx, ...b.ctx]);
  if (shared.length < 2 || shared.length / union.size < 0.5) return 'different-description';
  for (const w of union) {
    const g = CONTRAST_OF.get(w); if (g === undefined) continue;
    const inA = a.ctx.has(w), inB = b.ctx.has(w);
    if (inA !== inB) return 'contrasting-qualifier';
  }
  return null;
}

// The rights an item is read under: the SAME effective rights the snapshot applies, from stored state. Returns { rights } or
// { why } (a reason code). Reading the text of one item for comparison with another is analysis AND grouping of that text: the
// item must be fetched, analysable and groupable, and its headline must be shown (the headline is the text that is read). Group
// membership that is stored but no longer permitted is ignored, as the snapshot ignores it: the item stands alone and is not read.
function readableRights(rec, source, policy, now) {
  if (!source) return { why: 'unknown-source' };
  let rights = sourceRightsMap(source);
  if (policy && policy.sources.has(source.id)) {
    const d = decideItem({ source, org: Array.isArray(rec.org) ? rec.org : [], orgFrom: rec.orgFrom ?? null, policy, now });
    if (d.decision === 'exclude') return { why: 'excluded-by-item-policy' };
    rights = d.rights;
  }
  if (rights.fetch !== 'confirmed') return { why: 'fetch-not-permitted' };
  if (rights.analyse !== 'confirmed') return { why: 'analysis-not-permitted' };
  if (!mayGroup(rights)) return { why: 'grouping-not-permitted' };
  if (rights.headline !== 'confirmed') return { why: 'headline-not-permitted' };
  return { rights };
}

// A publication time that can be relied on: a real instant after 1990 and not ahead of the clock beyond the collector's skew.
function timeProblem(v, now) {
  if (typeof v !== 'string') return 'invalid-timestamp';
  const ms = Date.parse(v);
  if (!Number.isFinite(ms) || ms < TIME_FLOOR) return 'invalid-timestamp';
  if (ms > now + CLOCK_SKEW_MS) return 'future-timestamp';
  return null;
}
// A record the publisher or the collector marks as changed after first publication carries text that may be a later update.
const revised = rec => !!(rec.rev || rec.corr || rec.stated);
// An interval endpoint for the report. JSON cannot hold Infinity (it would become null silently), so an open end is written as
// null with an explicit flag beside it.
const end = x => (Number.isFinite(x) ? x : null);

// flagFigureDifferences({ register, state, itemPolicy, now }) -> { version, flags, abstained, read, notRead, notReadBy, generatedAt, staleAfter }
// `register` is the EFFECTIVE register: the caller passes the register as the live pipeline sees it (any documentary hold already
// applied), so a right the pipeline does not act on is never read here either. Pure and deterministic: it never mutates state or register, and the result does not depend on the order of items.
export function flagFigureDifferences({ register, state, itemPolicy, now }) {
  const sources = new Map(register.sources.map(s => [s.id, s]));
  const byGroup = new Map(); let read = 0, notRead = 0; const notReadBy = {};
  const skip = why => { notRead++; notReadBy[why] = (notReadBy[why] || 0) + 1; };
  for (const rec of Object.values(state.items).sort((x, y) => (x.id < y.id ? -1 : 1))) {
    // Nothing of the item's text is looked at until its permission, its time and its group have all been checked.
    const r = readableRights(rec, sources.get(rec.sourceId), itemPolicy, now);
    if (!r.rights) { skip(r.why); continue; }
    const tp = timeProblem(rec.publishedAt, now); if (tp) { skip(tp); continue; }
    if (typeof rec.title !== 'string' || !rec.title) { skip('no-title'); continue; }
    read++;
    const text = [rec.title, r.rights.excerpt === 'confirmed' ? rec.excerpt : null].filter(x => typeof x === 'string' && x).join('. ');
    const l = byGroup.get(rec.groupId) || []; l.push({ rec, owner: sources.get(rec.sourceId).ownerGroup ?? null, figures: extractFigures(text) }); byGroup.set(rec.groupId, l);
  }
  const flags = [], abstained = {};
  const abstain = r => { abstained[r] = (abstained[r] || 0) + 1; };
  for (const [groupId, items] of [...byGroup.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (items.length < 2) continue;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const A = items[i], B = items[j];
      if (A.rec.sourceId === B.rec.sourceId) { abstain('same-source'); continue; }
      // Two feeds of one publisher are one voice, not two reports.
      if (A.owner !== null && A.owner === B.owner) { abstain('same-publisher'); continue; }
      if (revised(A.rec) || revised(B.rec)) { abstain('revised-after-publication'); continue; }
      if (Math.abs(Date.parse(A.rec.publishedAt) - Date.parse(B.rec.publishedAt)) > MAX_GAP_MS) { abstain('reports-far-apart-update-possible'); continue; }
      // Figures are matched by unit kind. For each kind both reports give, exactly one figure each, or nothing is compared.
      const kinds = [...new Set(A.figures.map(f => `${f.kind}|${f.unit}`))].filter(k => B.figures.some(f => `${f.kind}|${f.unit}` === k));
      if (!kinds.length) { if (A.figures.length && B.figures.length) abstain('different-unit'); continue; }
      for (const k of kinds) {
        const la = A.figures.filter(f => `${f.kind}|${f.unit}` === k), lb = B.figures.filter(f => `${f.kind}|${f.unit}` === k);
        if (la.length !== 1 || lb.length !== 1) { abstain('more-than-one-figure-of-the-kind'); continue; }
        const [fa, fb] = [la[0], lb[0]];
        if (fa.unreliable || fb.unreliable) { abstain(`unreliable-figure:${fa.unreliable || fb.unreliable}`); continue; }
        const why = notComparable(fa, fb);
        if (why) { abstain(why); continue; }
        const ia = intervalOf(fa), ib = intervalOf(fb);
        if (!disjoint(ia, ib)) { abstain('consistent-or-overlapping'); continue; }
        const pub = (x, f, iv) => ({ id: x.rec.id, source: x.rec.sourceId, qualifier: f.qualifier, low: end(iv.lo), high: end(iv.hi), lowUnbounded: iv.lo === -Infinity, highUnbounded: iv.hi === Infinity });
        flags.push({ kind: 'figures-differ', group: groupId, unit: `${fa.kind}:${fa.unit}`, role: fa.role, items: [pub(A, fa, ia), pub(B, fb, ib)], note: 'A prompt for an editor to compare the two reports. It does not say which figure is right.' });
      }
    }
  }
  return { version: FIGURES_VERSION, internal: true, generatedAt: new Date(now).toISOString(), staleAfter: new Date(now + STALE_AFTER_MS).toISOString(), flags, abstained, read, notRead, notReadBy };
}
