// Expected failure that cannot hide a fix (not itself a test file).
//
// The body asserts the CORRECT behaviour. While a known limitation exists the
// assertion fails and the test is reported as TODO, so the suite stays green.
// If the body ever passes, the test FAILS loudly, so the marker is removed and
// the record updated instead of a fix passing unnoticed. An error that is not
// an assertion failure (a crash, a typo) is always a real failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';

export function expectedFailure(name, why, body) {
  test(name, async t => {
    try { await body(); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw e;
      t.todo(`known failure: ${why}`);
      return;
    }
    assert.fail(`UNEXPECTED PASS: "${name}" now passes, so the limitation is fixed. Replace expectedFailure() with test() and update research/grouping/RECORD.md.`);
  });
}
