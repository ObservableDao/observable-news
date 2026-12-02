// Source-configured attribution requirements (what a source's licence or guidelines ask us to show with its material).
//
// A source's register entry may carry an `attribution` block. It says, for THAT source, which credit elements are required;
// nothing here knows any publisher by name. The same code serves any source whose block validates.
//
//   publisherCredit   the publisher's name, always shown
//   author            the original author, or a designated attribution party the licensor names (never the publishing
//                     organisation, never the A4 organisation selector: a byline is a name read from its own field)
//   originalLink      a link to the original article
//   licence           the licence's name and link
//   notices           copyright and attribution notices to carry unchanged
//   modification      two labels, kept apart because they are different changes: `shortened` (shown only when the excerpt shown was
//                     actually cut) and `plainText` (shown with every excerpt: feed text is always reduced to plain text)
//   noEndorsement     the statement that no endorsement is implied
//
// A requirement that cannot be met for an item FAILS CLOSED: the item is not displayed (creditFor returns ok: false). Nothing
// is guessed, and nothing in a block grants a permission: rights stay in `rights`, evidence in `evidence`.
import { T, check } from '../content/schema.mjs';

export const ATTRIBUTION_VERSION = 1;
const AUTHOR = T.object({ required: T.bool(), party: T.oneOf('item-author', 'designated'), designated: T.text(120), onMissing: T.oneOf('omit-item') }, ['designated']);
export const ATTRIBUTION = T.object({
  version: T.literal(ATTRIBUTION_VERSION),
  basis: T.text(300),
  reviewedAt: T.date(),
  publisherCredit: T.text(120),
  originalLink: T.literal(true),
  licence: T.object({ name: T.text(80), url: T.https() }),
  author: AUTHOR,
  notices: T.array(T.text(240), { max: 5 }),
  modification: T.object({ shortened: T.text(160), plainText: T.text(160) }),
  noEndorsement: T.text(240),
});

// Problems with one source's block (an empty list when it is absent or valid). `licence` of the source, when present, must agree.
export function attributionProblems(source) {
  const a = source.attribution;
  if (a === undefined) return [];
  const errs = [];
  check(ATTRIBUTION, a, `${source.id}.attribution`, errs);
  if (errs.length) return errs;
  if (a.author.party === 'designated' && !a.author.designated) errs.push(`${source.id}.attribution.author: a designated party needs its name`);
  if (a.author.party === 'item-author' && a.author.designated) errs.push(`${source.id}.attribution.author: a designated name is not used when the item's own author is credited`);
  if (a.author.required === false && a.author.party === 'item-author') errs.push(`${source.id}.attribution.author: crediting the item's author needs required: true (an unrequired author is not displayed)`);
  if (!source.licence) errs.push(`${source.id}.attribution: the source records no licence to name`);
  else if (source.licence.url !== a.licence.url) errs.push(`${source.id}.attribution.licence.url differs from the source's licence url`);
  return errs;
}

// Whether a source's attribution requirements are met by the site as built: no block (nothing to render), or a VALID block and the
// production credit gate (credit-gate.mjs) open. Readiness and the launch gate count a source usable for display only if this holds,
// so "the recorded rights are confirmed" is never taken to mean "the credit can be shown".
export const creditRenderable = (source, creditRendering) => !source.attribution || (creditRendering === true && attributionProblems(source).length === 0);

// Whether the item record must carry its author's name: only for a source whose block asks for the item's own author.
export const needsByline = source => !!(source.attribution && source.attribution.author.required && source.attribution.author.party === 'item-author');

// What may be shown with one item, or why it may not be shown.
// `rec` is the stored item (by = the author name read from the item's own feed fields). `excerpt` is the excerpt text THIS surface shows
// (null when none): the plain-text label is part of the credit whenever an excerpt is shown, the shortening label only when it was cut.
export const wasShortened = excerpt => typeof excerpt === 'string' && /…$/.test(excerpt);
export const modifiedLabel = (a, excerpt) => (typeof excerpt === 'string' && excerpt ? [...(wasShortened(excerpt) ? [a.modification.shortened] : []), a.modification.plainText].join(' ') : null);
export function creditFor(source, rec, { excerpt = null } = {}) {
  const a = source.attribution;
  if (!a) return { ok: true, credit: null, missing: [] };
  const missing = [];
  let by = null;
  if (a.author.required) {
    if (a.author.party === 'designated') by = a.author.designated;
    else if (typeof rec.by === 'string' && rec.by.trim()) by = rec.by.trim();
    else missing.push('author');
  }
  if (!rec.url || !/^https:\/\//.test(rec.url)) missing.push('original-link');
  if (missing.length) return { ok: false, credit: null, missing };
  return { ok: true, missing: [], credit: { ...(by ? { by } : {}), ...(modifiedLabel(a, excerpt) ? { modified: modifiedLabel(a, excerpt) } : {}) } };
}

// The block as shown once on the sources page and carried at the top of the snapshot: static for the source, so it is not repeated per item.
export const attributionOf = source => (source.attribution ? { publisher: source.attribution.publisherCredit, licence: source.attribution.licence, notices: source.attribution.notices, noEndorsement: source.attribution.noEndorsement, modification: { ...source.attribution.modification }, original: true, author: source.attribution.author.party === 'designated' ? 'designated' : 'item' } : null);

// Everything one surface must show with one item, in one shape for every renderer (the M0 page renderer, the feed output, the
// tests; the Astro site reads the same elements from the snapshot). `ok: false` means the item cannot be credited as the source
// requires, so a renderer shows nothing of it. A source without an attribution block has nothing extra to show (parts: null).
// `excerpt` is the excerpt THIS surface shows (null if none): the modification labels are part of the credit only then.
export function creditView(source, rec, { excerpt = null } = {}) {
  const a = source && source.attribution;
  if (!a) return { ok: true, parts: null, missing: [] };
  const cr = creditFor(source, rec, { excerpt });
  if (!cr.ok) return { ok: false, parts: null, missing: cr.missing };
  return { ok: true, missing: [], parts: { by: cr.credit.by ?? null, publisher: a.publisherCredit, url: rec.url, licence: a.licence, notices: [...a.notices], noEndorsement: a.noEndorsement, modified: cr.credit.modified ?? null } };
}
// Plain-text form of the same elements (feed output, logs of nothing but names). Never HTML: the caller escapes for its format.
export const creditText = p => [`${p.by ? `By ${p.by}, ` : ''}${p.publisher}.`, `Original: ${p.url}`, `Licence: ${p.licence.name} (${p.licence.url}).`, ...p.notices, p.noEndorsement, ...(p.modified ? [p.modified] : [])].join(' ');
