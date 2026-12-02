// Checks a site snapshot before the site is built from it. This proves records
// are present and well formed and that rights were applied; it cannot prove that
// any report is accurate (architecture, "Metadata validation versus factual
// verification"). Returns a list of problems; an empty list means it passed.
import { SNAPSHOT_SCHEMA } from './snapshot.mjs';
import { CAP } from './edition.mjs';
import { coverageLabel, hasLaterReports } from './wording.mjs';
import { titleKey, snapshotTimeProblems } from '../ingest/revisions.mjs';

const KINDS = new Set(['definition', 'explainer', 'history', 'bigger-picture', 'ai-evidence', 'context']);
const host = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

// V1, V2, V5 (M2A A2). Counts are of distinct publishing organisations (ownerGroup); a story page needs two of them;
// each publisher appears once, with its own articles; the "updated" state needs a later article.
function checkAttribution(g, items, sources, E) {
  const its = g.items.map(id => items.get(id)).filter(Boolean);
  const own = it => (sources.get(it.src) || {}).ownerGroup;
  const owners = new Set(its.map(own));
  if (owners.has(undefined) || owners.has('')) E(`group ${g.id}: a report has no publisher`);
  const feeds = new Set(its.map(i => i.src));
  const indep = new Set(its.filter(i => (sources.get(i.src) || {}).sourceType === 'independent-news').map(own));
  if (g.publishers !== owners.size) E(`group ${g.id}: shows ${g.publishers} publishers but its reports come from ${owners.size}`);
  if (g.owners !== owners.size) E(`group ${g.id}: owners ${g.owners} is not its ${owners.size} distinct publishers`);
  if (g.articles !== its.length) E(`group ${g.id}: articles ${g.articles} is not its ${its.length} reports`);
  if (g.feeds !== feeds.size) E(`group ${g.id}: feeds ${g.feeds} is not ${feeds.size}`);
  if (g.independent !== indep.size) E(`group ${g.id}: independent ${g.independent} is not ${indep.size}`);
  if (g.publishers > g.articles || g.publishers > g.feeds) E(`group ${g.id}: more publishers than reports or feeds`);
  let want = null;
  const single = owners.size === 1 && feeds.size === 1 ? (sources.get(its[0].src) || {}).name || null : null;
  try { want = coverageLabel({ articles: its.length, publishers: owners.size, publisherName: single }); } catch (e) { E(`group ${g.id}: ${e.message}`); }
  if (want !== null && g.coverage !== want) E(`group ${g.id}: label "${g.coverage}" does not match its counts ("${want}")`);
  // One entry per publisher, every report exactly once, in the documented order.
  const rows = g.byOwner || [];
  if (rows.length !== owners.size) E(`group ${g.id}: ${rows.length} publisher headings for ${owners.size} publishers`);
  if (new Set(rows.map(r => r.owner)).size !== rows.length) E(`group ${g.id}: a publisher appears twice`);
  const listed = rows.flatMap(r => r.items);
  if (listed.length !== its.length || new Set(listed).size !== its.length || !its.every(i => listed.includes(i.id))) E(`group ${g.id}: publisher headings do not list each report exactly once`);
  for (const r of rows) {
    const ts = r.items.map(id => items.get(id)).filter(Boolean);
    if (ts.some(i => own(i) !== r.owner)) E(`group ${g.id}: a report sits under the wrong publisher (${r.owner})`);
    if (ts.some((x, k) => k && (x.at < ts[k - 1].at || (x.at === ts[k - 1].at && x.id < ts[k - 1].id)))) E(`group ${g.id}: ${r.owner}'s reports are not in time order`);
  }
  for (let k = 1; k < rows.length; k++) {
    const a = items.get(rows[k - 1].items[0]), b = items.get(rows[k].items[0]);
    if (a && b && (a.at > b.at || (a.at === b.at && rows[k - 1].owner > rows[k].owner))) E(`group ${g.id}: publishers are not ordered by their first report`);
  }
  // "New reports" (V5) is exactly the named rule in wording.mjs: an article at least LATER_REPORT_GAP_MIN minutes after
  // the first. Checked both ways, so the flag can neither appear without a later report nor be missing when one exists.
  if (g.updated !== hasLaterReports(its)) E(`group ${g.id}: updated is ${g.updated} but the later-report rule says ${hasLaterReports(its)}`);
  if (g.page && owners.size < 2) E(`group ${g.id}: a story page needs two publishers; a second article from one publisher does not qualify`);
}

export function validateSnapshot(snap) {
  const errs = [];
  const E = m => errs.push(m);
  if (snap.schema !== SNAPSHOT_SCHEMA) E(`schema is ${snap.schema}`);
  // Stamp (defence in depth, src/product/stamp.mjs): a snapshot says which product it is for, and a Personal one names its home.
  if (snap.product === 'public') { if (snap.homeId !== undefined) E('a public snapshot names a home'); }
  else if (snap.product === 'personal') { if (typeof snap.homeId !== 'string' || !snap.homeId) E('a personal snapshot names no home'); }
  else E(`snapshot is not stamped for a product (${snap.product})`);
  if (!Number.isFinite(Date.parse(snap.generatedAt))) E('generatedAt missing');
  const sources = new Map(snap.sources.map(s => [s.id, s]));
  const items = new Map(snap.items.map(i => [i.id, i]));
  const today = snap.generatedAt.slice(0, 10);

  for (const it of snap.items) {
    const s = sources.get(it.src);
    if (!s) { E(`item ${it.id}: its source has no confirmed headline right`); continue; }
    if (!it.title || !it.title.trim()) E(`item ${it.id}: empty title`);
    const u = host(it.url);
    if (!u || !/^https?:$/.test(new URL(it.url).protocol)) E(`item ${it.id}: bad url`);
    else if (u !== host(s.homepage)) E(`item ${it.id}: link host ${u} is not ${s.name}'s`);
    if (it.excerpt && !s.excerpt) E(`item ${it.id}: excerpt without an excerpt right`);
    // Attribution requirements (sources/attribution.mjs): an item of a source that carries them must carry what they ask for,
    // and no other item carries a credit. The snapshot builder leaves out any item that cannot, so this is a second check.
    const att = (snap.attribution || {})[it.src];
    if (att) {
      if (att.author === 'item' && !(it.credit && typeof it.credit.by === 'string' && it.credit.by.trim())) E(`item ${it.id}: its source requires the author's name and the item has none`);
      if (it.excerpt && !(it.credit && it.credit.modified)) E(`item ${it.id}: an excerpt without the label that says it was shortened`);
      if (!/^https:\/\//.test(it.url)) E(`item ${it.id}: no link to the original article`);
    } else if (it.credit) E(`item ${it.id}: a credit for a source with no attribution requirements`);
    // A3: previous headlines only under the history right; observed times only with them; a publisher-stated time must be
    // valid and after publication; a correction signal only for a source with a reviewed mapping.
    const iso = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(Date.parse(v)).toISOString() === v;
    if (it.rev) {
      if (!s.history) E(`item ${it.id}: previous headlines without a history right`);
      if (!Number.isInteger(it.rev.n) || it.rev.n < 1 || it.rev.n > 99) E(`item ${it.id}: revision count ${it.rev.n}`);
      if (!Array.isArray(it.rev.earlier) || !it.rev.earlier.length || it.rev.earlier.length > 4) E(`item ${it.id}: ${it.rev.earlier?.length ?? 0} earlier headlines (1 to 4 allowed: the first and at most three more)`);
      else {
        const keys = it.rev.earlier.map(e => titleKey(e.t));
        if (new Set(keys).size !== keys.length) E(`item ${it.id}: an earlier headline is listed twice`);
        if (keys.includes(titleKey(it.title))) E(`item ${it.id}: an earlier headline equals the current one`);
        for (const e of it.rev.earlier) {
          if (!e.t || typeof e.t !== 'string') E(`item ${it.id}: an earlier headline is empty`);
          if (snap.synthetic && !/^sample: /i.test(e.t)) E(`item ${it.id}: synthetic earlier headline without the "Sample:" label`);
        }
      }
    }
    if (it.rev && it.rev.partial !== undefined && it.rev.partial !== true) E(`item ${it.id}: partial must be true when present`);
    if (it.rev && it.rev.partial && it.rev.earlier.some(e => e.first)) E(`item ${it.id}: a truncated history claims its oldest retained headline is the first recorded`);
    if (it.seenAt !== undefined && !s.history) E(`item ${it.id}: observed time without a history right`);
    if (it.corr !== undefined && (!s.signals || !['correction', 'retraction'].includes(it.corr.kind))) E(`item ${it.id}: correction signal without a reviewed mapping, or malformed`);
    // The ONE shared timestamp rule, at the build time: publisher times (current and earlier) after publication and not in the
    // future; observed times (seenAt, earlier seen, correction seen) not before publication less the admission tolerance and
    // not in the future.
    for (const p of snapshotTimeProblems(it, Date.parse(snap.generatedAt))) E(`item ${it.id}: ${p}`);
    if (it.img) {
      if (!s.images) E(`item ${it.id}: image without an image right`);
      const L = it.img.licence || {};
      if (!(L.licence && L.licenceUrl && L.creator && it.img.alt)) E(`item ${it.id}: incomplete image licence record`);
      if (L.kind === 'generated' && !snap.synthetic) E(`item ${it.id}: generated sample image in a real snapshot`);
      if (!/^\/media\//.test(it.img.src)) E(`item ${it.id}: image not served from /media/`);
    }
    if (snap.synthetic) {
      if (!it.title.startsWith('Sample: ')) E(`item ${it.id}: synthetic headline without the "Sample:" label`);
      if (!u || !u.endsWith('.example')) E(`item ${it.id}: synthetic link outside the reserved .example domain`);
    } else {
      if (u && u.endsWith('.example')) E(`item ${it.id}: fixture link in a real snapshot`);
      if (/^Sample: /.test(it.title)) E(`item ${it.id}: sample headline in a real snapshot`);
    }
  }
  if (snap.synthetic) {
    if (!snap.notice) E('synthetic snapshot without its notice');
    for (const s of snap.sources) if (!host(s.homepage)?.endsWith('.example')) E(`synthetic snapshot names a real-looking source ${s.id}`);
  }
  for (const g of snap.groups) {
    for (const id of g.items) if (!items.has(id)) E(`group ${g.id}: unknown item ${id}`);
    if (!g.items.includes(g.lead)) E(`group ${g.id}: lead is not one of its items`);
    if (g.page && g.owners < 2) E(`group ${g.id}: page for fewer than two owners`);
    checkAttribution(g, items, sources, E);
  }
  const groups = new Map(snap.groups.map(g => [g.id, g]));
  for (const ed of snap.editions) {
    if (ed.items.length > CAP) E(`edition ${ed.date}: ${ed.items.length} items over the cap`);
    const from = Date.parse(ed.window.from), to = Date.parse(ed.window.to);
    for (const e of ed.items) {
      const lead = items.get(e.lead);
      if (!lead) { E(`edition ${ed.date}: unknown lead ${e.lead}`); continue; }
      const t = Date.parse(lead.at);
      if (t < from || t > to) E(`edition ${ed.date}: lead ${e.lead} outside the window`);
      if (!groups.has(e.group)) E(`edition ${ed.date}: unknown group ${e.group}`);
    }
  }
  for (const x of snap.library) {
    if (!KINDS.has(x.kind)) E(`library ${x.id}: unknown kind ${x.kind}`);
    if (!x.reviewedAt || x.reviewedAt > today) E(`library ${x.id}: not reviewed`);
    if (x.nextReviewAt && x.nextReviewAt < today) E(`library ${x.id}: past its re-review date`);
    if (snap.synthetic && /^(exp|hist)-/.test(x.id) && !/^Sample: /.test(x.title || '')) E(`library ${x.id}: synthetic title without "Sample:"`);
  }
  // History & Impact: every piece is reviewed, referenced, dated and in exactly one subject;
  // subjects list only real pieces, and an empty subject stays empty.
  const lib = new Map(snap.library.map(x => [x.id, x]));
  const inSubject = new Map();
  for (const sub of snap.historySubjects || []) {
    for (const id of sub.pieces) {
      const x = lib.get(id);
      if (!x || x.kind !== 'history') E(`history subject ${sub.id}: unknown piece ${id}`);
      if (inSubject.has(id)) E(`history piece ${id} is in two subjects`);
      inSubject.set(id, sub.id);
    }
    if (sub.featured && !sub.pieces.includes(sub.featured)) E(`history subject ${sub.id}: featured piece is not one of its pieces`);
    if (!sub.pieces.length && sub.featured) E(`history subject ${sub.id}: featured piece in an empty subject`);
  }
  for (const x of snap.library.filter(x => x.kind === 'history')) {
    if (!inSubject.has(x.id)) E(`history piece ${x.id}: in no subject`);
    if (!Array.isArray(x.references) || !x.references.length) E(`history piece ${x.id}: no references`);
    if (!Array.isArray(x.timeline) || x.timeline.some(t => !/^\d{3,4}$/.test(String(t.year)) || !t.text)) E(`history piece ${x.id}: malformed timeline`);
    if (!x.year || !x.standfirst || !Array.isArray(x.body) || !x.body.length) E(`history piece ${x.id}: missing year, standfirst or body`);
  }
  return errs;
}
