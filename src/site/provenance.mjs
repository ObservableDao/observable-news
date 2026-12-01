// Provenance of a built artifact: which exact source tree produced it. Pure: the caller supplies the environment, the git
// object ids and the manifest, so the record can be tested without a repository. Read-only metadata; no secret is read.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const PROVENANCE_SCHEMA = 'observable-artifact-provenance/1';
const HEX40 = /^[0-9a-f]{40}$/;

// A sorted "<sha256>  <path>" manifest of every file under dir (the same layout `sha256sum` prints), and its own digest.
export function distManifest(dir) {
  const files = [];
  const walk = d => { for (const f of readdirSync(d).sort()) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(dir);
  const lines = files.map(p => `${createHash('sha256').update(readFileSync(p)).digest('hex')}  ./${relative(dir, p).split('\\').join('/')}`).sort((a, b) => (a.slice(66) < b.slice(66) ? -1 : 1));
  const text = lines.join('\n') + '\n';
  return { text, files: lines.length, sha256: createHash('sha256').update(text).digest('hex') };
}

export function provenanceRecord({ env, treeSha, manifest }) {
  const e = env || {};
  const sha = e.GITHUB_SHA || null;
  if (!HEX40.test(sha || '')) throw new Error('GITHUB_SHA is missing or not a full commit id');
  if (!HEX40.test(treeSha || '')) throw new Error('the tree id of the tested commit is missing');
  const isPr = e.GITHUB_EVENT_NAME === 'pull_request';
  const rec = {
    schema: PROVENANCE_SCHEMA,
    repository: e.GITHUB_REPOSITORY || null,
    workflow: e.GITHUB_WORKFLOW || null,
    event: e.GITHUB_EVENT_NAME || null,
    runId: e.GITHUB_RUN_ID || null, runAttempt: e.GITHUB_RUN_ATTEMPT || null,
    ref: e.GITHUB_REF || null,
    testedCommit: sha,
    testedTree: treeSha,
    dist: { files: manifest.files, manifestSha256: manifest.sha256 },
  };
  if (isPr) {
    // For a pull request GitHub checks out a TEMPORARY merge of the head into the base. That commit is not the final merge
    // commit (it does not exist on any branch). The tree id is what identifies the tested source: after the merge, the final
    // merge commit has this same tree provided the base branch has not moved in between.
    rec.pullRequest = { number: Number(e.PR_NUMBER) || null, headCommit: e.PR_HEAD_SHA || null, baseCommit: e.PR_BASE_SHA || null };
    rec.note = 'testedCommit is the temporary merge commit GitHub builds for a pull request; it is not the final merge commit. Compare testedTree with the tree of the final merge commit.';
  } else {
    rec.note = 'testedCommit is the commit that was checked out and built.';
  }
  return rec;
}
