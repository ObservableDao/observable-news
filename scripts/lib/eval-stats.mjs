// Statistics for the evaluation-set criteria (docs/evaluation/). Pure functions, no I/O.
// Exact (Clopper-Pearson) one-sided bounds, and agreement measures for event clustering.

const lf = [0];
const logFact = n => { for (let i = lf.length; i <= n; i++) lf.push(lf[i - 1] + Math.log(i)); return lf[n]; };
const logChoose = (n, k) => logFact(n) - logFact(k) - logFact(n - k);

// P(X <= x) for X ~ Binomial(n, p)
export function binomCdf(x, n, p) {
  if (x < 0) return 0; if (x >= n) return 1;
  if (p <= 0) return 1; if (p >= 1) return 0;
  const lp = Math.log(p), lq = Math.log1p(-p);
  let s = 0;
  for (let k = 0; k <= x; k++) s += Math.exp(logChoose(n, k) + k * lp + (n - k) * lq);
  return Math.min(1, s);
}

const bisect = (f, lo = 0, hi = 1) => { for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (f(m)) hi = m; else lo = m; } return (lo + hi) / 2; };

// One-sided upper confidence bound on a proportion after x events in n trials.
export const cpUpper = (x, n, conf = 0.95) => (x >= n ? 1 : bisect(p => binomCdf(x, n, p) <= 1 - conf));
// One-sided lower confidence bound after x successes in n trials.
export const cpLower = (x, n, conf = 0.95) => (x <= 0 ? 0 : bisect(p => 1 - binomCdf(x - 1, n, p) >= 1 - conf));
// Upper bound when nothing was observed in n independent trials: 1 - (1 - conf)^(1/n).
export const zeroUpper = (n, conf = 0.95) => 1 - Math.pow(1 - conf, 1 / n);

// Effective number of independent trials when cases come in clusters of average size m with
// intra-cluster correlation rho: n / (1 + (m - 1) rho). rho = 1 collapses each cluster to one trial.
export const effectiveN = (n, clusterSize, rho) => n / (1 + (clusterSize - 1) * rho);

// ---- agreement between two labellings of the same reports into events ----
// a, b: arrays of event labels (any strings), same length, same item order.
const choose2 = n => (n * (n - 1)) / 2;
function contingency(a, b) {
  const t = new Map(), ra = new Map(), rb = new Map();
  a.forEach((x, i) => { const y = b[i], k = `${x}\u0000${y}`; t.set(k, (t.get(k) || 0) + 1); ra.set(x, (ra.get(x) || 0) + 1); rb.set(y, (rb.get(y) || 0) + 1); });
  return { t, ra, rb, n: a.length };
}
// Adjusted Rand index: chance-corrected agreement of two partitions; 1 identical, about 0 chance.
export function adjustedRand(a, b) {
  const { t, ra, rb, n } = contingency(a, b);
  const sum = m => [...m.values()].reduce((s, v) => s + choose2(v), 0);
  const index = sum(t), sa = sum(ra), sb = sum(rb), total = choose2(n);
  if (total === 0) return 1;
  const expected = (sa * sb) / total, max = (sa + sb) / 2;
  if (max === expected) return 1; // both partitions are all-singletons or all-one-event
  return (index - expected) / (max - expected);
}
// Positive-pair agreement: of the pairs either labeller put in one event, how many both did.
// 2*both / (pairsA + pairsB). Unlike kappa it ignores the many pairs both call different.
export function pairF1(a, b) {
  const { t, ra, rb } = contingency(a, b);
  const sum = m => [...m.values()].reduce((s, v) => s + choose2(v), 0);
  const both = sum(t), pa = sum(ra), pb = sum(rb);
  return pa + pb === 0 ? 1 : (2 * both) / (pa + pb);
}
// Share of the events labeller A formed (2+ reports) that labeller B reproduced exactly.
export function eventExactMatch(a, b) {
  const groupsOf = x => { const m = new Map(); x.forEach((e, i) => m.set(e, [...(m.get(e) || []), i])); return [...m.values()].filter(g => g.length > 1).map(g => g.join(',')); };
  const ga = groupsOf(a), gb = new Set(groupsOf(b));
  return ga.length === 0 ? 1 : ga.filter(g => gb.has(g)).length / ga.length;
}
// Cohen's kappa over all report pairs (same-event yes/no). Included to show why it is not the primary measure.
export function pairKappa(a, b) {
  const n = a.length; let both = 0, onlyA = 0, onlyB = 0, neither = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const x = a[i] === a[j], y = b[i] === b[j];
    if (x && y) both++; else if (x) onlyA++; else if (y) onlyB++; else neither++;
  }
  const N = both + onlyA + onlyB + neither, po = (both + neither) / N;
  const pe = ((both + onlyA) / N) * ((both + onlyB) / N) + ((onlyB + neither) / N) * ((onlyA + neither) / N);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

// ---- windowed agreement (the primary measure) ----
// Reports are labelled in windows (a calendar day). Pairs across windows are never candidates, so
// agreement is computed from within-window pairs only and pooled by summing pair counts. Pooling raw
// reports across days would add many trivially-different cross-day pairs and inflate agreement.
export function windowCounts(a, b) {
  const { t, ra, rb, n } = contingency(a, b);
  const sum = m => [...m.values()].reduce((s, v) => s + choose2(v), 0);
  return { index: sum(t), sa: sum(ra), sb: sum(rb), total: choose2(n) };
}
export function pooledAdjustedRand(windows) {
  const c = windows.map(w => windowCounts(w.a, w.b)).reduce((s, x) => ({ index: s.index + x.index, sa: s.sa + x.sa, sb: s.sb + x.sb, total: s.total + x.total }), { index: 0, sa: 0, sb: 0, total: 0 });
  if (c.total === 0) return 1;
  const expected = (c.sa * c.sb) / c.total, max = (c.sa + c.sb) / 2;
  return max === expected ? 1 : (c.index - expected) / (max - expected);
}
// Deterministic percentile bootstrap that resamples whole windows (the independent unit), not pairs.
export function bootstrapByWindow(windows, stat = pooledAdjustedRand, { reps = 2000, seed = 1, level = 0.95 } = {}) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const vals = [];
  for (let r = 0; r < reps; r++) vals.push(stat(windows.map(() => windows[Math.floor(rnd() * windows.length)])));
  vals.sort((x, y) => x - y);
  const q = p => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))];
  return { estimate: stat(windows), low: q((1 - level) / 2), high: q(1 - (1 - level) / 2), windows: windows.length };
}
