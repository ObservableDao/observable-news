// Where a flag report may be written, and how it is kept. The report holds numerical metadata derived from source text (item ids,
// normalised numbers, unit kinds, reason codes), so it is treated as internal working material, not output:
//   * only a file under the repository's git-ignored internal-out/ directory, nowhere else (not another place in the repository, not
//     outside it); the destination, its parent and every directory between internal-out/ and it are checked as they are on disk;
//   * a symbolic link or junction anywhere on that path, a ".." that leaves internal-out/, an existing destination that is not an
//     ordinary single-link file, and a name that is not a plain ".json" file are all refused;
//   * the path must really be ignored by git (asked of git itself); if that cannot be established the write is refused;
//   * an earlier report at the destination is removed BEFORE anything is read, so a run that stops leaves no stale report; the
//     file is written to a temporary name and renamed, so a partial report is never left;
//   * the report carries generatedAt and staleAfter; it is deleted after the review it was made for (--withdraw does it).
import { lstatSync, realpathSync, mkdirSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, constants } from 'node:fs';
import { resolve, relative, join, dirname, basename, sep, isAbsolute, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export class OutputRefused extends Error {
  constructor(code) { super(`refusing to write: ${code}`); this.name = 'OutputRefused'; this.code = code; }
}
export const OUT_DIR = 'internal-out';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

const lstatOrNull = p => { try { return lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw new OutputRefused('path-unreadable'); } };
const inside = (base, target) => { const r = relative(base, target); return r !== '' && !r.startsWith('..') && !isAbsolute(r); };

// resolveDestination(out, { root }) -> { path, rel } after every check, or throws OutputRefused(code). Creates nothing.
export function resolveDestination(out, { root = ROOT } = {}) {
  if (typeof out !== 'string' || !out) throw new OutputRefused('no-destination');
  let realRoot; try { realRoot = realpathSync(root); } catch { throw new OutputRefused('root-unreadable'); }
  const lexRoot = resolve(root), target = resolve(out);
  // The destination is named either through the repository path as given or through its real path.
  const base = [lexRoot, realRoot].find(b => inside(join(b, OUT_DIR), target));
  if (!base) throw new OutputRefused('outside-internal-out');
  const rel = relative(base, target);
  if (!NAME.test(basename(target))) throw new OutputRefused('not-a-plain-json-name');
  // Every component from the repository root down to the destination, as it is on disk: no link, junction or odd type.
  const parts = rel.split(sep); let cur = base;
  for (let i = 0; i < parts.length; i++) {
    cur = join(cur, parts[i]);
    const st = lstatOrNull(cur);
    if (!st) break;                                         // the rest does not exist yet and will be created as plain directories
    if (st.isSymbolicLink()) throw new OutputRefused('symbolic-link-on-path');
    const last = i === parts.length - 1;
    if (last) { if (!st.isFile()) throw new OutputRefused('destination-is-not-an-ordinary-file'); if (st.nlink !== 1) throw new OutputRefused('destination-has-other-links'); }
    else if (!st.isDirectory()) throw new OutputRefused('path-component-is-not-a-directory');
  }
  // The real location of the deepest part that exists must still be inside the real internal-out/.
  let existing = target; const tail = [];
  while (!lstatOrNull(existing)) { tail.unshift(basename(existing)); const up = dirname(existing); if (up === existing) throw new OutputRefused('path-unreadable'); existing = up; }
  let real; try { real = join(realpathSync(existing), ...tail); } catch { throw new OutputRefused('path-unreadable'); }
  if (!inside(join(realRoot, OUT_DIR), real)) throw new OutputRefused('real-path-outside-internal-out');
  ignoredByGit(join(realRoot, rel), realRoot, rel);
  return { path: join(realRoot, rel), rel, root: realRoot };
}

// Git itself must say the destination is ignored. Anything else, including git being unavailable, refuses.
function ignoredByGit(abs, realRoot, rel) {
  const r = spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: realRoot, encoding: 'utf8' });
  if (r.error || r.status === null) throw new OutputRefused('cannot-confirm-git-ignored');
  if (r.status === 1) throw new OutputRefused('not-git-ignored');
  if (r.status !== 0) throw new OutputRefused('cannot-confirm-git-ignored');
}

// Remove an earlier report at an already-checked destination. Only an ordinary file is ever removed.
export function removeReport(dest) {
  const st = lstatOrNull(dest.path);
  if (!st) return false;
  if (!st.isFile() || st.nlink !== 1) throw new OutputRefused('destination-is-not-an-ordinary-file');
  unlinkSync(dest.path); return true;
}

// Every number in the report must survive JSON: JSON.stringify turns Infinity and NaN into null without a word.
export function assertJsonSafe(v, path = 'report') {
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new OutputRefused(`non-finite-number-at-${path}`); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => assertJsonSafe(x, `${path}[${i}]`)); return; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) assertJsonSafe(x, `${path}.${k}`);
}

// Write the report: re-check the destination, create plain directories, write a temporary file exclusively, rename it into place.
export function writeReport(dest, report) {
  assertJsonSafe(report);
  const again = resolveDestination(dest.path, { root: dest.root });
  const dir = dirname(again.path);
  let cur = again.root;
  for (const part of relative(again.root, dir).split(sep)) { cur = join(cur, part); if (!lstatOrNull(cur)) mkdirSync(cur); }
  resolveDestination(again.path, { root: again.root });
  const tmp = join(dir, `.${basename(again.path)}.${process.pid}.tmp`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try { writeFileSync(fd, JSON.stringify(report, null, 2) + '\n'); } finally { closeSync(fd); }
  try { renameSync(tmp, again.path); } catch (e) { try { unlinkSync(tmp); } catch { /* nothing left to clean */ } throw new OutputRefused('could-not-place-report'); }
  return again.path;
}
