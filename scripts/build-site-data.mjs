// Builds the snapshot the Astro site renders.
//   node scripts/build-site-data.mjs            synthetic fixtures (the only mode in M1)
// The fixture world is run through the real pipeline: recorded RSS feeds are
// parsed, validated, rights-checked and grouped by collect(), then the snapshot
// builder ranks, sections and assembles editions, and the validator checks it.
// Output: site/src/data/snapshot.json and site/public/media/fixtures/*.webp.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collect, emptyState } from '../src/ingest/collect.mjs';
import { buildPublicSnapshot } from '../src/product/public-build.mjs';
import { sealSnapshot } from '../site/src/lib/boundary.mjs';
import { validateSnapshot } from '../src/site/validate.mjs';
import { loadItemPolicy } from '../src/ingest/item-policy.mjs';
import { loadSignals } from '../src/ingest/revisions.mjs';
import { createProductContext } from '../src/product/context.mjs';
import { loadPublicJson, loadPublicModule } from '../src/product/intake.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// This script builds the PUBLIC product. Its inputs are the allow-listed fictional fixtures and config (config/public-input-manifest.json),
// and the state its own collector made from them; the shared builder is reached only through buildPublicSnapshot.
const ctx = createProductContext({ product: 'public' });
const W = await loadPublicModule(ctx, { path: join(root, 'fixtures/site/world.mjs'), kind: 'fixture-world' });
const now = Date.parse(W.NOW);

export async function fixtureSnapshot({ scale = !!process.env.OBS_SCALE } = {}) {
  const register = W.register;
  const sources = new Map(register.sources.map(s => [s.id, s]));
  // The fictional item policy for the fictional mixed-organisation portal; it never touches real configuration.
  const itemPolicy = loadItemPolicy(loadPublicJson(ctx, { path: join(root, 'fixtures/site/item-policy.json'), kind: 'fixture-policy', route: 'fixture' }), register);
  // Fictional, reviewed-style mapping of one fictional publisher's own correction marking (A3). Real config has none.
  const signals = loadSignals(W.correctionSignals);
  // Recorded responses: each feed lists its items newest first, as publishers do. The benchmark-volume build is one run. The
  // preview build is a short series of runs (A3): the same feeds recorded at STAGES moments ending at NOW, so a few fictional
  // headlines change over time and the pipeline's own revision handling produces what the story pages show.
  const stageCount = scale ? 1 : W.STAGES;
  let state = emptyState(), stats = null;
  for (let k = 0; k < stageCount; k++) {
    const feedItems = scale ? (await loadPublicModule(ctx, { path: join(root, 'fixtures/site/scale.mjs'), kind: 'fixture-scale' })).scaleItems() : W.feedItemsAt(k);
    const bySource = new Map();
    for (const it of feedItems) { const l = bySource.get(it.sourceId) || []; l.push(it); bySource.set(it.sourceId, l); }
    const fetchSource = async s => ({ status: 200, body: Buffer.from(W.rssFor(s, (bySource.get(s.id) || []).sort((a, b) => a.published < b.published ? 1 : -1))), etag: `"${s.id}-${k}"` });
    const at = now - (stageCount - 1 - k) * W.STAGE_MINUTES * 60_000;
    const r = await collect({ register, state, fetchSource, now: at, itemPolicy, signals });
    state = r.state; if (k === 0) stats = r.stats;   // the first run is the one that admits items: its counts are the collection's
  }
  // Images: generated sample illustrations, attached to the reporting source named in the story table.
  const storyByUrl = new Map(W.feedItems().map(i => [i.link, i]));
  const imageFor = (it, s) => {
    const f = storyByUrl.get(it.url); if (!f) return null;
    const st = W.stories.find(x => x.key === f.story);
    if (!st || st.image !== s.id || !W.images[st.key]) return null;
    const im = W.images[st.key];
    return { src: `/media/fixtures/${im.file}-800.webp`, srcset: `/media/fixtures/${im.file}-800.webp 800w, /media/fixtures/${im.file}-1600.webp 1600w`, ratio: im.ratio, alt: im.alt, credit: 'Sample illustration (computer-generated)', licence: W.imageLicence };
  };
  const taxonomy = loadPublicJson(ctx, { path: join(root, 'config/taxonomy.json'), kind: 'taxonomy', route: 'config' });
  const library = loadPublicJson(ctx, { path: join(root, 'fixtures/site/library.json'), kind: 'fixture-library', route: 'fixture' });
  const dates = scale ? Array.from({ length: 14 }, (_, i) => new Date(now - (13 - i) * 86400_000).toISOString().slice(0, 10)) : ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25'];
  // The synthetic preview renders the credit of its fictional attributed sources: the site checks (check-dist, browser checks) verify
  // every surface in this build, which is the evidence the production gate (config/credit-rendering.json) is later opened on.
  const snap = buildPublicSnapshot(ctx, { register, state, taxonomy, library, imageFor, now, synthetic: true, editionDates: dates, itemPolicy, signals, creditRendering: true });
  if (scale) snap.notice += ' Benchmark volume.';
  snap.collection = { at: W.NOW, stats };
  snap.buildId = createHash('sha256').update(JSON.stringify(snap)).digest('hex').slice(0, 12);
  void sources;
  return snap;
}

// Fictional-fixture layout variants, used only to build and photograph the homepage on thin days (the browser checks for the
// homepage layout). They remove material from the FICTIONAL snapshot before it is validated and sealed; they add nothing, relax no
// rule and read no real data. With OBS_HOME_VARIANT unset the build is exactly the default one.
export const HOME_VARIANTS = ['no-imagery', 'no-bigger-picture', 'sparse'];
export function applyHomeVariant(snap, variant) {
  if (!variant) return snap;
  if (!HOME_VARIANTS.includes(variant)) throw new Error(`unknown OBS_HOME_VARIANT "${variant}" (known: ${HOME_VARIANTS.join(', ')})`);
  if (variant === 'no-imagery' || variant === 'sparse') for (const i of snap.items) delete i.img;
  if (variant === 'no-bigger-picture' || variant === 'sparse') for (const g of snap.groups) delete g.biggerPicture;
  if (variant === 'sparse') {
    snap.home = { lead: null, top: snap.home.top.slice(0, 2), justIn: null };   // no lead, two ranked stories, no "just in"
    snap.editions = [];                                                        // no briefing edition
  }
  snap.notice = `${snap.notice || ''} Layout variant: ${variant}.`.trim();
  return snap;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const snap = applyHomeVariant(await fixtureSnapshot(), process.env.OBS_HOME_VARIANT || '');
  const errs = validateSnapshot(snap);
  if (errs.length) { console.error(`snapshot rejected:\n  ${errs.join('\n  ')}`); process.exit(1); }
  sealSnapshot(snap, 'observable-public-build');   // the site refuses a snapshot that is not sealed by the build for its product (site/src/lib/boundary.mjs)
  const out = join(root, 'site/src/data/snapshot.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(snap, null, 1) + '\n');
  const media = join(root, 'site/public/media/fixtures');
  if (existsSync(media)) rmSync(media, { recursive: true });
  mkdirSync(media, { recursive: true });
  const srcDir = join(root, 'fixtures/site/images');
  for (const f of readdirSync(srcDir).filter(f => f.endsWith('.webp'))) copyFileSync(join(srcDir, f), join(media, f));
  console.log(`snapshot ${snap.buildId}: ${snap.counts.items} items, ${snap.counts.groups} groups (${snap.counts.pages} with pages), ${snap.editions.length} editions, ${snap.counts.hidden.noHeadlineRight} items hidden for rights`);
}
