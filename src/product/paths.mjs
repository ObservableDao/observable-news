// Path decisions for the product boundary. Every decision is made on the RESOLVED path, never the string given: the real location of
// the deepest part that exists, with the not-yet-existing tail appended, compared in a form that is safe on Windows (case-folded,
// extended-length prefix removed). Windows junctions and symbolic links are resolved by the real-path call and also refused where a
// link must not appear at all. Nothing here creates, changes or reads a file's contents.
import { realpathSync, lstatSync } from 'node:fs';
import nodePath from 'node:path';

export class PathRefused extends Error {
  constructor(code, detail) { super(`path refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'PathRefused'; this.code = code; }
}

const pathFor = platform => (platform === 'win32' ? nodePath.win32 : nodePath.posix);

// Forms that name something other than an ordinary local file: NUL, the Windows device namespace, UNC shares, and alternate data
// streams. The extended-length local form (\\?\C:\...) is accepted and normalised; \\?\UNC\... is a share and is refused.
export function refuseUnsafeForm(p, platform = process.platform) {
  if (typeof p !== 'string' || p === '') throw new PathRefused('empty-path');
  if (p.includes('\0')) throw new PathRefused('nul-in-path');
  if (platform !== 'win32') return;
  if (/^\\\\\.\\/.test(p) || /^\/\/\.\//.test(p)) throw new PathRefused('device-path');
  if (/^\\\\\?\\UNC\\/i.test(p)) throw new PathRefused('unc-path');
  if (/^\\\\(?!\?\\)[^\\]/.test(p) || /^\/\/[^/?]/.test(p)) throw new PathRefused('unc-path');
  const rest = p.replace(/^\\\\\?\\/, '').replace(/^[A-Za-z]:/, '');
  if (rest.includes(':')) throw new PathRefused('alternate-data-stream');
}

// A string safe to compare: extended prefix removed, separators and case normalised on Windows, no trailing separator.
export function compareKey(p, platform = process.platform) {
  const P = pathFor(platform);
  let s = p;
  if (platform === 'win32') s = s.replace(/^\\\\\?\\/, '').replaceAll('/', '\\').toLowerCase();
  s = P.normalize(s);
  const root = P.parse(s).root;
  while (s.length > root.length && (s.endsWith(P.sep) || s.endsWith('/'))) s = s.slice(0, -1);
  return s;
}

export function isInside(child, parent, platform = process.platform) {
  const P = pathFor(platform);
  const c = compareKey(child, platform), b = compareKey(parent, platform);
  if (c === b) return false;
  const r = P.relative(b, c);
  return r !== '' && !r.startsWith('..') && !P.isAbsolute(r);
}

const lstatOrNull = p => { try { return lstatSync(p); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw new PathRefused('path-unreadable', e.code); } };

// The real location of p: the deepest existing ancestor through the real-path call (links, junctions and Windows short names
// resolved), with the remainder appended. Throws on an unsafe form.
export function canonicalPath(p, { platform = process.platform } = {}) {
  refuseUnsafeForm(p, platform);
  const P = pathFor(platform);
  const abs = P.resolve(p);
  let existing = abs; const tail = [];
  while (!lstatOrNull(existing)) {
    tail.unshift(P.basename(existing));
    const up = P.dirname(existing);
    if (up === existing) break;
    existing = up;
  }
  let real;
  try { real = (realpathSync.native || realpathSync)(existing); } catch { throw new PathRefused('path-unreadable'); }
  if (platform === 'win32') real = real.replace(/^\\\\\?\\/, '');
  return tail.length ? P.join(real, ...tail) : real;
}

// True when any existing component of p, from its root down, is a symbolic link or junction.
export function hasLinkOnPath(p, { platform = process.platform } = {}) {
  const P = pathFor(platform);
  const abs = P.resolve(p);
  const { root } = P.parse(abs);
  let cur = root;
  for (const part of abs.slice(root.length).split(P.sep).filter(Boolean)) {
    cur = P.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

// True when a link or junction appears on the way from `root` (exclusive) down to `p`: the part of the path that lies INSIDE the repository.
export function hasLinkBelow(root, p, { platform = process.platform } = {}) {
  const P = pathFor(platform);
  const rel = P.relative(P.resolve(root), P.resolve(p));
  if (rel.startsWith('..') || P.isAbsolute(rel)) return true;
  let cur = P.resolve(root);
  for (const part of rel.split(P.sep).filter(Boolean)) {
    cur = P.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) return false;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

// Locations that are commonly synchronised to a cloud account by default. Matched on whole path components, case-insensitively.
const SYNCED = /^(onedrive(\b.*)?|dropbox|icloud ?drive|iclouddrive|google ?drive|googledrive|box sync|documents|desktop|pcloud ?drive|sync)$/i;
export function syncedLocation(p, platform = process.platform) {
  const P = pathFor(platform);
  const parts = compareKey(p, platform).split(P.sep).filter(Boolean);
  const hit = parts.find(x => SYNCED.test(x));
  return hit ? hit.toLowerCase() : null;
}
