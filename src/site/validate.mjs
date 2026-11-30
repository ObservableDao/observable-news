// Checks a site snapshot before the site is built from it. This proves records
// are present and well formed and that rights were applied; it cannot prove that
// any report is accurate (architecture, "Metadata validation versus factual
// verification"). Returns a list of problems; an empty list means it passed.
import { SNAPSHOT_SCHEMA } from './snapshot.mjs';
import { CAP } from './edition.mjs';

const KINDS = new Set(['definition', 'explainer', 'history', 'bigger-picture', 'ai-evidence', 'context']);
const host = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

export function validateSnapshot(snap) {
  const errs = [];
  const E = m => errs.push(m);
  if (snap.schema !== SNAPSHOT_SCHEMA) E(`schema is ${snap.schema}`);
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
