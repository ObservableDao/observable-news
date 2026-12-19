// The application shell: the page layout (masthead, navigation, footer, styles, scripts, fonts and icons) kept apart from any generation, so the
// interface stays styled and usable while the news pages are being rebuilt or have been withdrawn.
//
// It is CONTENT-FREE by construction: it is cut from a generation's "page not found" page with the page body removed, and it carries only files of
// the layout (stylesheets, scripts, fonts, icons, the manifest). It never holds a story, a headline, an excerpt, a publisher name, a search index or
// any data page, and it is not part of what a permission change retires. Where it is used, the page body is written by this program.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, renameSync, readdirSync, statSync, lstatSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { rel, pathIn, readJson } from './home.mjs';

export const MAIN_MARK = '<!--obs-main-->';
const LAYOUT_FILE = /\.(css|js|woff2?|svg|png|ico|webmanifest)$/i;
const MAX_FILE = 2_000_000, MAX_TOTAL = 12_000_000, MAX_FILES = 120, MAX_DATA_ATTR = 200;
const MANIFEST = 'shell.json';
const sha = b => createHash('sha256').update(b).digest('hex');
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
  // A saved link's own label is the person's words, never built into the site, and often ordinary words the layout also uses: not a needle.
  for (const b of store.bookmarks || []) { add(b.headline); add(b.url); add(b.note); }
  for (const g of store.groups || []) { add(g.headline); add(g.title); add(g.summary); }
  for (const x of cfg.sources || []) { add(x.name); add(x.homepage); for (const u of (x.scope && x.scope.feedUrls) || []) add(u); for (const f of x.feeds || []) add(f && f.url); }
  return [...out];
}
// `files` is a list of { name, body: Buffer }. Throws ShellNotContentFree; returns true.
export function assertShellContentFree({ template, files = [], needles = [] }) {
  if (typeof template !== 'string') throw new ShellNotContentFree('no-template');
  if (template.split(MAIN_MARK).length !== 2) throw new ShellNotContentFree('page-body-marker-not-exactly-once');
  if (template.length > MAX_TEMPLATE) throw new ShellNotContentFree('template-too-large', `${template.length} characters`);
  if (/<main[\s>]|<article[\s>]|<\/main>/i.test(template)) throw new ShellNotContentFree('template-has-page-structure', 'a main or article element');
  if (/\sdata-(?:now|build|edition)=/.test(template)) throw new ShellNotContentFree('template-has-per-build-facts');
  // structural signs of carried data: a data block, or an attribute long enough to hold a story. The layout needs neither.
  if (/<script\b[^>]*\btype\s*=\s*["']?(?:application\/(?:ld\+)?json|application\/[a-z.+-]*json|text\/json|importmap|speculationrules)/i.test(template)) throw new ShellNotContentFree('template-has-a-data-block');
  for (const m of template.matchAll(/\sdata-[a-z0-9_-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) if ((m[1] ?? m[2] ?? '').length > MAX_DATA_ATTR) throw new ShellNotContentFree('template-has-a-long-data-attribute');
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
// ---- the stored shell, read back and verified every time it is used ----
// A shell is written together with a manifest of exactly what it holds (name, size and SHA-256 of the template and of every layout file). It is used
// only if what is on disk is exactly that, is of layout types only, and still holds nothing the program holds now. A file that was changed, removed,
// added, or cannot be read makes the whole shell invalid: it is removed, no page uses it and no asset is served from it.
// What is verified, and how (stated exactly, because "verified" can mean two different things):
//   - FULL verification (every file's SHA-256 against the manifest, the structural rules, the search for held content) runs when the shell is first used
//     and again whenever the files' sizes or modification times, or the content now held, differ from the last full verification. Its result is CACHED
//     under that signature, so between changes it is not repeated for the layout files as a whole.
//   - Every use re-hashes the page template, and every asset served is re-read and re-hashed against the manifest at the moment it is served, so a change
//     that kept a file's size and modification time is still caught for the two things a visitor actually receives.
//   - The manifest is a record kept beside the files. It protects against damage, stale or substituted layout files and held wording reaching a page;
//     it is not a defence against someone who can already write to the home folder (who could change the program too).
// A shell is never served from a fallback.
const shellRoot = ctx => ctx.resolveWrite(pathIn(ctx, rel.shell));
function walkFiles(root) {
  const out = [], base = join(root, 'files');
  const walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) out.push({ name: '/' + f.slice(base.length + 1).replace(/\\/g, '/'), file: f }); else throw new ShellNotContentFree('shell-has-an-unexpected-entry', e.name); } };
  if (existsSync(base)) walk(base);
  return out;
}
function readManifest(root) {
  let m; try { m = JSON.parse(readFileSync(join(root, MANIFEST), 'utf8')); } catch { throw new ShellNotContentFree('no-readable-manifest'); }
  const okEntry = e => e && typeof e.sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.sha256) && Number.isInteger(e.bytes) && e.bytes >= 0;
  if (!m || m.version !== 1 || !okEntry(m.template) || !Array.isArray(m.files) || m.files.length > MAX_FILES || !m.files.every(f => okEntry(f) && typeof f.name === 'string' && f.name.startsWith('/') && LAYOUT_FILE.test(f.name))) throw new ShellNotContentFree('manifest-invalid');
  if (new Set(m.files.map(f => f.name)).size !== m.files.length) throw new ShellNotContentFree('manifest-invalid', 'duplicate name');
  return m;
}
const checkBody = (entry, body, what) => { if (body.length !== entry.bytes || sha(body) !== entry.sha256) throw new ShellNotContentFree('shell-changed-since-capture', what); };
// Full verification: returns { template, files: Map(name -> Buffer) } or throws ShellNotContentFree.
function verifyFull(ctx) {
  const root = shellRoot(ctx), m = readManifest(root);
  const template = readFileSync(join(root, 'shell.html')); checkBody(m.template, template, 'shell.html');
  const onDisk = walkFiles(root), listed = new Map(m.files.map(f => [f.name, f]));
  if (onDisk.length !== listed.size || onDisk.some(d => !listed.has(d.name))) throw new ShellNotContentFree('shell-files-differ-from-manifest');
  let total = 0; const files = new Map();
  for (const d of onDisk) { const body = readFileSync(d.file); total += body.length; if (body.length > MAX_FILE || total > MAX_TOTAL) throw new ShellNotContentFree('shell-too-large'); checkBody(listed.get(d.name), body, d.name); files.set(d.name, body); }
  const tpl = template.toString('utf8');
  assertShellContentFree({ template: tpl, files: [...files].map(([name, body]) => ({ name, body })), needles: retainedNeedles(ctx) });
  return { template: tpl, files };
}
let cache = null;   // { key, value } for the last full verification: the same files, the same held content
function signature(ctx) {
  const root = shellRoot(ctx), st = f => { const x = statSync(f); return `${x.size}:${x.mtimeMs}`; };
  const parts = [st(join(root, MANIFEST)), st(join(root, 'shell.html'))]; for (const d of walkFiles(root)) parts.push(d.name, st(d.file));
  return root + '|' + sha(parts.join('\n') + '\n' + retainedNeedles(ctx).join('\n'));
}
// The verified shell, or { ok: false, code }. With `remove`, a shell that fails is deleted so it cannot be used or served later.
export function loadVerifiedShell(ctx, { remove = false } = {}) {
  let root; try { root = shellRoot(ctx); } catch { return { ok: false, present: false, code: 'unreadable' }; }
  if (!existsSync(root)) return { ok: true, present: false };
  if (!existsSync(join(root, 'shell.html')) && !existsSync(join(root, MANIFEST))) { if (remove) rmSync(root, { recursive: true, force: true }); return { ok: true, present: false }; }
  try {
    const key = signature(ctx); let v = cache && cache.key === key ? cache.value : null;
    if (!v) { v = verifyFull(ctx); cache = { key, value: v }; }
    else {
      // A cached result is trusted only for the expensive, structural part (every layout file scanned, the held content searched for). The template that
      // pages are built from is re-hashed against the manifest at every use, so a change that kept its size and modification time is still caught.
      const t = readFileSync(join(shellRoot(ctx), 'shell.html')); checkBody(readManifest(shellRoot(ctx)).template, t, 'shell.html');
      if (t.toString('utf8') !== v.template) throw new ShellNotContentFree('shell-changed-since-capture', 'shell.html');
    }
    return { ok: true, present: true, template: v.template, files: v.files };
  } catch (e) {
    cache = null;
    const code = e instanceof ShellNotContentFree ? e.code : 'unreadable';
    if (remove) { try { rmSync(root, { recursive: true, force: true }); } catch { /* it is still never used */ } }
    return { ok: false, present: true, code, removed: !!remove };
  }
}
// Kept under its earlier name: the check run once at start.
export const verifyStoredShell = (ctx, { remove = false } = {}) => { const { ok, present, code, removed } = loadVerifiedShell(ctx, { remove }); return { ok, present, ...(code ? { code } : {}), ...(removed ? { removed } : {}) }; };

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
  writeFileSync(join(next, MANIFEST), JSON.stringify({ version: 1, template: { sha256: sha(Buffer.from(tpl)), bytes: Buffer.byteLength(tpl) }, files: kept.map(k => ({ name: k.name, sha256: sha(k.body), bytes: k.body.length })).sort((x, y) => x.name < y.name ? -1 : 1) }));
  rmSync(live, { recursive: true, force: true }); renameSync(next, live); cache = null;
  return n;
}
// The page template, from the verified shell only (null when there is none or it fails: the first-run layout is used then).
export function readShellTemplate(ctx) {
  const v = loadVerifiedShell(ctx, { remove: true });
  return v.ok && v.present ? v.template : null;
}
// A layout file's bytes for serving: from the verified shell only, re-checked against the manifest at this read. { body } or { missing: true }.
export function readShellAsset(ctx, name) {
  const v = loadVerifiedShell(ctx, { remove: true });
  if (!v.ok || !v.present) return { missing: true };
  let key; try { key = decodeURIComponent(String(name)); } catch { return { missing: true }; }
  if (!v.files.has(key) || /\.html?$/i.test(key)) return { missing: true };
  try {
    const root = shellRoot(ctx), e = readManifest(root).files.find(f => f.name === key), body = readFileSync(join(root, 'files', ...key.split('/').filter(Boolean)));
    checkBody(e, body, key); return { body };
  } catch { cache = null; loadVerifiedShell(ctx, { remove: true }); return { missing: true }; }
}
export const shellFilesDir = ctx => pathIn(ctx, rel.shell + '/files');
// Names of the stored layout files (for tests and the content-free check).
export function shellFileList(ctx) {
  const root = pathIn(ctx, rel.shell), out = [];
  const walk = d => { if (!existsSync(d)) return; for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else out.push(f.slice(root.length + 1).replace(/\\/g, '/')); } };
  walk(root); return out.sort();
}
