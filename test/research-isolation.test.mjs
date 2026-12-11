// Experimental grouping stays out of production. research/grouping/ holds group-2,
// which failed its held-out acceptance criteria. Production must never import it,
// and no option, argument or environment variable may switch it on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as collectModule from '../src/ingest/collect.mjs';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { validateRegister } from '../src/sources/register.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const rel = f => relative(root, f).split(sep).join('/');   // a repository path as a logical identifier, with / on every platform
const PRODUCTION = ['src', 'scripts', 'site/src', 'site/public', 'config', 'bench', '.github', 'proposed-workflows'];
const walk = dir => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(n => {
    if (n === 'node_modules' || n === '.astro' || n === 'dist') return [];
    const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p];
  });
};
const files = PRODUCTION.flatMap(d => walk(join(root, d))).filter(f => /\.(mjs|js|ts|astro|json|ya?ml|html|css)$/.test(f) && !f.endsWith('snapshot.json'));

test('P1 nothing in production code, scripts, site or workflows refers to research/ except the line that runs its tests', () => {
  assert.ok(files.length > 50, 'the scan covers the production tree');
  const mentions = [];
  for (const f of [...files, join(root, 'package.json')]) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => { if (/research\/|research'|research"/.test(line)) mentions.push(`${rel(f)}:${i + 1}: ${line.trim()}`); });
  }
  // Only a test command may name research/: running its tests is not importing it.
  const stray = mentions.filter(m => !/node --test .*research\/grouping\/test\/\*\.test\.mjs/.test(m));
  assert.deepEqual(stray, []);
  assert.ok(mentions.every(m => m.startsWith('.github/workflows/ci.yml') || m.startsWith('package.json')), mentions.join('\n'));
});

test('P2 production has no trace of the experimental grouper, its vocabulary or its proposed fields', () => {
  const banned = /group2|group-2|Grouper2|group-lexicon|summary-scope|GROUP_RULES|textScope|groupSummary|groupRules|OBS_GROUPING/;
  const hits = files.filter(f => banned.test(readFileSync(f, 'utf8'))).map(rel);
  assert.deepEqual(hits, []);
});

test('P3 the production register schema rejects the proposed summary-scope fields', async () => {
  const REAL = JSON.parse(readFileSync(join(root, 'config/sources.json'), 'utf8'));
  assert.deepEqual(validateRegister(REAL).errors, []);
  const proposed = structuredClone(REAL); proposed.sources[0].rights.group.textScope = 'headline-and-summary';
  assert.ok(validateRegister(proposed).errors.some(e => e.startsWith('unexpected-field')), 'a register cannot switch on summary grouping');
});

test('P4 collect() cannot be pointed at another grouper: no option, argument or environment variable does it', async () => {
  const H = 3600e3, T0 = Date.parse('2026-11-16T08:00:00Z');
  const SRC = (id, owner = id) => ({ id, name: id, homepage: `https://${id}.example/`, sourceType: 'independent-news', ownerGroup: owner, sections: ['uk'],
    feeds: [{ url: `https://${id}.example/feed.xml`, verified: true }],
    rights: Object.fromEntries(['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'].map(r => [r, { status: ['excerpt', 'images', 'embed'].includes(r) ? 'pending' : 'confirmed', basis: 'open-licence', clause: 'x' }])),
    evidence: { termsArchive: { status: 'pending' } } });
  const register = { sources: [SRC('a'), SRC('b')] };
  const titles = { a: ['Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect', 'Large fire at Leeds warehouse sends smoke across city'], b: ['Storm Ilsa: Scotland braced for 90mph gusts as amber warnings take effect', 'Scotland: Storm Ilsa disrupts rail and ferries'] };
  const rss = s => `<?xml version="1.0"?><rss version="2.0"><channel><title>${s.id}</title><link>${s.homepage}</link>${titles[s.id].map((t, i) => `<item><title>${t}</title><link>https://${s.id}.example/${i}</link><pubDate>${new Date(T0 + i * H).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
  const run = async extra => (await collect({ register, state: emptyState(), fetchSource: async s => ({ status: 200, body: Buffer.from(rss(s)) }), now: T0 + 5 * H, ...extra })).state;
  const plain = JSON.stringify(await run({}));
  for (const extra of [{ grouping: 'group-2' }, { engine: 'group-2' }, { grouper: 'group-2' }, { groupRules: 'group-2', groupParams: { windowHours: 1 } }]) {
    assert.equal(JSON.stringify(await run(extra)), plain, `collect() ignores ${JSON.stringify(extra)}`);
  }
  const saved = process.env.OBS_GROUPING;
  try {
    for (const k of ['OBS_GROUPING', 'GROUPING', 'GROUP_RULES', 'OBSERVABLE_GROUPING']) process.env[k] = 'group-2';
    assert.equal(JSON.stringify(await run({})), plain, 'no environment variable changes the grouper');
  } finally { for (const k of ['OBS_GROUPING', 'GROUPING', 'GROUP_RULES', 'OBSERVABLE_GROUPING']) delete process.env[k]; if (saved !== undefined) process.env.OBS_GROUPING = saved; }
  assert.equal(Object.keys(collectModule).some(k => /group(ing|rules)/i.test(k)), false, 'collect.mjs exports no grouping selector');
});

test('P5 research depends on production, never the reverse: research files are all under research/grouping', () => {
  const research = walk(join(root, 'research')).map(rel);
  assert.ok(research.length > 0 && research.every(f => f.startsWith('research/grouping/')), research.join(', '));
});
