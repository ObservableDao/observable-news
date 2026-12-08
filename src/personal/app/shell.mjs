// The application shell: the page layout (masthead, navigation, footer, styles, scripts, fonts and icons) kept apart from any generation, so the
// interface stays styled and usable while the news pages are being rebuilt or have been withdrawn.
//
// It is CONTENT-FREE by construction: it is cut from a generation's "page not found" page with the page body removed, and it carries only files of
// the layout (stylesheets, scripts, fonts, icons, the manifest). It never holds a story, a headline, an excerpt, a publisher name, a search index or
// any data page, and it is not part of what a permission change retires. Where it is used, the page body is written by this program.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, renameSync, readdirSync, statSync, lstatSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { rel, pathIn, readJson } from './home.mjs';

export const MAIN_MARK = '<!--obs-main-->';
const LAYOUT_FILE = /\.(css|js|woff2?|svg|png|ico|webmanifest)$/i;
const MAX_FILE = 2_000_000, MAX_TOTAL = 12_000_000, MAX_FILES = 120;
const MAIN = /<main[\s>][\s\S]*<\/main>/;

// Everything under the page's own origin that the layout loads: linked stylesheets, scripts, icons and the manifest, then what each stylesheet
// and the manifest name in turn (fonts, icons).
function layoutRefs(html, readLocal) {
  const out = new Set(), add = u => { const p = String(u || '').split(/[?#]/)[0]; if (p.startsWith('/') && !p.startsWith('//') && LAYOUT_FILE.test(p) && !p.includes('..') && !p.includes('\\')) out.add(p); };
  for (const m of html.matchAll(/<(?:link|script)\b[^>]*?\b(?:href|src)=["']([^"']+)["']/gi)) add(m[1]);
  for (const f of [...out]) {
    const body = readLocal(f); if (body == null) continue; const text = body.toString('utf8');
    if (f.endsWith('.css')) for (const m of text.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/gi)) { const u = m[1]; if (!/^(data:|https?:|\/\/)/i.test(u)) add(u.startsWith('/') ? u : posix.join(posix.dirname(f), u)); }
    if (f.endsWith('.webmanifest')) { try { for (const i of JSON.parse(text).icons || []) add(i.src); } catch { /* an unreadable manifest names nothing */ } }
  }
  return [...out];
}
// The page with its body taken out, and the per-build facts (date, edition) blanked: what is left is the same for every set of stories.
export function shellTemplate(html) {
  if (!MAIN.test(html)) return null;
  return html.replace(MAIN, () => MAIN_MARK).replace(/\sdata-(?:now|build|edition)="[^"]*"/g, '');
}

// ---- the runtime safeguard: the shell must stay content-free, and is refused if it is not ----
// "Content-free by construction" is how the shell is cut; this is the check that does not depend on that being right. It looks for what the
// program itself holds at this moment (every kept headline, excerpt, story address, saved note and source address) and for the structural
// signs of page content, in the template and in every layout file. A shell that fails is never written, never served, and is removed.
export class ShellNotContentFree extends Error { constructor(code, detail) { super(`shell is not content-free: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'ShellNotContentFree'; this.code = code; } }
const MIN_NEEDLE = 8, MAX_TEMPLATE = 100_000;
const entities = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const jsonEsc = t => JSON.stringify(t).slice(1, -1);

// Everything held right now that must never appear in the shell.
export function retainedNeedles(ctx) {
  const out = new Set(), add = v => { if (typeof v === 'string' && v.trim().length >= MIN_NEEDLE) out.add(v.trim()); };
  const store = readJson(ctx, rel.store, {}), cfg = readJson(ctx, rel.config, {});
  for (const i of store.items || []) { add(i.headline); add(i.excerpt); add(i.summary); add(i.url); add(i.link); }
  for (const b of store.bookmarks || []) { add(b.headline); add(b.url); add(b.note); }
  for (const g of store.groups || []) { add(g.headline); add(g.title); add(g.summary); }
  for (const x of cfg.sources || []) { for (const u of (x.scope && x.scope.feedUrls) || []) add(u); for (const f of x.feeds || []) add(f && f.url); }
  return [...out];
}
// `files` is a list of { name, body: Buffer }. Throws ShellNotContentFree; returns true.
export function assertShellContentFree({ template, files = [], needles = [] }) {
  if (typeof template !== 'string') throw new ShellNotContentFree('no-template');
  if (template.split(MAIN_MARK).length !== 2) throw new ShellNotContentFree('page-body-marker-not-exactly-once');
  if (template.length > MAX_TEMPLATE) throw new ShellNotContentFree('template-too-large', `${template.length} characters`);
  if (/<main[\s>]|<article[\s>]|<\/main>/i.test(template)) throw new ShellNotContentFree('template-has-page-structure', 'a main or article element');
  if (/\sdata-(?:now|build|edition)=/.test(template)) throw new ShellNotContentFree('template-has-per-build-facts');
  for (const f of files) if (!LAYOUT_FILE.test(f.name) || /(^|\/)(snapshot|pagefind)[^/]*\.(json|pf_)|\.pf_(index|meta|fragment)$|\.json$/i.test(f.name)) throw new ShellNotContentFree('file-is-not-a-layout-file', f.name);
  for (const n of needles) {
    if (typeof n !== 'string' || n.length < MIN_NEEDLE) continue;
    const forms = [...new Set([n, entities(n), jsonEsc(n), encodeURIComponent(n)])];
    for (const form of forms) {
      if (template.includes(form)) throw new ShellNotContentFree('template-holds-retained-content', `${n.slice(0, 16)}…`);
      const hit = files.find(f => f.body.includes(form)); if (hit) throw new ShellNotContentFree('layout-file-holds-retained-content', hit.name);
    }
  }
  return true;
}
// The stored shell, read back and checked against what is held now. With `remove`, a shell that fails is deleted so it cannot be served.
export function verifyStoredShell(ctx, { remove = false } = {}) {
  const root = ctx.resolveWrite(pathIn(ctx, rel.shell));
  if (!existsSync(join(root, 'shell.html'))) return { ok: true, present: false };
  try {
    const files = [], walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) files.push({ name: '/' + f.slice(join(root, 'files').length + 1).replace(/\\/g, '/'), body: readFileSync(f) }); } };
    if (existsSync(join(root, 'files'))) walk(join(root, 'files'));
    assertShellContentFree({ template: readFileSync(join(root, 'shell.html'), 'utf8'), files, needles: retainedNeedles(ctx) });
    return { ok: true, present: true };
  } catch (e) {
    if (!(e instanceof ShellNotContentFree)) throw e;
    if (remove) rmSync(root, { recursive: true, force: true });
    return { ok: false, present: true, code: e.code, removed: !!remove };
  }
}

// Cut the shell from a built site (its "dist" folder) and replace the stored one atomically. Returns the number of files kept, or 0 when the site
// has no usable layout page (the stored shell is then left as it was).
export function captureShell(ctx, distDir) {
  const page = join(distDir, '404.html'); if (!existsSync(page)) return 0;
  const tpl = shellTemplate(readFileSync(page, 'utf8')); if (!tpl) return 0;
  const readLocal = p => { try { const f = join(distDir, ...p.split('/').filter(Boolean)); const st = lstatSync(f); return st.isFile() && !st.isSymbolicLink() && st.size <= MAX_FILE ? readFileSync(f) : null; } catch { return null; } };
  const refs = layoutRefs(tpl, readLocal); if (refs.length > MAX_FILES) return 0;
  const next = ctx.resolveWrite(pathIn(ctx, rel.shell + '.next')), live = ctx.resolveWrite(pathIn(ctx, rel.shell));
  rmSync(next, { recursive: true, force: true }); mkdirSync(join(next, 'files'), { recursive: true });
  let total = 0, n = 0; const kept = [];
  for (const p of refs) {
    const body = readLocal(p); if (!body) continue; total += body.length; if (total > MAX_TOTAL) { rmSync(next, { recursive: true, force: true }); return 0; }
    const f = ctx.resolveWrite(join(next, 'files', ...p.split('/').filter(Boolean))); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); n++; kept.push({ name: p, body });
  }
  writeFileSync(join(next, 'shell.html'), tpl);
  // the runtime check, before the stored shell is replaced: a shell that holds anything the program holds is refused and the stored one stays
  try { assertShellContentFree({ template: tpl, files: kept, needles: retainedNeedles(ctx) }); } catch (e) { rmSync(next, { recursive: true, force: true }); throw e; }
  rmSync(live, { recursive: true, force: true }); renameSync(next, live);
  return n;
}
// Read for use, and checked against what is held now each time (a cheap string search): a shell that fails is not used.
export function readShellTemplate(ctx) {
  try {
    const f = ctx.resolveRead(pathIn(ctx, rel.shell + '/shell.html')); if (!existsSync(f)) return null;
    const template = readFileSync(f, 'utf8');
    assertShellContentFree({ template, files: [], needles: retainedNeedles(ctx) });
    return template;
  } catch { return null; }
}
export const shellFilesDir = ctx => pathIn(ctx, rel.shell + '/files');
// Names of the stored layout files (for tests and the content-free check).
export function shellFileList(ctx) {
  const root = pathIn(ctx, rel.shell), out = [];
  const walk = d => { if (!existsSync(d)) return; for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else out.push(f.slice(root.length + 1).replace(/\\/g, '/')); } };
  walk(root); return out.sort();
}
