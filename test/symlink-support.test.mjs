// The rule for symbolic-link assertions (test/symlink-support.mjs): only Windows' privilege refusal, and only where the run does not
// require them, may turn into a reported skip. Every other refusal, and any refusal in the Windows CI job, is a failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symlinkDecision, canCreateSymlinks, symlinkSkip, SYMLINK_REASON } from './symlink-support.mjs';

test('SL-1 only an unrequired EPERM on Windows is a skip; everything else fails', () => {
  assert.equal(symlinkDecision({ platform: 'win32', code: 'EPERM', required: false }), 'skip');
  assert.equal(symlinkDecision({ platform: 'win32', code: 'EPERM', required: true }), 'fail', 'the Windows CI job requires them');
  for (const code of ['EACCES', 'ENOENT', 'EEXIST', undefined]) assert.equal(symlinkDecision({ platform: 'win32', code, required: false }), 'fail', String(code));
  for (const platform of ['linux', 'darwin']) assert.equal(symlinkDecision({ platform, code: 'EPERM', required: false }), 'fail', platform);
});

test('SL-2 a run that requires symbolic links never skips them, and a skip always carries the reason', () => {
  assert.equal(canCreateSymlinks({ required: true }), true);
  const s = symlinkSkip();
  assert.ok(s === false || s === SYMLINK_REASON);
  if (process.platform !== 'win32') assert.equal(s, false, 'off Windows, symbolic links are always tested');
  if (process.env.OBSERVABLE_REQUIRE_SYMLINK_TESTS === '1') assert.equal(s, false);
  assert.match(SYMLINK_REASON, /not run/); assert.match(SYMLINK_REASON, /OBSERVABLE_REQUIRE_SYMLINK_TESTS=1/);
});
