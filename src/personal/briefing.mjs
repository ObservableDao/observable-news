// P4: the rule-based personalised Daily Briefing for Observable Personal.
//
// Fixed rules, no language model, no external service, no hidden scoring. The same inputs give the same edition. It starts from the shared
// edition scoring (editionCandidates: independent coverage, freshness, single-report penalty) and changes only what the person marked.
//
//   1. Top stories first. The first TOP_FLOOR candidates by the shared score that are reported by two or more publishers are ALWAYS
//      included, whatever the preferences. Preferences cannot remove or reorder them.
//   2. Balance. Every general-news section (UK, World, Business) that has a candidate keeps at least one item, and at least half of the
//      briefing is general news, counting the top stories. "Less" lowers prominence; it never empties a general section.
//   3. Topics marked "more" come next (up to MORE_MAX items, in the shared order), then the remaining candidates by the shared score, with
//      topics marked "less" last. At most MAX_LEADS_PER_PUBLISHER items led by one source, one item per story group, CAP items in all.
//   4. Every item carries the rule that placed it. The explanation text is produced from that rule data alone (whyText), so it cannot say
//      something the rule did not do.
//
// Publisher counts here are a count of publishers that reported the story. They are not evidence that the story is independently confirmed,
// and the wording never says so (it uses the shared coverageLabel).
import { editionCandidates, QUOTAS, CAP, MIN_ITEMS, MAX_LEADS_PER_PUBLISHER } from '../site/edition.mjs';
import { coverageLabel } from '../site/wording.mjs';
import { GENERAL_LAUNCHES, groupTopics, groupLevel, levelOf } from './preferences.mjs';

export const PERSONAL_EDITION_VERSION = 'edition-1+personal-1';
export const TOP_FLOOR = 3, MORE_MAX = 5, MORE_QUOTA_BONUS = 2;
export const GENERAL_FLOOR = Math.ceil(CAP / 2);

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

// Returns an edition selector for buildSiteSnapshot: (the buildEdition arguments) -> edition.
export function personalSelector({ prefs, topics, launchNames, launchOfSection }) {
  const nameOf = id => (topics.find(t => t.id === id) || {}).name || id;
  return function selectEdition(args) {
    const { date, builtAt, consulted } = args;
    const { candidates, from, to, src, inWindow } = editionCandidates(args);
    const info = new Map(candidates.map(c => { const t = groupTopics(c.g, launchOfSection, topics); return [c, { topics: t, level: groupLevel(t, prefs) }]; }));
    const isGeneral = c => GENERAL_LAUNCHES.includes(c.launch);
    const picked = [], why = new Map(), perLaunch = {}, perPublisher = {};
    const add = (c, w) => { picked.push(c); why.set(c, w); perLaunch[c.launch] = (perLaunch[c.launch] || 0) + 1; perPublisher[c.lead.src] = (perPublisher[c.lead.src] || 0) + 1; };
    const quota = c => (QUOTAS[c.launch] || 0) + (info.get(c).level === 'more' ? MORE_QUOTA_BONUS : 0);
    const room = c => picked.length < CAP && !picked.includes(c) && (perPublisher[c.lead.src] || 0) < MAX_LEADS_PER_PUBLISHER;
    // After taking c, can the general-news share still be met from the general candidates that remain?
    const generalStillReachable = c => {
      const have = picked.filter(isGeneral).length + (isGeneral(c) ? 1 : 0), left = CAP - picked.length - 1;
      const avail = candidates.filter(x => isGeneral(x) && x !== c && !picked.includes(x)).length;
      return left >= Math.min(Math.max(0, GENERAL_FLOOR - have), avail);
    };

    // 1. top stories: by the shared score, unaffected by preferences
    for (const c of candidates.filter(x => x.owners >= 2).slice(0, TOP_FLOOR)) if (room(c)) add(c, { rule: 'top', articles: c.its.length, publishers: c.owners });
    // 2. balance: each general section with a candidate keeps one item
    for (const launch of GENERAL_LAUNCHES) {
      if (picked.some(c => c.launch === launch)) continue;
      const c = candidates.find(x => x.launch === launch && room(x));
      if (c) add(c, { rule: 'balance', launch, launchName: launchNames[launch] || launch });
    }
    // 3. topics marked more, in the shared order
    let more = 0;
    for (const c of candidates) {
      if (more >= MORE_MAX) break;
      if (info.get(c).level !== 'more' || !room(c) || !generalStillReachable(c)) continue;
      if ((perLaunch[c.launch] || 0) >= quota(c)) continue;
      const t = info.get(c).topics.find(id => levelOf(prefs, id) === 'more');
      add(c, { rule: 'topic', topic: t, topicName: nameOf(t) }); more++;
    }
    // 4. the rest by the shared score, topics marked less last
    const rest = candidates.map((c, i) => ({ c, i })).filter(x => !picked.includes(x.c)).sort((a, b) => ((info.get(a.c).level === 'less') - (info.get(b.c).level === 'less')) || (a.i - b.i)).map(x => x.c);
    for (const c of rest) {
      if (picked.length >= CAP) break;
      if (!room(c) || (perLaunch[c.launch] || 0) >= quota(c) || !generalStillReachable(c)) continue;
      const lessTopic = info.get(c).level === 'less' ? info.get(c).topics.find(id => levelOf(prefs, id) === 'less') : null;
      add(c, { rule: 'ranked', lowered: !!lessTopic, ...(lessTopic ? { topic: lessTopic, topicName: nameOf(lessTopic) } : {}) });
    }
    // Validation gate, as for the shared edition: nothing outside the window, and the lead's source permits the headline.
    const passed = picked.filter(c => c.its.every(inWindow) && src(c.lead).rights.headline.status === 'confirmed');
    // Order: top stories, then topics marked more, then the rest (balance and ranked) in the shared order.
    const bucket = c => (why.get(c).rule === 'top' ? 0 : why.get(c).rule === 'topic' ? 1 : 2);
    const order = new Map(candidates.map((c, i) => [c, i]));
    passed.sort((a, b) => (bucket(a) - bucket(b)) || (order.get(a) - order.get(b)));
    const also = candidates.filter(c => !passed.includes(c)).slice(0, 3);
    const entry = c => ({ group: c.g.id, lead: c.lead.id, launch: c.launch, owners: c.owners, alsoCovered: [...new Set(c.its.map(it => it.src).filter(s => s !== c.lead.src))] });
    return {
      date, status: passed.length === 0 ? 'none' : passed.length < MIN_ITEMS ? 'short' : 'published', builtAt, rulesVersion: PERSONAL_EDITION_VERSION,
      window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, consulted, personal: true,
      items: passed.map(c => { const w = why.get(c); return { ...entry(c), why: { ...w, text: whyText(w) } }; }), also: also.map(entry),
    };
  };
}
