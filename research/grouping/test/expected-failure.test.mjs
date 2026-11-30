// The expected-failure helper must (1) report a failing assertion as TODO without failing
// the suite, (2) FAIL when the body unexpectedly passes, and (3) not swallow real errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const helper = new URL('./expected-failure.mjs', import.meta.url).href;
function runBody(body) {
  const dir = mkdtempSync(join(tmpdir(), 'xfail-'));
  try {
    const file = join(dir, 'case.test.mjs');
    writeFileSync(file, `import assert from 'node:assert/strict';\nimport { expectedFailure } from ${JSON.stringify(helper)};\nexpectedFailure('case', 'known', () => { ${body} });\n`);
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;   // a nested run must not think it is inside this one
    const r = spawnSync(process.execPath, ['--test', file], { encoding: 'utf8', env });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('X1 a failing assertion is a TODO, not a failure', () => {
  const r = runBody("assert.equal(1, 2);");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /# TODO known failure: known/);
});
test('X2 an unexpected pass fails loudly and says what to do', () => {
  const r = runBody("assert.equal(1, 1);");
  assert.notEqual(r.code, 0, 'the suite must fail when an expected failure starts to pass');
  assert.match(r.out, /UNEXPECTED PASS/);
});
test('X3 an error that is not an assertion failure is a real failure', () => {
  const r = runBody("null.boom;");
  assert.notEqual(r.code, 0);
  assert.doesNotMatch(r.out, /# TODO/);
});
