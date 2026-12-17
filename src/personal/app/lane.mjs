// The pass-through reading lane's own reading of a feed it was given (BBC News; docs/sources/PERSONAL-BBC-PASS-THROUGH-PROPOSAL.md). It reads the
// same response the run received, with the safe XML reader, and never goes through the shared normalisation (which rewrites links, drops items
// without a usable date or older than the retention window, and quarantines long text). What it does, stated exactly (review of #71, finding 2):
//   - order: the feed's own; every item with a title is shown, none is dropped, reordered or merged;
//   - link: the item's link exactly as supplied, shown only when it is an https address on the source's reviewed hosts (otherwise the title is shown
//     without a link and counted); never rewritten, never through Observable;
//   - title and description: shown as TEXT, as a browser would show the words: markup is not rendered (inline tags such as <b> or <a> are removed
//     with no gap, so no word is split or joined; block tags such as <p> or <br> become a space), entities are decoded, runs of white space become
//     one space, and the content of script and style elements (never visible text) is not shown. No word is reworded, trimmed or truncated. This is a transformation of how the text is displayed, so the
//     lane does not claim to show the feed exactly; a description whose markup carried something text cannot show (an image, a link, media or a
//     frame) is flagged so the page says that part cannot be shown here;
//   - nothing else of an item is read (no date, category, identifier or image), and item images are never loaded;
//   - the channel's own image (feed branding): only its address is read, in memory, so the page can show it as supplied when Dream has reviewed
//     that exact address (scope.laneBranding; never a host or domain). Any other address, or one that cannot be read, withholds the lane's stories.
// `facts` are structure counts and flags only, never a value: they let the single-use trial show, before any standing approval, whether the feed
// embeds branding (a channel image) or item images, and how much was flagged. They go into the content-free run record.
import { parseXml, local, child, childrenNamed, textOf } from '../../ingest/xml.mjs';
import { htmlToText } from '../../ingest/feed.mjs';

const LOST = /<\s*(img|picture|video|audio|iframe|object|embed|svg|source|a)\b/i;   // markup whose meaning text cannot carry
const MARKUP = /<\s*[a-z!/]/i;
const IMAGE_ITEM_CHILDREN = new Set(['thumbnail', 'content', 'enclosure', 'image']);   // media:thumbnail, media:content, enclosure, image
const INLINE = /<\/?(a|abbr|b|bdi|bdo|cite|code|data|dfn|em|font|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var)\b[^>]*>/gi;
const asText = s => htmlToText(String(s).replace(INLINE, ''));
const hostsOf = source => new Set(((source.scope && source.scope.linkHosts) || []).map(h => String(h).toLowerCase()));

export function readLane(body, source) {
  const root = parseXml(typeof body === 'string' ? body : Buffer.from(body).toString('utf8'));
  const atom = local(root.name) === 'feed', channel = atom ? root : child(root, 'channel');
  const facts = { items: 0, shown: 0, unlinked: 0, markupTitles: 0, markupDescriptions: 0, partialDescriptions: 0, channelImage: false, itemImages: 0 };
  if (!channel) return { items: [], facts, channelImage: null };
  const imgs = channel.children.filter(c => ['image', 'logo', 'icon', 'thumbnail'].includes(local(c.name)));
  facts.channelImage = imgs.length > 0;
  // One RSS <image><url> (or Atom <logo>) is an address that can be compared; anything else present is branding that cannot be matched.
  const one = imgs.length === 1 ? imgs[0] : null, addr = one ? String(local(one.name) === 'image' ? textOf(child(one, 'url')) : textOf(one)).trim() : '';
  const channelImage = facts.channelImage ? { url: addr || null } : null;
  const hosts = hostsOf(source), items = [];
  for (const n of childrenNamed(channel, atom ? 'entry' : 'item')) {
    facts.items++;
    if (n.children.some(c => IMAGE_ITEM_CHILDREN.has(local(c.name)))) facts.itemImages++;
    const rawTitle = textOf(child(n, 'title')), title = asText(rawTitle);
    if (!title) continue;
    const rawDesc = textOf(child(n, atom ? 'summary' : 'description')), description = asText(rawDesc);
    let link = atom ? ((childrenNamed(n, 'link').find(l => !l.attrs.rel || l.attrs.rel === 'alternate') || {}).attrs || {}).href || '' : textOf(child(n, 'link'));
    link = String(link || '').trim();
    let url = null; try { const u = new URL(link); if (u.protocol === 'https:' && !u.username && !u.password && hosts.has(u.hostname.toLowerCase())) url = link; } catch { /* not shown as a link */ }
    if (!url) facts.unlinked++;
    if (MARKUP.test(rawTitle)) facts.markupTitles++;
    if (MARKUP.test(rawDesc)) facts.markupDescriptions++;
    const partial = LOST.test(rawDesc); if (partial) facts.partialDescriptions++;
    items.push({ title, description, url, partial });
    facts.shown++;
  }
  return { items, facts, channelImage };
}

// The structure facts as kept in a run record: exactly these keys, numbers and booleans only.
export const LANE_FACT_KEYS = ['items', 'shown', 'unlinked', 'markupTitles', 'markupDescriptions', 'partialDescriptions', 'channelImage', 'itemImages'];
export const laneFactsOk = f => !!f && typeof f === 'object' && Object.keys(f).sort().join() === [...LANE_FACT_KEYS].sort().join()
  && LANE_FACT_KEYS.every(k => (k === 'channelImage' ? typeof f[k] === 'boolean' : Number.isInteger(f[k]) && f[k] >= 0));
// What still needs Dream's decision before a standing approval: embedded branding or item images (not shown), or descriptions that lose content.
// Dream's recorded decision (scope.laneBranding) resolves the channel image (shown from one reviewed address) and item images (not loaded).
export const laneUnresolved = (f, branding = null) => (!laneFactsOk(f) ? ['the trial recorded no structure for this lane'] : [
  ...(f.channelImage && !(branding && branding.channelImage) ? ['the feed embeds a channel image (possible branding), which the lane does not show'] : []),
  ...(f.itemImages && !(branding && branding.itemImages) ? [`${f.itemImages} item(s) carry images, which the lane does not load`] : []),
  ...(f.partialDescriptions ? [`${f.partialDescriptions} description(s) carry content that text cannot show`] : []),
]);

// Whether the lane may be shown, against Dream's reviewed branding: 'none' (the feed embeds no channel image), 'shown' (it names exactly the reviewed
// address), or 'withheld' (it names another address, several images or none readable: showing the stories without it could remove branding).
export function laneBrandingState(channelImage, branding) {
  if (!channelImage) return { state: 'none' };
  const pin = branding && branding.channelImage && branding.channelImage.url;
  return pin && channelImage.url === pin ? { state: 'shown', url: pin } : { state: 'withheld' };
}
