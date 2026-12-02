// Checks that every page of the built site carries the credit its attributed sources require, beside the material it concerns.
// Pure functions over one page's HTML and the snapshot's attribution data, so the repository's tests can run them on crafted pages
// as well as check-dist.mjs running them on the real build.
//
// A page's attributed material is marked by the components (components/Credit.astro, Headline.astro and the excerpt wrappers):
//   data-attr-item="ID"      a headline of attributed item ID
//   data-attr-excerpt="ID"   an excerpt of attributed item ID
//   data-credit-item="ID"    the credit block of item ID;  data-credit-mod="ID"  the label that says how its excerpt was changed
// The checks do not trust the marks alone: every link to an attributed item's original article must have its credit on the same page.

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = s => s.replace(/&(?:amp|lt|gt|quot|#39);/g, m => ENT[m]);
const textOf = html => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).replace(/\s+([.,;:])/g, '$1');
const attrOfTag = (tag, name) => { const m = new RegExp(`\\b${name}(?:="([^"]*)")?`).exec(tag); return m ? (m[1] ?? '') : null; };

// The element that starts at `from` (an opening tag) up to its matching close, by counting tags of the same name.
function elementAt(s, from) {
  const open = /^<([a-zA-Z0-9]+)/.exec(s.slice(from, from + 40));
  if (!open) return null;
  const name = open[1], re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
  re.lastIndex = from;
  let depth = 0, m;
  while ((m = re.exec(s))) {
    if (m[1] === '/') { if (--depth === 0) return { start: from, end: re.lastIndex, html: s.slice(from, re.lastIndex), tag: s.slice(from, s.indexOf('>', from) + 1) }; }
    else if (!/\/>$/.test(m[0])) depth++;
  }
  return null;
}
const tagsWith = (s, attr) => { const out = [], re = new RegExp(`<[a-zA-Z0-9]+\\b[^>]*\\b${attr}\\b[^>]*>`, 'g'); let m; while ((m = re.exec(s))) out.push({ tag: m[0], at: m.index }); return out; };

/** @param html one page
 *  @param ctx { attribution: {srcId: block}, items: Map(id -> item) (attributed items only), groups?: Map(gid -> {items: [id]}), all?: Map(id -> item) (every item) }
 *  @returns array of problem strings */
export function checkCredit(html, ctx) {
  const errs = [];
  const blocks = new Map(), mods = new Map();
  for (const { tag, at } of tagsWith(html, 'data-credit-item')) {
    const id = attrOfTag(tag, 'data-credit-item'), el = elementAt(html, at);
    if (!el) { errs.push(`credit block of ${id} is not closed`); continue; }
    (blocks.get(id) || blocks.set(id, []).get(id)).push(el);
  }
  for (const { tag, at } of tagsWith(html, 'data-credit-mod')) {
    const id = attrOfTag(tag, 'data-credit-mod'), el = elementAt(html, at);
    if (el) (mods.get(id) || mods.set(id, []).get(id)).push(textOf(el.html));
  }
  // 1. Every block carries everything its source requires, for its item.
  for (const [id, els] of blocks) {
    const it = ctx.items.get(id), a = it && ctx.attribution[it.src];
    if (!it || !a) { errs.push(`credit block for ${id}: not an attributed item of the snapshot`); continue; }
    for (const el of els) {
      const lm = /<span\b[^>]*\bclass="credit-l"[^>]*>/.exec(el.html), lel = lm ? elementAt(el.html, lm.index) : null;
      if (!lel) { errs.push(`credit for ${id} has no credit line`); continue; }
      const text = textOf(el.html), line = textOf(lel.html), hrefs = [...el.html.matchAll(/\bhref="([^"]*)"/g)].map(m => decode(m[1]));
      const need = (cond, what) => { if (!cond) errs.push(`credit for ${id} (${it.src}) lacks ${what}`); };
      need(line.includes(a.publisher), 'the publisher');
      if (a.author === 'item') need(!!it.credit?.by && line.includes(`By ${it.credit.by}`), "the author's name");
      else need(!!it.credit?.by && line.includes(`By ${it.credit.by}`), 'the designated credit line');
      need(hrefs.includes(it.url), 'a link to the original article');
      need(hrefs.includes(a.licence.url) && line.includes(a.licence.name), "the licence's name and link");
      for (const n of a.notices) need(text.includes(n), 'a required notice');
      need(text.includes(a.noEndorsement), 'the no-endorsement statement');
      need(!/<script|\son[a-z]+=/i.test(el.html), 'markup free of script');
    }
  }
  // 2. Every marked headline or excerpt has its credit on the page, is kept out of the search index, and an excerpt has its label.
  for (const attr of ['data-attr-item', 'data-attr-excerpt']) {
    for (const { tag } of tagsWith(html, attr)) {
      const id = attrOfTag(tag, attr);
      if (!ctx.items.has(id)) errs.push(`${attr}="${id}" marks an item that is not attributed in the snapshot`);
      if (!blocks.has(id)) errs.push(`${attr}="${id}": no credit for it on this page`);
      if (!/\bdata-pagefind-ignore\b/.test(tag)) errs.push(`${attr}="${id}": not excluded from the search index`);
      if (attr === 'data-attr-excerpt') {
        const it = ctx.items.get(id), want = it?.credit?.modified;
        if (!want) errs.push(`excerpt of ${id}: the snapshot has no modification label`);
        else if (!(mods.get(id) || []).some(t => t === want)) errs.push(`excerpt of ${id}: its label that says how it was changed is missing or differs`);
      }
    }
  }
  // 3. Any link to an attributed item's original article, wherever it sits, has that item's credit on the page.
  const byUrl = new Map([...ctx.items.values()].map(it => [it.url, it]));
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
    const it = byUrl.get(decode(m[1]));
    if (it && !blocks.has(it.id)) errs.push(`a link to the original of ${it.id} (${it.src}) without its credit on the page`);
  }
  // 4. A page whose headline is attributed does not use that wording as its title.
  const title = decode((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '');
  for (const { tag, at } of tagsWith(html, 'data-attr-item')) {
    if (!/^<h1\b/.test(tag)) continue;
    const el = elementAt(html, at); if (!el) continue;
    const h = textOf(el.html);
    if (h && title.includes(h)) errs.push(`the page title repeats an attributed headline: "${h}"`);
  }
  // 5. A save button for a story carries no attributed publisher wording: its title may equal an attributed item's headline only if
  //    an unattributed item of the same story has the very same words (publishers often agree), in which case it is not that item's text.
  if (ctx.groups && ctx.all) {
    for (const { tag } of tagsWith(html, 'data-save')) {
      const gid = attrOfTag(tag, 'data-save'), g = ctx.groups.get(gid), t = attrOfTag(tag, 'data-title');
      if (!g || t === null) continue;
      const title = decode(t), members = (g.items || []).map(id => ctx.all.get(id)).filter(Boolean);
      const attributed = members.some(m => ctx.items.has(m.id) && m.title === title), shared = members.some(m => !ctx.items.has(m.id) && m.title === title);
      if (attributed && !shared) errs.push(`save button for ${gid} carries the publisher's headline of an attributed item`);
    }
  }
  return errs;
}

// Search index: what must not be in it, and a control that proves the method can see indexed text at all.
export function checkIndex(texts, { forbidden, control }) {
  const hay = texts.join('\n').toLowerCase(), errs = [];
  if (!hay.includes(control.toLowerCase())) { errs.push(`search index check cannot see indexed text (control word "${control}" not found)`); return errs; }
  for (const f of forbidden) if (hay.includes(f.toLowerCase())) errs.push(`attributed text reached the search index: "${f}"`);
  return errs;
}
