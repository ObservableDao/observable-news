// Credit as markup or text for output that is not an Astro page (the briefing feed). Plain JavaScript so the repository's tests can
// run it. `p` has the shape the site's creditParts() returns. Every value is escaped for the markup it is placed in; nothing is
// trusted because it arrived in a feed (an author name is publisher-supplied text).
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escHtml = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
const safeUrl = u => (/^https:\/\//.test(u) ? u : '#');
/** @param {{ by: string|null, publisher: string, url: string, licence: { name: string, url: string }, notices: string[], noEndorsement: string, modified?: string|null }} p */
export function creditHtml(p) {
  return `<small>${p.by ? `By ${escHtml(p.by)}, ` : ''}${escHtml(p.publisher)}. <a href="${escHtml(safeUrl(p.url))}">Original article</a> · <a href="${escHtml(safeUrl(p.licence.url))}">${escHtml(p.licence.name)}</a>. ${escHtml(p.notices.join(' '))} ${escHtml(p.noEndorsement)}${p.modified ? ` ${escHtml(p.modified)}` : ''}</small>`;
}
