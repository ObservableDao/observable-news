// Read-only access to the validated site snapshot (built by
// scripts/build-site-data.mjs before `astro build`). Pages never see pipeline
// state or the register: only what the snapshot builder allowed through.
import raw from '../data/snapshot.json';
import expectedProduct from './expected-product.json';
import { assertSnapshotBoundary } from './boundary.mjs';

// The final boundary: refuse a snapshot for another product, an unstamped one, one with Personal home metadata in a Public build, or one
// that did not come through the build step for its product. The expected product is a tracked file, never an environment variable.
assertSnapshotBoundary(raw, expectedProduct.product);

export type Img = { src: string; srcset: string; ratio: string; alt: string; credit: string; licence: { kind: string; creator: string; licence: string; licenceUrl: string; note?: string } };
export type Item = { id: string; src: string; url: string; title: string; excerpt: string | null; at: string; sec: string | null; tags: string[]; gid: string; img?: Img; evidence?: string; stated?: string; seenAt?: string; rev?: { n: number; partial?: boolean; earlier: { t: string; seen?: string; stated?: string; first: boolean }[] }; corr?: { kind: 'correction' | 'retraction'; seen: string }; credit?: { by?: string; modified?: string }; secHow?: string };
export type Group = { id: string; items: string[]; lead: string; first: string; articles: number; feeds: number; publishers: number; owners: number; independent: number; coverage: string; byOwner: { owner: string; label: string; items: string[] }[]; firstSeen: string; lastSeen: string; updated: boolean; section: string | null; tags: string[]; page: boolean; score: number; biggerPicture?: string; attachments?: { definitions: string[]; background: string | null; context: string | null } };
export type Source = { id: string; name: string; ownerGroup: string; sourceType: string; typeLabel: string | null; homepage: string; excerpt: boolean; images: boolean; history?: boolean; signals?: boolean };
// Source-level attribution (one per source that carries requirements; the snapshot builder includes the block only for sources it displays).
export type Attribution = { publisher: string; licence: { name: string; url: string }; notices: string[]; noEndorsement: string; modification: { shortened: string; plainText: string }; original: boolean; author: 'item' | 'designated' };
export type Section = { id: string; name: string; token: string; launch: string | null; priority: number; kind: string; editorial: boolean; dek: string };
export type EditionItem = { group: string; lead: string; launch: string; owners: number; alsoCovered: string[]; attachments?: { definitions: string[]; background: string | null; context: string | null } };
export type Edition = { date: string; status: string; builtAt: string; rulesVersion: string; window: { from: string; to: string }; consulted: { items: number; sources: number }; items: EditionItem[]; also: EditionItem[]; oneThing: string | null };
export type Lib = { id: string; kind: string; [k: string]: any };

const S = raw as any;
export const snap = S as {
  schema: string; synthetic: boolean; generatedAt: string; today: string; buildId: string; notice: string | null;
  sections: Section[]; launchSections: Record<string, string>; tags: { id: string; label: string }[];
  sources: Source[]; items: Item[]; groups: Group[]; home: { lead: string | null; top: string[]; justIn: string | null };
  latest: string[]; sectionIndex: Record<string, { items: string[]; groups: string[] }>; editions: Edition[]; library: Lib[]; health: Record<string, string>;
  wording: Record<string, string>;
  attribution?: Record<string, Attribution>;
  collection?: { at: string };
};

export const NOW = Date.parse(S.generatedAt);
export const SYNTHETIC: boolean = !!S.synthetic;
export const items = new Map<string, Item>(S.items.map((i: Item) => [i.id, i]));
export const groups = new Map<string, Group>(S.groups.map((g: Group) => [g.id, g]));
export const sources = new Map<string, Source>(S.sources.map((s: Source) => [s.id, s]));
export const library = new Map<string, Lib>(S.library.map((x: Lib) => [x.id, x]));
export const sectionList: Section[] = S.sections;
export const sectionsById = new Map<string, Section>(S.sections.map((s: Section) => [s.id, s]));
export const newsSections = sectionList.filter(s => !s.editorial);
export const editions: Edition[] = [...S.editions].sort((a: Edition, b: Edition) => (a.date < b.date ? 1 : -1));
export const latestEdition: Edition | null = editions[0] || null;

export const item = (id: string) => items.get(id)!;
export const group = (id: string) => groups.get(id)!;
export const source = (id: string) => sources.get(id)!;
export const leadOf = (g: Group) => item(g.lead);
export const groupOf = (i: Item) => groups.get(i.gid);
export const sectionOf = (id: string | null) => (id ? sectionsById.get(id) || null : null);
export function inSection(id: string): { items: string[]; groups: string[] } {
  return S.sectionIndex[id] || { items: [], groups: [] };
}

// Where a story links: its group page when there is one, otherwise the original article.
export function storyHref(g: Group | undefined, i: Item): { href: string; external: boolean } {
  if (g && g.page) return { href: `/story/${g.id}/`, external: false };
  return { href: i.url, external: true };
}

// "Example Wire and 3 others"
export function othersLine(g: Group): string {
  const lead = item(g.lead);
  const n = g.publishers - 1;
  return n <= 0 ? source(lead.src).name : `${source(lead.src).name} and ${n} other${n === 1 ? '' : 's'}`;
}
// Reader-facing count wording comes from the snapshot (src/site/wording.mjs is the only place it is written).
// `coverageInline` drops the full stop so the label can sit before a time in a meta line.
export const coverageInline = (g: Group) => g.coverage.replace(/\.$/, '');
export const COMPARE_LABEL = 'Compare coverage';
export const tokenOf = (secId: string | null) => (secId && sectionsById.get(secId)?.token) || 'kd';
export const sectionName = (secId: string | null) => (secId && sectionsById.get(secId)?.name) || 'News';
export const sectionHref = (secId: string) => `/${secId}/`;
export const editionHref = (date: string) => (latestEdition && date === latestEdition.date ? '/briefing/' : `/briefing/${date}/`);
export const libraryHref = (x: Lib) => `/library/${x.id}/`;
export const typeWord: Record<string, string> = { 'independent-news': 'Independent news', government: 'Government', institution: 'Institution', company: 'Company' };

// History & Impact subjects (from the taxonomy: each subject is a set of sections).
export type HistorySubject = { id: string; name: string; short: string; sections: string[]; dek: string; pieces: string[]; featured: string | null };
export const historySubjects: HistorySubject[] = S.historySubjects || [];
export const subjectById = new Map<string, HistorySubject>(historySubjects.map(h => [h.id, h]));
export const subjectForSection = (secId: string | null) => historySubjects.find(h => !!secId && h.sections.includes(secId)) || null;
export const subjectHref = (h: HistorySubject) => `/history-impact/${h.id}/`;
export const piecesOf = (h: HistorySubject) => h.pieces.map(id => library.get(id)!).filter(Boolean);
// Year span of a subject's timelines, for "1859 to 2003".
export function yearSpan(h: HistorySubject): string | null {
  const ys = piecesOf(h).flatMap(x => (x.timeline || []).map((t: any) => +t.year)).filter(Boolean).sort((a, b) => a - b);
  return ys.length ? (ys[0] === ys[ys.length - 1] ? String(ys[0]) : `${ys[0]} to ${ys[ys.length - 1]}`) : null;
}
// Recent reporting in a subject's sections: groups with pages, most relevant
// first. No date filter: anything still retained (14 days) can
// appear, so page copy says "recent reporting", never "today's".
export const currentFor = (h: HistorySubject, n = 4) => [...groups.values()].filter(g => g.page && !!g.section && h.sections.includes(g.section)).sort((a, b) => b.score - a.score).slice(0, n);
// The recent story a piece speaks to (no date filter, as above): shared topic tag first, then same subject.
export function nowForPiece(x: Lib): Group | null {
  const all = [...groups.values()].filter(g => g.page);
  return all.filter(g => g.tags.some(t => (x.tags || []).includes(t))).sort((a, b) => b.score - a.score)[0] || null;
}

// ---- Source attribution (credit that a source's licence or guidelines ask us to show with its material) ----
// The snapshot builder includes an attributed source's items only when each can be credited as required, so for an item of an
// attributed source `credit` and `snap.attribution[src]` are present. Anything less stops the build: nothing is shown uncredited.
const ATTR = snap.attribution || {};
export const attributionOf = (i: Item): Attribution | null => ATTR[i.src] || null;
export const isAttributed = (i: Item) => !!ATTR[i.src];
export function creditParts(i: Item) {
  const a = ATTR[i.src];
  if (!a) return null;
  if (!i.credit || (a.author === 'item' && !i.credit.by) || !i.url) throw new Error(`credit: item ${i.id} of an attributed source cannot be credited as required`);
  return { by: i.credit.by ?? null, publisher: a.publisher, url: i.url, licence: a.licence, notices: a.notices, noEndorsement: a.noEndorsement, modified: i.excerpt ? (i.credit.modified ?? null) : null };
}
// An excerpt of an attributed source always carries its change label.
export function modifiedLabel(i: Item): string | null {
  if (!i.excerpt || !isAttributed(i)) return null;
  const m = i.credit?.modified;
  if (!m) throw new Error(`credit: excerpt of item ${i.id} has no modification label`);
  return m;
}
// Publisher wording is not repeated where no credit can sit beside it (a saved-for-later entry, a page title, a table of contents):
// an attributed item is named by its section and publisher instead.
export const plainTitle = (i: Item) => (isAttributed(i) ? `Story from ${source(i.src).name}` : i.title);
export const pageTitle = (i: Item) => (isAttributed(i) ? 'Story coverage' : i.title);
