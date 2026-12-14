// The collection-lock tests must fail cleanly, never hang (U1 Windows acceptance, 14 December 2026). On Dream's laptop the planted lock records carried
// a time since boot of null, CL-2, CL-3 and CL-4 failed, and the test file's process then never ended: CL-2 left its loopback server listening and
// CL-4 went on polling for two decisions that would never come, so the whole `npm test` run hung (docs/product/PERSONAL-COLLECTION-LOCK-TEST-HARNESS.md).
// This runs those three tests with that same fault, in a separate test-runner process, and checks that:
//   - they fail, each because the lock itself refuses the record (the production check is unchanged and still fails closed);
//   - CL-4 says which contender ended before deciding, instead of waiting for ever;
//   - the process then ends by itself, with nothing cancelled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// How long the faulty run may take before it counts as hung. It normally ends in a few seconds; nothing in it waits on purpose.
const HUNG_AFTER_MS = 60_000;

test('CL-H1 the collection-lock tests fail cleanly with the fault seen on Windows: CL-2, CL-3 and CL-4 fail as the lock requires, and the test process ends by itself with nothing cancelled', { timeout: HUNG_AFTER_MS + 30_000 }, async t => {
  const env = { ...process.env, OBS_LOCK_TEST_FAULT: 'uptime-null' };
  delete env.NODE_TEST_CONTEXT;   // a test runner of its own, not a file reporting to this one
  const t0 = Date.now();
  const c = spawn(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=^CL-[234] ', join('test', 'personal-collection-lock.test.mjs')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', hung = false;
  c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
  const timer = setTimeout(() => { hung = true; c.kill(); }, HUNG_AFTER_MS);
  const code = await new Promise(r => c.on('close', r));
  clearTimeout(timer);
  const took = Date.now() - t0;
  assert.equal(hung, false, `the collection-lock test file did not end by itself within ${HUNG_AFTER_MS} ms; output:\n${out}`);
  assert.notEqual(code, 0, `the faulty run must fail; output:\n${out}`);
  for (const name of ['CL-2', 'CL-3', 'CL-4']) assert.match(out, new RegExp(`^not ok \\d+ - ${name} `, 'm'), `${name} must be reported as failed; output:\n${out}`);
  assert.match(out, /^# fail 3$/m, `exactly the three tests fail; output:\n${out}`);
  assert.match(out, /^# cancelled 0$/m, `nothing is cancelled; output:\n${out}`);
  assert.ok((out.match(/lock-record-not-understood/g) || []).length >= 3, `each failure is the lock refusing the record; output:\n${out}`);
  assert.match(out, /contender [AB] ended before both had decided: CollectionLockRefused: collection lock: ambiguous \(lock-record-not-understood\)/, `CL-4 names the contender that ended; output:\n${out}`);
  t.diagnostic(`faulty run ended by itself in ${took} ms`);
});
