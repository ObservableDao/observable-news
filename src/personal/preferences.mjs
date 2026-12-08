// P4: bounded topic preferences for Observable Personal.
//
// A person may mark a topic as "more", "normal" or "less". That is all: three fixed levels, a fixed list of topics taken from the reviewed
// taxonomy (the launch sections, plus any reviewed tag flagged `"topic": true`, today nuclear energy). There is no free text, no learned
// profile and no hidden weight. What is stored is topic ids and levels, nothing else: no publisher wording, no headline, no history.
export const LEVELS = ['more', 'normal', 'less'];
// Sections that make up general news. Personalisation can never drop them below the balance floor (briefing.mjs).
export const GENERAL_LAUNCHES = ['uk', 'world', 'business'];

// The topics a person can mark, from the reviewed taxonomy: [{ id, name, kind: 'section' | 'tag', general }]
export function topicsOf(taxonomy) {
  const sections = Object.entries(taxonomy.launchSections || {}).map(([id, name]) => ({ id, name, kind: 'section', general: GENERAL_LAUNCHES.includes(id) }));
  const tags = (taxonomy.tags || []).filter(t => t.topic === true).map(t => ({ id: t.id, name: t.label, kind: 'tag', general: false }));
  return [...sections, ...tags];
}

export const emptyPreferences = () => ({ topics: {} });

// Read what is stored, leniently: a topic that is no longer in the taxonomy, or any value that is not a level, is simply dropped. "normal" is
// the absence of a mark, so it is never stored.
export function cleanPreferences(raw, topics) {
  const ids = new Set(topics.map(t => t.id)), out = {};
  const src = raw && typeof raw === 'object' && raw.topics && typeof raw.topics === 'object' && !Array.isArray(raw.topics) ? raw.topics : {};
  for (const id of Object.keys(src).sort()) if (ids.has(id) && (src[id] === 'more' || src[id] === 'less')) out[id] = src[id];
  return { topics: out };
}

// Set one topic's level. Strict (this is what the person's request is checked with): an unknown topic or level is refused.
export function setLevel(prefs, topics, id, level) {
  if (typeof id !== 'string' || !topics.some(t => t.id === id) || !LEVELS.includes(level)) { const e = new Error('not a topic or level'); e.code = 'bad-preference'; throw e; }
  const next = { ...cleanPreferences(prefs, topics).topics };
  if (level === 'normal') delete next[id]; else next[id] = level;
  return cleanPreferences({ topics: next }, topics);
}

export const levelOf = (prefs, id) => (prefs && prefs.topics && prefs.topics[id]) || 'normal';

// The topics one story group belongs to: the launch section its section belongs to, plus any topic tag it carries.
export function groupTopics(group, launchOfSection, topics) {
  const ids = new Set(topics.map(t => t.id)), out = [];
  const launch = group.section ? launchOfSection(group.section) : null;
  if (launch && ids.has(launch)) out.push(launch);
  for (const t of group.tags || []) if (ids.has(t) && !out.includes(t)) out.push(t);
  return out;
}

// The level a story takes from the topics it belongs to, and the topic that decided it. A NARROWER topic (a reviewed tag, today nuclear energy)
// that is marked decides over the BROADER one (the launch section), in either direction: with Science & Space marked less and nuclear energy
// marked more, a nuclear-power story is "more"; with Science & Space more and nuclear energy less, it is "less". Within one tier, more wins over
// less (a person who asked for more of something is not shown it later because they also asked for less of something it overlaps with).
// A topic left at normal is not a mark, so it leaves the broader section in charge. A story without the narrower topic is not affected by it.
export function groupDecision(topicIds, prefs, topics) {
  const kind = id => (topics.find(t => t.id === id) || {}).kind;
  for (const tier of ['tag', 'section']) {
    const marked = topicIds.filter(id => kind(id) === tier && levelOf(prefs, id) !== 'normal');
    const more = marked.find(id => levelOf(prefs, id) === 'more'); if (more) return { level: 'more', topic: more };
    const less = marked.find(id => levelOf(prefs, id) === 'less'); if (less) return { level: 'less', topic: less };
  }
  return { level: 'normal', topic: null };
}
export const groupLevel = (topicIds, prefs, topics) => groupDecision(topicIds, prefs, topics).level;
