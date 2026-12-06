// P4: the rule-based personalised Daily Briefing for Observable Personal.
//
// Fixed rules, no language model, no external service, no hidden scoring. The same inputs give the same edition. It starts from the shared
// edition scoring (editionCandidates: independent coverage, freshness, single-report penalty) and changes only what the person marked.
//
// PRECEDENCE. Each rule yields only to the rules above it, and a rule that cannot be met is REPORTED (edition.shortfalls), never hidden and
// never met by breaking a rule above it.
//   0. Hard limits, never broken. Only stories whose lead source permits the headline to be displayed, inside the window, are ever considered.
//      At most CAP (12) items. One item per story group. At most MAX_LEADS_PER_PUBLISHER (3) items led by one publishing ORGANISATION: the
//      source's ownerGroup, the same unit the interface counts as "publishers", so several feeds of one organisation share one limit.
//   1. Top-story floor. The first TOP_FLOOR (3) stories reported by two or more publishers, by the shared score, are always included, first and in
//      that order, whatever the preferences. Fewer qualify on some days: the briefing says how many.
//   2. Section guarantee. Each general-news section (UK, World, Business) with an eligible story keeps at least one item. The guarantees are met
//      together by a small exact search, so that one organisation's last slot goes where it is needed. A section with no eligible story, or whose
//      eligible stories all come from organisations already at their limit, is reported.
//   3. General-news share. General news is at least half the briefing: GENERAL_FLOOR (6) of the 12 items, or every eligible general story if there
//      are fewer or the publisher limit stops more. Slots for it are reserved only for general stories that can actually still be added (the
//      publisher limit is applied to the reserve). The usual section quotas are lifted for the general sections only as far as this needs.
//      A story from rule 4 or 5 is taken only if it does not lower the general share that is still reachable (below GENERAL_FLOOR): the check
//      compares with what was reachable BEFORE the story, so a story cannot use up the publisher limit that general stories of the same
//      organisation needed. The guarantee search (rule 2) needs no such tie-break: which equally valid combination is chosen cannot change how
//      many general stories are reachable, because that number is, per organisation, the smaller of its general stories and its limit.
//   4. Preferences. Topics marked "more" come next (up to MORE_MAX items), then the rest by the shared score, with topics marked "less" last, in
//      what is selected and in the order shown. A narrower topic that is marked decides over its broader section (preferences.mjs groupDecision).
//      Preferences never change rules 0 to 3.
//   5. The shared score order, and the shared section quotas for everything not needed by rule 3.
//
// Every item carries the rule that placed it, and the explanation text is produced from that rule data alone (whyText), so it cannot say
// something the rule did not do. Every shortfall likewise carries its data and its wording is produced from it (shortfallText).
//
// Publisher counts here are a count of publishing organisations that reported the story. They are not evidence that the story is independently
// confirmed, and the wording never says so (it uses the shared coverageLabel).
import { editionCandidates, QUOTAS, CAP, MIN_ITEMS, MAX_LEADS_PER_PUBLISHER } from '../site/edition.mjs';
import { coverageLabel } from '../site/wording.mjs';
import { GENERAL_LAUNCHES, groupTopics, groupDecision } from './preferences.mjs';

export const PERSONAL_EDITION_VERSION = 'edition-1+personal-3';
export const TOP_FLOOR = 3, MORE_MAX = 5, MORE_QUOTA_BONUS = 2;
export const GENERAL_FLOOR = Math.ceil(CAP / 2);
const GUARANTEE_OPTIONS = 4;   // organisations tried per section when meeting the guarantees together (three sections: four is enough to resolve any clash)

// The one place explanation text is made. `w` is the rule data stored with the item.
export function whyText(w) {
  switch (w.rule) {
    case 'top': return `Top story: ${coverageLabel({ articles: w.articles, publishers: w.publishers })}`;
    case 'topic': return `In a topic you marked more: ${w.topicName}`;
    case 'balance': return `Shown so the briefing stays balanced: ${w.launchName}`;
    case 'ranked': return w.lowered ? `Included on coverage and recency, although ${w.topicName} is marked less` : 'Included on coverage and recency';
    default: throw new RangeError(`unknown rule ${w.rule}`);
  }
}

// The one place shortfall text is made. `s` is the shortfall data. States what happened and why, and promises nothing.
export function shortfallText(s) {
  const n = k => (k === 1 ? 'one' : String(k));
  switch (s.rule) {
    case 'top': return s.got === 0
      ? 'No story was reported by two or more publishers, so there are no top stories today.'
      : `Only ${n(s.got)} ${s.got === 1 ? 'story was' : 'stories were'} reported by two or more publishers, so there ${s.got === 1 ? 'is' : 'are'} fewer than ${n(s.wanted)} top stories today.`;
    case 'section': return s.reason === 'publisher-cap'
      ? `${s.launchName} has no story in this briefing: the only eligible ${s.launchName} stories come from publishers that already have ${n(MAX_LEADS_PER_PUBLISHER)} stories in it.`
      : `${s.launchName} has no story in this briefing: no eligible ${s.launchName} story was available.`;
    case 'general': return s.reason === 'publisher-cap'
      ? `General news (UK, World and Business) is ${s.got} of ${s.items} stories, fewer than half: the remaining eligible general stories come from publishers that already have ${n(MAX_LEADS_PER_PUBLISHER)} stories in it.`
      : `General news (UK, World and Business) is ${s.got} of ${s.items} stories, fewer than half: no more eligible general stories were available.`;
    default: throw new RangeError(`unknown shortfall ${s.rule}`);
  }
}

// Returns an edition selector for buildSiteSnapshot: (the buildEdition arguments) -> edition.
export function personalSelector({ prefs, topics, launchNames, launchOfSection }) {
  const nameOf = id => (topics.find(t => t.id === id) || {}).name || id;
  return function selectEdition(args) {
    const { date, builtAt, consulted } = args;
    const base = editionCandidates(args), { from, to, src, inWindow } = base;
    // 0. Only stories whose lead source permits the headline to be displayed are ever considered, so no guarantee can be "met" by a story that
    //    would then be dropped.
    const eligible = base.candidates.filter(c => c.its.every(inWindow) && src(c.lead).rights.headline.status === 'confirmed');
    const pos = new Map(eligible.map((c, i) => [c, i]));
    const orgOf = c => src(c.lead).ownerGroup;
    const info = new Map(eligible.map(c => [c, groupDecision(groupTopics(c.g, launchOfSection, topics), prefs, topics)]));
    const isGeneral = c => GENERAL_LAUNCHES.includes(c.launch);
    const generalPool = eligible.filter(isGeneral);

    const picked = [], pickedSet = new Set(), why = new Map(), perLaunch = {}, perOrg = {};
    let generalCount = 0;
    const add = (c, w) => { picked.push(c); pickedSet.add(c); why.set(c, w); perLaunch[c.launch] = (perLaunch[c.launch] || 0) + 1; perOrg[orgOf(c)] = (perOrg[orgOf(c)] || 0) + 1; if (isGeneral(c)) generalCount++; };
    const fits = c => picked.length < CAP && !pickedSet.has(c) && (perOrg[orgOf(c)] || 0) < MAX_LEADS_PER_PUBLISHER;
    const quota = c => (QUOTAS[c.launch] || 0) + (info.get(c).level === 'more' ? MORE_QUOTA_BONUS : 0);
    // A general story may exceed its section's usual quota only while the general-news share is not yet met.
    const quotaOk = c => (perLaunch[c.launch] || 0) < quota(c) || (isGeneral(c) && generalCount < GENERAL_FLOOR);
    // The most general stories the briefing can still end with if `taken` (a story, or none) is added next: those already in it, `taken` if it is
    // general news, and then, for the slots that remain, the general stories that can really be added. The publisher limit is applied per
    // organisation, counting `taken`, so a story that uses an organisation's last room reduces what is obtainable from that organisation.
    const reach = taken => {
      const byOrg = new Map();
      for (const x of generalPool) if (x !== taken && !pickedSet.has(x)) byOrg.set(orgOf(x), (byOrg.get(orgOf(x)) || 0) + 1);
      let obtainable = 0;
      for (const [o, k] of byOrg) obtainable += Math.max(0, Math.min(k, MAX_LEADS_PER_PUBLISHER - (perOrg[o] || 0) - (taken && orgOf(taken) === o ? 1 : 0)));
      return generalCount + (taken && isGeneral(taken) ? 1 : 0) + Math.min(CAP - picked.length - (taken ? 1 : 0), obtainable);
    };
    // A story may be taken only if it does not lower the general-news share that is still reachable below GENERAL_FLOOR. Comparing with what was
    // reachable BEFORE the story is what matters: counting only what is left after it would accept a story that uses up the room that general
    // stories of the same organisation needed, just because fewer than the floor remained.
    const canTake = c => reach(c) >= Math.min(GENERAL_FLOOR, reach(null));

    // 1. Top stories: by the shared score, unaffected by preferences.
    for (const c of eligible.filter(x => x.owners >= 2)) { if (picked.length >= TOP_FLOOR) break; if (fits(c)) add(c, { rule: 'top', articles: c.its.length, publishers: c.owners }); }

    // 2. Section guarantees, met together. For each general section still without an item, the best candidates from distinct organisations; then the
    //    best combination (most sections met, then the highest shared ranks) that respects every organisation's limit.
    const missing = GENERAL_LAUNCHES.filter(l => !picked.some(c => c.launch === l));
    const options = missing.map(l => { const seen = new Set(), out = []; for (const c of eligible) { if (c.launch !== l || !fits(c) || seen.has(orgOf(c))) continue; seen.add(orgOf(c)); out.push(c); if (out.length >= GUARANTEE_OPTIONS) break; } return out; });
    let best = null; const used = {};
    const walk = (i, chosen, count, rank) => {
      if (i === missing.length) { if (!best || count > best.count || (count === best.count && rank < best.rank)) best = { chosen: chosen.slice(), count, rank }; return; }
      for (const c of options[i]) {
        const o = orgOf(c); if ((perOrg[o] || 0) + (used[o] || 0) >= MAX_LEADS_PER_PUBLISHER) continue;
        used[o] = (used[o] || 0) + 1; chosen.push(c); walk(i + 1, chosen, count + 1, rank + pos.get(c)); chosen.pop(); used[o]--;
      }
      walk(i + 1, chosen, count, rank);   // this section left unmet
    };
    walk(0, [], 0, 0);
    if (best) for (const c of best.chosen) add(c, { rule: 'balance', launch: c.launch, launchName: launchNames[c.launch] || c.launch });

    // 4a. Topics marked more, in the shared order, while the general-news share stays reachable.
    let more = 0;
    for (const c of eligible) {
      if (more >= MORE_MAX) break;
      if (info.get(c).level !== 'more' || !fits(c) || !quotaOk(c) || !canTake(c)) continue;
      const t = info.get(c).topic; add(c, { rule: 'topic', topic: t, topicName: nameOf(t) }); more++;
    }
    // 4b. The rest by the shared score, topics marked less last.
    const rest = eligible.filter(c => !pickedSet.has(c)).sort((a, b) => ((info.get(a).level === 'less') - (info.get(b).level === 'less')) || (pos.get(a) - pos.get(b)));
    for (const c of rest) {
      if (picked.length >= CAP) break;
      if (!fits(c) || !quotaOk(c) || !canTake(c)) continue;
      const lowered = info.get(c).level === 'less', t = info.get(c).topic;
      add(c, { rule: 'ranked', lowered, ...(lowered ? { topic: t, topicName: nameOf(t) } : {}) });
    }

    // Order shown: top stories, topics marked more, normal stories, then topics marked less; each group in the shared order. (A story shown to
    // keep the briefing balanced is placed with the normal stories unless its own topic is marked less.)
    const bucket = c => (why.get(c).rule === 'top' ? 0 : why.get(c).rule === 'topic' ? 1 : info.get(c).level === 'less' ? 3 : 2);
    const shown = [...picked].sort((a, b) => (bucket(a) - bucket(b)) || (pos.get(a) - pos.get(b)));

    // What the rules could not deliver, from the final selection, with the reason.
    const atLimit = c => (perOrg[orgOf(c)] || 0) >= MAX_LEADS_PER_PUBLISHER;
    const shortfalls = [];
    const topGot = shown.filter(c => why.get(c).rule === 'top').length;
    if (topGot < TOP_FLOOR) shortfalls.push({ rule: 'top', wanted: TOP_FLOOR, got: topGot, reason: 'not-enough-stories' });
    for (const l of GENERAL_LAUNCHES) {
      if (shown.some(c => c.launch === l)) continue;
      const cands = eligible.filter(c => c.launch === l);
      shortfalls.push({ rule: 'section', launch: l, launchName: launchNames[l] || l, wanted: 1, got: 0, reason: cands.length && cands.every(atLimit) ? 'publisher-cap' : 'not-enough-stories' });
    }
    const half = Math.ceil(shown.length / 2);
    if (shown.length && generalCount < half) {
      const left = generalPool.filter(c => !pickedSet.has(c));
      shortfalls.push({ rule: 'general', wanted: half, got: generalCount, items: shown.length, reason: left.length ? 'publisher-cap' : 'not-enough-stories' });
    }
    const also = eligible.filter(c => !pickedSet.has(c)).slice(0, 3);
    const entry = c => ({ group: c.g.id, lead: c.lead.id, launch: c.launch, owners: c.owners, alsoCovered: [...new Set(c.its.map(it => it.src).filter(s => s !== c.lead.src))] });
    return {
      date, status: shown.length === 0 ? 'none' : shown.length < MIN_ITEMS ? 'short' : 'published', builtAt, rulesVersion: PERSONAL_EDITION_VERSION,
      window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, consulted, personal: true,
      items: shown.map(c => { const w = why.get(c); return { ...entry(c), why: { ...w, text: whyText(w) } }; }),
      shortfalls: shortfalls.map(s => ({ ...s, text: shortfallText(s) })), also: also.map(entry),
    };
  };
}
