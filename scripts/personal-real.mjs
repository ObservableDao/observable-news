#!/usr/bin/env node
// Observable Personal: the real home's command line for the controlled first trial (see docs/product/PERSONAL-RUSI-TRIAL-RUNBOOK-WINDOWS.md).
// It adds no way round any safeguard: requests happen only through Refresh in the real session, under an approved single-use plan.
const { main } = await import('../src/personal/app/cli-real.mjs');
try { await main(process.argv.slice(2)); } catch (e) { console.error(e && e.code ? `${e.message}` : e.message); process.exitCode = 1; }
