// Where a verification run may write, and how. The run writes exactly one new file, with a name the tool chooses, into a
// dedicated directory. It can never overwrite anything and never touches source, config, credentials or repository
// metadata, because the directory may only be (a) <repo>/verification-runs[/<name>] or (b) a directory OUTSIDE the
// repository that is not an ancestor of it; it must contain no symbolic link anywhere in its path; and it must be empty or
// hold only earlier verification results. A string check on "config/" is not used: paths are resolved first.
import { mkdirSync, lstatSync, realpathSync, readdirSync, openSync, writeSync, closeSync, constants } from 'node:fs';
import { resolve, relative, sep, join, isAbsolute } from 'node:path';

export const RUN_DIR_NAME = 'verification-runs';
export const RESULT_NAME = /^verify-[a-z0-9][a-z0-9-]{5,63}\.json$/;
export const RUN_ID = /^[a-z0-9][a-z0-9-]{5,63}$/;

const inside = (parent, child) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

export class OutputRefused extends Error { constructor(m) { super(m); this.name = 'OutputRefused'; } }

// Returns the verified absolute directory (created if it did not exist). Throws OutputRefused otherwise.
export function prepareOutputDir(dir, { repoRoot }) {
  if (typeof dir !== 'string' || !dir) throw new OutputRefused('an output directory is required (--out-dir)');
  const root = realpathSync(resolve(repoRoot));
  const lexical = resolve(dir);
  const parent = resolve(lexical, '..');
  let parentReal; try { parentReal = realpathSync(parent); } catch { throw new OutputRefused(`the parent of ${dir} does not exist`); }
  if (parentReal !== parent) throw new OutputRefused(`the path to ${dir} passes through a symbolic link (${parent} is really ${parentReal}); give the real path`);
  let st = null; try { st = lstatSync(lexical); } catch { /* does not exist yet */ }
  if (st) {
    if (st.isSymbolicLink()) throw new OutputRefused(`${dir} is a symbolic link`);
    if (!st.isDirectory()) throw new OutputRefused(`${dir} exists and is not a directory`);
    if (realpathSync(lexical) !== lexical) throw new OutputRefused(`${dir} resolves somewhere else`);
  }
  // Placement rules, on resolved paths.
  const runs = join(root, RUN_DIR_NAME);
  if (inside(root, lexical)) {
    if (!(lexical === runs || (inside(runs, lexical) && relative(runs, lexical).split(sep).length === 1))) throw new OutputRefused(`inside the repository, results may only go to ${RUN_DIR_NAME}/ or one folder directly under it`);
  } else if (inside(lexical, root)) throw new OutputRefused('the output directory contains the repository');
  if (lexical.split(sep).includes('.git')) throw new OutputRefused('repository metadata is never a destination');
  if (!st) {
    if (inside(root, lexical) && lexical !== runs && !lstatOk(runs)) mkdirSync(runs);  // the one directory the tool may create inside the repo
    mkdirSync(lexical);
  }
  // Dedicated: empty, or only earlier verification results.
  const other = readdirSync(lexical).filter(n => !RESULT_NAME.test(n));
  if (other.length) throw new OutputRefused(`${dir} is not a dedicated results directory (it holds ${other.length} other file${other.length === 1 ? '' : 's'}); use an empty one`);
  return lexical;
}
const lstatOk = p => { try { return lstatSync(p).isDirectory(); } catch { return false; } };

// Creates the result file exclusively (never overwrites, never follows a symbolic link) and returns a handle. Creating it
// is also the claim on the run id: a second run with the same id finds the file and stops before any request.
export function claimResultFile(dir, runId) {
  if (!RUN_ID.test(runId)) throw new OutputRefused('the approval id is not a valid run id');
  const path = join(dir, `verify-${runId}.json`);
  let fd;
  try { fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o644); }
  catch (e) { if (e.code === 'EEXIST') throw new OutputRefused(`approval ${runId} has already been used here (${path} exists). One approval is one run.`); throw e; }
  return { path, write(text) { writeSync(fd, text); closeSync(fd); } };
}
