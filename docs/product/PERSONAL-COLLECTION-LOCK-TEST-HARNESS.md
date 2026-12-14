# Collection-lock tests: Windows failure and hang (U1 Windows acceptance, 14 December 2026)

Status: draft corrective PR, for independent review. Test code only. `src/personal/app/collection-lock.mjs` is unchanged, and so is its validation of lock records: a record whose time since boot is not a finite, non-negative number is still refused as not understood.

## What Dream saw

On Windows PowerShell 5.1 with Node.js v24.13.1, at `main` `84e5b02` (tree `5d1f7b0`), `npm test` stopped making progress after CI-3. The remaining test process was running `test/personal-collection-lock.test.mjs`. After he interrupted it, the run reported 979 results (the 978 tests and a failed file-level result): 956 pass, 3 fail, 1 cancelled, 18 skipped, 1 todo. CL-2, CL-3 and CL-4 failed with `CollectionLockRefused: collection lock: ambiguous (lock-record-not-understood)`, thrown at `collection-lock.mjs` line 178, on planted records with `boot: { id: 'windows:179', uptimeMs: null }`. Running the file alone gave the same three failures, and the process hung again. CI on `windows-latest` (Node.js v24.23.0) passes the same file.

## Two separate defects

**1. The planted records.** The test helper `bootNow` read the time since boot from a child process, `node -p "require('os').uptime()"`, and converted its standard output with `Number(...)` without checking the result. Production reads `os.uptime()` directly. Measured on Node.js 22 (Linux):

| What the child process did | Value written into the record |
| --- | --- |
| Printed only the number | correct |
| Could not be started (no standard output at all) | `null` |
| Printed anything besides the number | `null` |
| Exited with an error, or timed out | `0`, which the lock accepts: silently wrong |

So on Dream's laptop, inside the test runner, the child either could not be started or printed more than the number. Which of the two it was is **not confirmed**. Outside the test runner, on the same laptop, both the child process and `os.uptime()` gave correct values (244868.296 s and 244868.312 s). One difference between the two settings is that the runner sets `NODE_TEST_CONTEXT=child-v8` for each test file, and a child started by a test inherits it. On Node.js 22 (Linux) that inherited variable does not change the child's output. The diagnostic below settles it on the laptop. Whatever the cause, the correction makes the question moot for these tests: there is no child process any more.

The same helper was also used by `plant()` in CL-6 and CL-10. Those passed with malformed records only because they never judge the planted record.

**2. The hang.** A failed assertion left resources that keep a test file's process alive. The runner does not end a file whose process is still busy, so the whole run never finished. Reproduced on Linux by forcing the old helper's value to `NaN`. That gives the same records, the same three failures at the same lines (CL-4 at test line 98, collection-lock.mjs line 178), CL-5 to CL-14 passing, and a file that never ends. What remained alive, 20 seconds after the last test, run alone:

| Test | Left alive | Why |
| --- | --- | --- |
| CL-2 | a listening TCP server | its assertion failed before `server.close()` |
| CL-4 | a 5 ms timer, for ever | both contenders were refused before deciding. The runner failed CL-4 on contender A's unhandled rejection and moved on, while the loop `while (decided.length < 2)` kept waiting |
| CL-3 | nothing in this fault | it fails before its server exists. A failure at its later assertion would have left that server open |
| CL-5, CL-9, CL-10 (latent) | the contender child processes | a failed assertion while children wait at a barrier left them running. Shown by an injected failure in CL-5: two live child processes until the 30 s test timeout cancelled the file |

## What changed (test code only)

* `bootNow` reads `os.uptime()` in the test process, as the lock does, and throws a clear fixture error if the value is not a finite, non-negative number. It never plants a malformed record by accident.
* Loopback servers (CL-2, CL-3) are created through `serve(t, …)`, which closes them, and any open connections, when the test ends, passed or failed.
* Child processes (CL-5, CL-9, CL-10) go through `reap(t, …)`, which ends any still running when the test ends.
* CL-4 takes each contender's outcome as it settles. It waits for both decisions on events instead of polling, bounded at 15 s (a decision normally takes milliseconds; one owner challenge can take up to 4 s). It fails at once, naming the contender, if one ends before both have decided, and always opens both gates and releases anything held. Its assertions are unchanged: both decisions `owner-process-gone`, A takes number 2, B is refused as busy, and A's lock is intact.
* `OBS_LOCK_TEST_FAULT=uptime-null` makes the helper plant `null` on purpose. Any other value is refused. It exists only for CL-H1.
* New `test/personal-collection-lock-cleanup.test.mjs` (CL-H1) runs CL-2, CL-3 and CL-4 with that fault in a separate test runner. It requires exactly those three to fail, each with `lock-record-not-understood` from the unchanged production check, CL-4 to name the contender that ended, nothing to be cancelled, and the process to end by itself within 60 s. Against the old test file (with the value forced to `NaN`) it fails: "did not end by itself within 60000 ms".

Nothing was skipped, no assertion was weakened, no timeout was raised, and no lock is ever cleared.

## For Dream: re-run, and the optional diagnostic

Re-run the Windows acceptance from step 1 of the U1 instructions, on the corrected commit once it is reviewed and merged (or on the PR head, if asked to). Expected, as a prediction until run: 979 tests, 0 fail, 0 cancelled.

Optional, to settle the open question above. It runs nothing from the repository and touches no Personal home. In PowerShell:

```powershell
$d = Join-Path $env:TEMP 'obs-uptime-diag'; New-Item -ItemType Directory -Force $d | Out-Null
@'
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { uptime } from 'node:os';
const run = env => { const r = spawnSync(process.execPath, ['-p', 'require("os").uptime()'], { windowsHide: true, encoding: 'utf8', env });
  return { status: r.status, signal: r.signal, error: r.error ? `${r.error.code} ${r.error.message}` : null, stdout: r.stdout === undefined ? '(none)' : JSON.stringify(r.stdout), stderr: JSON.stringify(r.stderr || '') }; };
test('uptime child process inside the test runner', () => {
  const without = { ...process.env }; delete without.NODE_TEST_CONTEXT;
  console.log(JSON.stringify({ node: process.version, direct: uptime(), NODE_TEST_CONTEXT: process.env.NODE_TEST_CONTEXT || null, NODE_OPTIONS: process.env.NODE_OPTIONS || null,
    inherited: run(process.env), withoutTestContext: run(without) }, null, 1));
});
'@ | Set-Content -Encoding utf8 (Join-Path $d 'uptime.test.mjs')
node --test --test-reporter=spec (Join-Path $d 'uptime.test.mjs')
```

Send the printed block. If `inherited` shows extra output or an error and `withoutTestContext` does not, the inherited test-runner variable is the cause.
