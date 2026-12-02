// Full-volume synthetic world for build benchmarks: 2,000 items a day for 14
// days across the fixture publishers, 35% in multi-publisher stories. Same
// labelling rules as the preview: "Sample:" headlines, .example links, a canary
// source without display rights. Never used for the preview itself.
import { register, NOW, CANARY, bylineFor } from './world.mjs';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const WORDS = 'council budget minister vote parliament committee report energy prices inflation rates bank exports rail strike hospital waiting climate flood storm satellite launch telescope mission orbit research study vaccine trial species forest ocean election treaty border summit court ruling inquiry regulator data privacy chip startup model safety software outage network cable housing schools police water farmers harvest wages jobs growth factory steel airport runway frigate drone aircraft engine'.split(' ');
const SECS = ['World', 'UK', 'Politics', 'Economy', 'Business', 'AI', 'Technology', 'Science', 'Defence', 'Aerospace', 'Space'];

export function scaleItems({ days = 14, perDay = 2000, seed = 42 } = {}) {
  const r = rng(seed), end = Date.parse(NOW), start = end - days * 86400_000, n = days * perDay, out = [];
  // The 13 original fixture publishers, in their original order, so the benchmark workload is byte-for-byte what it was
  // before the mixed-organisation portal was added to the preview world (builds are compared across commits).
  const srcs = register.sources.filter(s => s.id !== 'sample-gov-portal');
  let story = null;
  for (let k = 0; k < n; k++) {
    const t = start + Math.floor((k / n) * (end - start));
    const s = srcs[Math.floor(r() * srcs.length)];
    let title, sec;
    if (story && r() < 0.35 && story.left-- > 0) { title = story.title; sec = story.sec; }
    else {
      title = Array.from({ length: 7 + Math.floor(r() * 5) }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' ').replace(/^./, c => c.toUpperCase()) + ` ${k}`;
      sec = SECS[Math.floor(r() * SECS.length)];
      if (r() < 0.3) story = { title, sec, left: 2 + Math.floor(r() * 6) };
    }
    out.push({ sourceId: s.id, title: s.id === 'restricted-review' ? `${CANARY} Sample: ${title}` : `Sample: ${title}`, link: `https://${s.id}.example/n/${k}`, published: new Date(t).toISOString(), category: sec, summary: `Sample excerpt: synthetic benchmark text ${k}.`, creator: bylineFor(s.id, String(k), k) });
  }
  return out;
}
