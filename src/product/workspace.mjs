// The Personal build workspace. The Public site reads ONE fixed path, site/src/data/snapshot.json, and Astro writes .astro/ and dist/
// beside it. Personal must never write that path, even briefly (a crash would leave Personal data in the worktree), so its build runs
// in a copy of the TRACKED site tree under the Personal home:
//   <home>/build/site/   a copy of `git ls-files site` (no node_modules, no output), with the Personal snapshot written as the copy's
//                        own src/data/snapshot.json; Astro and Pagefind then run there, so .astro/ and dist/ land there too.
// The repository is only ever read. Every write goes through ctx.resolveWrite, which refuses anything inside the worktree, outside the
// home, or through a link. The copy is recreated from the tracked tree on every build, so it cannot drift, and is identified by a hash
// of the tracked files it was made from.
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, rmSync, renameSync, lstatSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import { validateSnapshot } from '../site/validate.mjs';
import { requireProduct } from './stamp.mjs';
import { ContextRefused } from './context.mjs';
import { sealSnapshot, SEALS } from '../../site/src/lib/boundary.mjs';

export const SNAPSHOT_REL = 'src/data/snapshot.json';

export function trackedSiteFiles(repoRoot) {
  const r = spawnSync('git', ['ls-files', '-z', '--', 'site'], { cwd: repoRoot, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new ContextRefused('cannot-list-tracked-files');
  return r.stdout.split('\0').filter(Boolean).filter(f => f !== `site/${SNAPSHOT_REL}`);
}

export function prepareBuildWorkspace(ctx, { snapshot, files } = {}) {
  if (!ctx || ctx.product !== 'personal') throw new ContextRefused('workspace-needs-a-personal-context');
  requireProduct(snapshot, ctx, 'snapshot');
  const problems = validateSnapshot(snapshot);
  if (problems.length) throw new ContextRefused('snapshot-invalid', problems[0]);
  const list = (files || trackedSiteFiles(ctx.repoRoot)).slice().sort();
  const buildDir = ctx.resolveWrite(nodePath.join(ctx.home, 'build'));
  const next = ctx.resolveWrite(nodePath.join(buildDir, 'site.next'));
  const final = ctx.resolveWrite(nodePath.join(buildDir, 'site'));
  mkdirSync(buildDir, { recursive: true });
  rmSync(next, { recursive: true, force: true });
  const h = createHash('sha256');
  for (const f of list) {
    if (f.startsWith('/') || f.split('/').includes('..')) throw new ContextRefused('tracked-path-not-relative', f);
    const from = nodePath.join(ctx.repoRoot, f);
    if (lstatSync(from).isSymbolicLink()) throw new ContextRefused('tracked-file-is-a-link', f);
    const bytes = readFileSync(from);
    h.update(f).update('\0').update(createHash('sha256').update(bytes).digest());
    const to = ctx.resolveWrite(nodePath.join(next, f.slice('site/'.length)));
    mkdirSync(nodePath.dirname(to), { recursive: true });
    writeFileSync(to, bytes);
  }
  // The copy's own boundary: it expects a Personal snapshot sealed by the Personal build (the tracked files say Public). The Public tree
  // is never changed; only this copy.
  const sealed = sealSnapshot(structuredClone(snapshot), SEALS.personal);
  const expectedPath = ctx.resolveWrite(nodePath.join(next, 'src/lib/expected-product.json'));
  writeFileSync(expectedPath, JSON.stringify({ product: 'personal' }) + '\n', { mode: 0o600 });
  const snapPath = ctx.resolveWrite(nodePath.join(next, SNAPSHOT_REL));
  mkdirSync(nodePath.dirname(snapPath), { recursive: true });
  writeFileSync(snapPath, JSON.stringify(sealed, null, 1) + '\n', { mode: 0o600 });
  // Installed dependencies are not part of the copy, so they are carried across the replacement instead of reinstalled every build.
  const nm = nodePath.join(final, 'node_modules');
  if (existsSync(nm)) renameSync(nm, nodePath.join(next, 'node_modules'));
  rmSync(final, { recursive: true, force: true });
  renameSync(next, final);
  const treeHash = h.digest('hex');
  writeFileSync(ctx.resolveWrite(nodePath.join(buildDir, 'workspace.json')), JSON.stringify({ product: 'personal', homeId: ctx.homeId, trackedFiles: list.length, treeHash }, null, 1) + '\n');
  return { dir: final, treeHash, files: list.length };
}
