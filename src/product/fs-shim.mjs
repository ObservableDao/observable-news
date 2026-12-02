// One import point for the few filesystem and OS calls the product modules use, so each can be replaced in a test.
export { mkdirSync, writeFileSync, readFileSync, lstatSync, readdirSync } from 'node:fs';
export { tmpdir, homedir } from 'node:os';
