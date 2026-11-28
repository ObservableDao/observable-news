// Read-only access to the validated site snapshot (built by
// scripts/build-site-data.mjs before `astro build`). Pages never see pipeline
// state or the register: only what the snapshot builder allowed through.
import raw from '../data/snapshot.json';

export type Img = { src: string; srcset: string; ratio: string; alt: string; credit: string; licence: { kind: string; creator: string; licence: string; licenceUrl: string; note?: string } };
export type Item = { id: string; src: string; url: string; title: string; excerpt: string | null; at: string; sec: string | null; tags: string[]; gid: string; img?: Img; evidence?: string };
export type Group = { id: string; items: string[]; lead: string; first: string; publishers: number; owners: number; independent: number; firstSeen: string; lastSeen: string; updated: boolean; section: string | null; tags: string[]; page: boolean; score: number; biggerPicture?: string; attachments?: { definitions: string[]; background: string | null; context: string | null } };
export type Source = { id: string; name: string; ownerGroup: string; sourceType: string; typeLabel: string | null; homepage: string; excerpt: boolean; images: boolean };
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

// "Example Wire and 3 others" / "6 sources"
export function othersLine(g: Group): string {
  const lead = item(g.lead);
  const n = g.publishers - 1;
  return n <= 0 ? source(lead.src).name : `${source(lead.src).name} and ${n} other${n === 1 ? '' : 's'}`;
}
export const sourcesWord = (n: number) => `${n} source${n === 1 ? '' : 's'}`;
export const tokenOf = (secId: string | null) => (secId && sectionsById.get(secId)?.token) || 'kd';
export const sectionName = (secId: string | null) => (secId && sectionsById.get(secId)?.name) || 'News';
export const sectionHref = (secId: string) => `/${secId}/`;
export const editionHref = (date: string) => (latestEdition && date === latestEdition.date ? '/briefing/' : `/briefing/${date}/`);
export const libraryHref = (x: Lib) => `/library/${x.id}/`;
export const typeWord: Record<string, string> = { 'independent-news': 'Independent news', government: 'Government', institution: 'Institution', company: 'Company' };
