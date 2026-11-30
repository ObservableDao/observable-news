// SYNTHETIC grouping benchmark: turns the labelled events into feed items.
// Every item is fictional, links use .example, and nothing here is shown on the
// site. Labelling rules: docs/GROUPING-BENCHMARK.md.
import { createHash } from 'node:crypto';
import { publishers, byId, register, textAvailability } from './publishers.mjs';
import { events as uk } from './events-uk.mjs';
import { events as business } from './events-business.mjs';
import { events as world } from './events-world.mjs';
import { events as more } from './events-more.mjs';

export { publishers, register };
export const CORPUS_VERSION = 'grouping-corpus-1';
export const START = '2026-11-16T00:00:00.000Z';
export const END = '2026-11-21T00:00:00.000Z';

const CODES = { ew: 'example-wire', dd: 'demo-dispatch', st: 'specimen-times', pp: 'placeholder-post', ol: 'open-ledger', tt: 'trial-tribune', sg: 'sample-gazette', nd: 'northgate-daily', ne: 'northgate-evening', aw: 'atlas-wire', ab: 'atlas-business', mm: 'model-monitor', pr: 'prototype-press', ph: 'pilot-herald', fr: 'frontier-review', go: 'sample-government' };
const iso = t => { const [d, hm] = t.split(' '); return new Date(`2026-11-${d}T${hm}:00.000Z`).toISOString(); };

// Split by family where an event has one (so hard negatives never straddle the
// split), otherwise by event; never by article. Split keys are ordered by a
// fixed hash and the first 60% go to development, the rest to held-out test,
// so the split is deterministic and its proportions do not drift by chance.
const rank = key => createHash('sha256').update(`split:${key}`).digest('hex');
export function assignSplits(keys) {
  const sorted = [...new Set(keys)].sort((a, b) => rank(a) < rank(b) ? -1 : 1);
  const nDev = Math.round(sorted.length * 0.6);
  return new Map(sorted.map((k, i) => [k, i < nDev ? 'dev' : 'test']));
}

// Headline overlap used only to label "heavily reworded" reports. Deliberately
// independent of any grouper: lower-case words of three or more letters, a short
// stop list, no stemming.
const STOP = new Set('the and for with from after over into that this are was were has have its new says said will than then they them about more not but who what how why when out off amid'.split(' '));
export const words = t => new Set(t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)));
export const jaccard = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; const u = a.size + b.size - n; return u ? n / u : 0; };
export const REWORDED_BELOW = 0.1;   // "heavily reworded": almost no shared headline words

export function buildCorpus() {
  const all = [...uk, ...business, ...world, ...more];
  const splitOf = (() => { const m = assignSplits(all.map(e => e[2] || e[0])); return k => m.get(k); })();
  const ids = new Set(), items = [], evs = [];
  for (const [id, section, family, what, reports, opts = {}] of all) {
    if (ids.has(id)) throw new Error(`duplicate event ${id}`);
    ids.add(id);
    const evItems = reports.map(([code, at, title, summary], n) => {
      const pub = byId.get(CODES[code]);
      if (!pub) throw new Error(`${id}: unknown publisher ${code}`);
      const rev = opts.rev && opts.rev[title];
      return {
        id: `${id}#${n}`, event: id, family: family || null, section, n,
        source: pub.id, owner: pub.owner,
        url: `https://${pub.id}.example/2026/11/${id}-${n + 1}`,
        title, summary: pub.summaries ? summary : '',
        published: iso(at),
        revisions: rev ? [{ at: iso(rev[0]), title: rev[1] }] : [],
        split: splitOf(family || id),
        text: textAvailability(pub),
      };
    });
    // Heavily reworded: shares little wording with every other report of the event.
    for (const it of evItems) {
      const others = evItems.filter(o => o !== it);
      it.maxOverlap = others.length ? Math.max(...others.map(o => jaccard(words(it.title), words(o.title)))) : null;
      it.reworded = others.length > 0 && it.maxOverlap < REWORDED_BELOW;
    }
    for (const h of Object.keys(opts.rev || {})) if (!reports.some(r => r[2] === h)) throw new Error(`${id}: revision for unknown headline "${h}"`);
    const owners = new Set(evItems.map(i => i.owner));
    evs.push({ id, section, family: family || null, what, size: evItems.length, owners: owners.size, split: splitOf(family || id) });
    items.push(...evItems);
  }
  for (const it of items) if (it.published < START || it.published >= END) throw new Error(`${it.id} outside the corpus window`);
  return { version: CORPUS_VERSION, synthetic: true, events: evs, items };
}

// Shape of the corpus, for the report and the tests.
export function describe(corpus) {
  const sizes = { 1: 0, 2: 0, '3-5': 0, '6-9': 0, '10+': 0 };
  for (const e of corpus.events) sizes[e.size === 1 ? 1 : e.size === 2 ? 2 : e.size <= 5 ? '3-5' : e.size <= 9 ? '6-9' : '10+']++;
  const families = new Map();
  for (const e of corpus.events) if (e.family) families.set(e.family, (families.get(e.family) || 0) + 1);
  const bySplit = s => ({ events: corpus.events.filter(e => e.split === s).length, items: corpus.items.filter(i => i.split === s).length });
  return {
    events: corpus.events.length, items: corpus.items.length, publishers: publishers.length, owners: new Set(publishers.map(p => p.owner)).size,
    eventSizes: sizes, families: families.size, eventsInFamilies: [...families.values()].reduce((a, b) => a + b, 0),
    reworded: corpus.items.filter(i => i.reworded).length, revisions: corpus.items.filter(i => i.revisions.length).length,
    dev: bySplit('dev'), test: bySplit('test'),
  };
}
