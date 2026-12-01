// Applies each source's register rights at its own step (architecture, rights table).
// `rights` is the item's EFFECTIVE rights (source rights narrowed by any item profile): right name -> status string.
// With no item policy it is the source's own.
import { mayGroup } from './item-policy.mjs';
const confirmed = (rights, r) => rights[r] === 'confirmed';
const ownRights = s => Object.fromEntries(Object.entries(s.rights).map(([k, v]) => [k, v.status]));

export function truncateExcerpt(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '') + '…';
}

// What the pipeline may use and show for one item.
export function applyRights(item, source, rights = ownRights(source)) {
  return {
    ...item,
    display: {
      headline: confirmed(rights, 'headline') ? item.title : null,                    // renderer: not shown if null
      excerpt: confirmed(rights, 'excerpt') && item.summary ? truncateExcerpt(item.summary, source.rights.excerpt.maxChars) : null,
    },
    analyseText: confirmed(rights, 'analyse') ? `${item.title} ${item.summary}` : null, // ranking: metadata only if null
    groupText: mayGroup(rights) ? item.title : null,                                     // grouping needs fetch + analyse + group (the readiness purpose); exact URL only if null
    categories: confirmed(rights, 'analyse') ? (item.categories || []) : [],             // tagging: publisher categories need the analyse right
    sourceType: source.sourceType,
    ownerGroup: source.ownerGroup,
    sections: source.sections,
  };
}
