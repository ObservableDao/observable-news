// The application shell: the page layout (masthead, navigation, footer, styles, scripts, fonts and icons) kept apart from any generation, so the
// interface stays styled and usable while the news pages are being rebuilt or have been withdrawn.
//
// It is CONTENT-FREE by construction: it is cut from a generation's "page not found" page with the page body removed, and it carries only files of
// the layout (stylesheets, scripts, fonts, icons, the manifest). It never holds a story, a headline, an excerpt, a publisher name, a search index or
// any data page, and it is not part of what a permission change retires. Where it is used, the page body is written by this program.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, renameSync, readdirSync, statSync, lstatSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { rel, pathIn } from './home.mjs';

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

// Cut the shell from a built site (its "dist" folder) and replace the stored one atomically. Returns the number of files kept, or 0 when the site
// has no usable layout page (the stored shell is then left as it was).
export function captureShell(ctx, distDir) {
  const page = join(distDir, '404.html'); if (!existsSync(page)) return 0;
  const tpl = shellTemplate(readFileSync(page, 'utf8')); if (!tpl) return 0;
  const readLocal = p => { try { const f = join(distDir, ...p.split('/').filter(Boolean)); const st = lstatSync(f); return st.isFile() && !st.isSymbolicLink() && st.size <= MAX_FILE ? readFileSync(f) : null; } catch { return null; } };
  const refs = layoutRefs(tpl, readLocal); if (refs.length > MAX_FILES) return 0;
  const next = ctx.resolveWrite(pathIn(ctx, rel.shell + '.next')), live = ctx.resolveWrite(pathIn(ctx, rel.shell));
  rmSync(next, { recursive: true, force: true }); mkdirSync(join(next, 'files'), { recursive: true });
  let total = 0, n = 0;
  for (const p of refs) {
    const body = readLocal(p); if (!body) continue; total += body.length; if (total > MAX_TOTAL) { rmSync(next, { recursive: true, force: true }); return 0; }
    const f = ctx.resolveWrite(join(next, 'files', ...p.split('/').filter(Boolean))); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); n++;
  }
  writeFileSync(join(next, 'shell.html'), tpl);
  rmSync(live, { recursive: true, force: true }); renameSync(next, live);
  return n;
}
export function readShellTemplate(ctx) {
  try { const f = ctx.resolveRead(pathIn(ctx, rel.shell + '/shell.html')); return existsSync(f) ? readFileSync(f, 'utf8') : null; } catch { return null; }
}
export const shellFilesDir = ctx => pathIn(ctx, rel.shell + '/files');
// Names of the stored layout files (for tests and the content-free check).
export function shellFileList(ctx) {
  const root = pathIn(ctx, rel.shell), out = [];
  const walk = d => { if (!existsSync(d)) return; for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) walk(f); else out.push(f.slice(root.length + 1).replace(/\\/g, '/')); } };
  walk(root); return out.sort();
}
