// True when a module was started directly (node path/to/script.mjs). Shared by command-line tools so that none of them
// has to import another tool just to ask. Works with Windows drive letters and backslashes, forward slashes, a relative
// path, symlinks and a different drive-letter case. `platform` is for tests.
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

export function isEntryPoint(metaUrl, argv1, platform = process.platform) {
  if (!argv1) return false;
  const win = platform === 'win32';
  const norm = p => (win ? p.replace(/\//g, '\\').toLowerCase() : p);
  let here = fileURLToPath(metaUrl, { windows: win });
  let there = win && platform !== process.platform ? argv1 : resolve(argv1);
  try { if (platform === process.platform) { here = realpathSync(here); there = realpathSync(there); } } catch { /* a missing path cannot match */ }
  return norm(here) === norm(there);
}
