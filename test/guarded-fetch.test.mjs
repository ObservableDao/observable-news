// The shared guarded transport (src/ingest/fetcher.mjs guardedFetch), used by Public collection (createFetcher, fetchSourceWith, feed verification
// and structure tools) and by the EASA structure-inspection tool: cancellation and the time limit govern the WHOLE response, body and decompression
// included, and every stream, socket, timer and listener is released however the response ends (15 December 2026; the defect recorded on
// 11 December 2026 beside PR #63, which corrected the Personal connector the same way). Each scenario runs in its own Node process
// (test/guarded-fetch-scenarios.mjs) against a fictional host on a local TLS server; no real publisher is contacted and nothing reaches the internet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { FICTIONAL_HOST, FICTIONAL_HOSTS } from './wire-interceptor.mjs';
import { writeTestTls } from './tls-test-cert.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TLS_DIR = mkdtempSync(join(tmpdir(), 'obs-gf-tls-')), CA_FILE = writeTestTls(TLS_DIR, FICTIONAL_HOST, FICTIONAL_HOSTS.slice(1));
const scenario = name => new Promise(ok => {
  const env = { ...process.env, OBS_TEST_TLS_DIR: TLS_DIR, NODE_EXTRA_CA_CERTS: CA_FILE }; delete env.NODE_TEST_CONTEXT;
  const c = spawn(process.execPath, [join(ROOT, 'test/guarded-fetch-scenarios.mjs'), name], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
  c.on('close', code => ok({ code, out }));
});
const run = name => async () => { const r = await scenario(name); for (const l of r.out.split('\n').filter(x => x.startsWith('TIMING '))) console.log(l); assert.equal(r.code, 0, `scenario ${name} failed:\n${r.out}`); };

test('GF-1 the time limit ends a stalled body, decompression included (gzip, deflate, br, plain), through createFetcher and collect()\'s adapter; connection closed, timer released', { timeout: 120_000 }, run('GF-1'));
test('GF-2 a caller\'s cancellation while the body is read or decompressed reaches the reader at once; connection closed, listener removed', { timeout: 120_000 }, run('GF-2'));
test('GF-3 malformed compressed data ends the request and closes the connection the server keeps open; error reported at once, nothing left behind', { timeout: 120_000 }, run('GF-3'));
test('GF-4 an oversized compressed response, and a body abandoned early, close the connection and release the listener and timer', { timeout: 120_000 }, run('GF-4'));
test('GF-5 a connection dropped part-way through a compressed body ends the read at once, without waiting for the time limit', { timeout: 120_000 }, run('GF-5'));
test('GF-6 unchanged on success: every encoding decompressed exactly, everything released; unsafe destinations, other ports and an aborted signal still refused before any connection', { timeout: 120_000 }, run('GF-6'));
test('GF-7 the EASA structure-inspection tool with the production transport: a stalled compressed feed ends at its reviewed 20 s limit with stop "timeout" and no further request', { timeout: 120_000 }, run('GF-7'));
test('GF-8 (caller audit) the EASA structure-inspection tool ends a redirect response it does not read, so its connection closes at once', { timeout: 120_000 }, run('GF-8'));
