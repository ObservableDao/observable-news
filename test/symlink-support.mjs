// Symbolic links in the tests (10 December 2026). Not itself a test file.
//
// On Windows, creating a symbolic link needs the "Create symbolic links" privilege: an elevated (administrator) shell, or
// Developer Mode. An ordinary user has neither, so the assertions that need a real symbolic link cannot run there. They are
// never silently passed: each test that needs one is reported as SKIPPED with SYMLINK_REASON, and the Windows CI job, which
// has the privilege, sets OBSERVABLE_REQUIRE_SYMLINK_TESTS=1, so that there a refusal is a FAILURE, not a skip.
// Directory junctions and hard links need no privilege on Windows; the assertions about them run everywhere.
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const SYMLINK_REASON = 'symbolic-link assertions not run: this Windows account cannot create symbolic links (needs an elevated shell or Developer Mode); they run in the Windows CI job, where OBSERVABLE_REQUIRE_SYMLINK_TESTS=1 makes a refusal a failure';

// The one decision, kept pure so it can be tested: only Windows' privilege refusal, and only when not required, is a skip.
export function symlinkDecision({ platform, code, required }) {
  return platform === 'win32' && code === 'EPERM' && !required ? 'skip' : 'fail';
}

let probed = null;
// Probes once. Required (CI): never skips, so a refusal surfaces as a failure inside the test that needed the link. Otherwise
// only Windows' privilege refusal (EPERM) is a skip; any other error lets the test run and fail on it.
export function canCreateSymlinks({ platform = process.platform, required = process.env.OBSERVABLE_REQUIRE_SYMLINK_TESTS === '1' } = {}) {
  if (required) return true;
  if (probed !== null) return probed;
  const dir = mkdtempSync(join(tmpdir(), 'obs-symlink-probe-'));
  try {
    writeFileSync(join(dir, 'file'), 'x'); mkdirSync(join(dir, 'dir'));
    symlinkSync(join(dir, 'file'), join(dir, 'file-link'), 'file');
    symlinkSync(join(dir, 'dir'), join(dir, 'dir-link'), 'dir');
    probed = true;
  } catch (e) {
    probed = symlinkDecision({ platform, code: e.code, required }) !== 'skip';
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return probed;
}

// For test(name, { skip: symlinkSkip() }, fn): false where symbolic links can be made (or must be), otherwise the reason.
export const symlinkSkip = () => (canCreateSymlinks() ? false : SYMLINK_REASON);
