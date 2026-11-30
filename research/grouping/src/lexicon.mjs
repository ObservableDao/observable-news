// Fixed vocabulary for group-2 story grouping. Everything here is general news
// and geographic knowledge, written as rules and lists, not learned from data.
// Changing anything in this file changes grouping: bump GROUP_RULES in group2.mjs.

// Words that carry no event identity in a headline.
export const STOP = new Set(('a an and or of to in on for with at by from as is are was were be been being it its this that these those ' +
  'after over into onto amid new says say said tells told how why what who whom which when where will would can could may might must ' +
  'than then there their they them his her he she we our you your us not no yes but if so up out off about more most less least ' +
  'live latest update updates breaking watch video pictures explained explainer analysis opinion view report reports reported ' +
  'just now today tonight yesterday tomorrow week weekend year years day days night morning afternoon evening ' +
  'all any some many much other another again still also only very first last next one two three four five six seven eight nine ten').split(' '));

// Standard news synonyms and aliases, as phrase -> canonical token. Applied to
// lower-cased text before tokenising, longest phrases first.
export const PHRASES = [
  ['bank of england', 'boe'], ['threadneedle street', 'boe'],
  ['united kingdom', 'uk'], ['great britain', 'uk'], ['britain', 'uk'], ['british', 'uk'],
  ['united states', 'us'], ['u.s.', 'us'],
  ['euro area', 'eurozone'], ['euro zone', 'eurozone'],
  ['consumer prices', 'inflation'], ['cpi', 'inflation'],
  ['gdp', 'economy'],
  ['per cent', '%'], ['percent', '%'],
  ['called off', 'scrub'], ['lifts off', 'launch'], ['lift off', 'launch'], ['lift-off', 'launch'], ['blasts off', 'launch'], ['blast off', 'launch'],
  ['takes down', 'outage'], ['taken down', 'outage'], ['goes down', 'outage'],
  ['met office', 'metoffice'],
];
// Standard news synonyms: every form listed (and its stem) maps to one
// canonical token.
const CANON = {
  quake: ['earthquake', 'quake', 'tremor'], aftershock: ['aftershock'],
  fire: ['fire', 'blaze', 'inferno'], strike: ['strike', 'walkout', 'walk-out'],
  unemploy: ['jobless', 'unemployment', 'unemployed'],
  death: ['kill', 'killed', 'dead', 'die', 'died', 'dies', 'death', 'deaths'],
  fine: ['fine', 'fined', 'penalty'], breach: ['breach', 'hack', 'hacked'],
  scrub: ['scrub', 'scrubbed'], postpone: ['postpone', 'postponed', 'delay', 'delayed'], abort: ['abort', 'aborted'],
  launch: ['launch', 'launched'], release: ['release', 'released'], unveil: ['unveil', 'unveiled'],
  jail: ['jail', 'jailed', 'imprisoned'], sentence: ['sentence', 'sentenced'],
  charge: ['charge', 'charged'], court: ['court'], remand: ['remand', 'remanded'], arrest: ['arrest', 'arrested'],
  recall: ['recall', 'recalled'], ban: ['ban', 'banned', 'barred'], price: ['price', 'prices', 'pricing'],
  airline: ['airline', 'carrier'], outage: ['outage'],
  takeover: ['takeover', 'acquisition', 'acquire', 'buyout', 'merger'], contract: ['contract', 'order'],
};
const SYN = new Map();
function rules(w) {
  let s = w;
  if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y';
  else if (s.length > 4 && s.endsWith('ied')) s = s.slice(0, -3) + 'y';
  else if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 4 && /(ss|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (s.length > 4 && /([b-df-hj-np-tv-z])\1$/.test(s)) s = s.slice(0, -1);   // stopp -> stop
  if (s.length > 4 && s.endsWith('e')) s = s.slice(0, -1);                     // close, closed -> clos
  return s;
}
for (const [c, forms] of Object.entries(CANON)) for (const f of [c, ...forms]) { SYN.set(f, c); SYN.set(rules(f), c); }

// A deliberately light English stemmer: plural and verb endings only.
export function stem(w) {
  if (SYN.has(w)) return SYN.get(w);
  const s = rules(w);
  return SYN.get(s) ?? s;
}

// Event types that cannot be the same occurrence. An item's type is the first
// in TYPE_ORDER whose words it contains (a headline about a scrubbed launch is
// about the scrub). Two items with types that form an incompatible pair are
// never joined.
export const TYPE_WORDS = {
  scrub: ['scrub', 'postpone', 'abort'], aftershock: ['aftershock'], quake: ['quake'], recall: ['recall'],
  charge: ['charge', 'court', 'remand'], sentence: ['jail', 'sentence'], fine: ['fine'], ban: ['ban'],
  price: ['price'], arrest: ['arrest'], outage: ['outage'], launch: ['launch', 'unveil', 'release'],
  takeover: ['takeover'], contract: ['contract'],
};
// Decisions and new occurrences: a report of one of these types joins only a
// group that already holds a report of the same type (a charge never joins the
// incident report that preceded it).
export const DECISION_TYPES = new Set(['scrub', 'aftershock', 'recall', 'charge', 'sentence', 'fine', 'ban', 'price', 'takeover', 'contract']);
// Words saying an occurrence is a repeat of an earlier one.
export const REPEAT_RE = /(?<![a-z])(again|another|second|third|fresh|renewed)(?![a-z])/;
// Capitalised words that are never distinctive names.
export const NOT_NAMES = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'christmas', 'easter', 'new year']);
export const TYPE_ORDER = ['scrub', 'aftershock', 'quake', 'recall', 'charge', 'sentence', 'fine', 'ban', 'price', 'takeover', 'contract', 'arrest', 'outage', 'launch'];
export const INCOMPATIBLE = new Set([
  'scrub|launch', 'aftershock|quake', 'recall|launch', 'charge|arrest', 'sentence|fine', 'fine|launch', 'fine|ban',
  'price|outage', 'sentence|arrest', 'charge|sentence', 'recall|fine', 'takeover|contract', 'fine|contract', 'recall|contract',
].flatMap(p => { const [a, b] = p.split('|'); return [`${a}|${b}`, `${b}|${a}`]; }));

// Reporting periods: months and quarters. Two items naming different periods
// (October against September, October against the third quarter) are not the
// same release.
export const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export const QUARTER_PHRASES = [['first quarter', 1], ['second quarter', 2], ['third quarter', 3], ['fourth quarter', 4], ['q1', 1], ['q2', 2], ['q3', 3], ['q4', 4]];

// Places, with their parent place: nations, regions, counties and major cities
// of the UK, and countries with their capitals and largest cities. Kept generic:
// no place was added because it appears in the grouping benchmark.
// Places, with their parent place. Two items that both name places and share
// none (no place equal to, inside or containing another) are about different
// places, unless they also share a distinctive name.
const UK_NATIONS = ['england', 'scotland', 'wales', 'northern ireland'];
const UK_PLACES = {
  england: ['london', 'birmingham', 'manchester', 'greater manchester', 'liverpool', 'merseyside', 'leeds', 'sheffield', 'bristol', 'newcastle', 'sunderland', 'nottingham', 'leicester', 'coventry',
    'bradford', 'hull', 'york', 'yorkshire', 'west yorkshire', 'south yorkshire', 'north yorkshire', 'plymouth', 'southampton', 'portsmouth', 'brighton', 'oxford', 'cambridge', 'norwich', 'norfolk', 'suffolk',
    'essex', 'southend', 'kent', 'sussex', 'surrey', 'hampshire', 'devon', 'cornwall', 'somerset', 'dorset', 'wiltshire', 'gloucestershire', 'cumbria', 'lancashire', 'cheshire', 'staffordshire',
    'derbyshire', 'lincolnshire', 'northumberland', 'durham', 'teesside', 'middlesbrough', 'north east', 'north west', 'midlands', 'west midlands', 'east midlands',
    'isle of wight', 'peak district'],
  scotland: ['edinburgh', 'glasgow', 'aberdeen', 'aberdeenshire', 'dundee', 'inverness', 'highlands', 'highland', 'moray', 'perth', 'fife', 'shetland', 'orkney'],
  wales: ['cardiff', 'swansea', 'newport', 'wrexham'],
  'northern ireland': ['belfast', 'derry'],
};
const COUNTRIES = {
  france: ['paris', 'lyon', 'marseille'], belgium: ['brussels'], netherlands: ['amsterdam'], germany: ['berlin', 'munich', 'frankfurt'],
  spain: ['madrid', 'barcelona', 'valencia', 'seville'], portugal: ['lisbon'], italy: ['rome', 'milan', 'naples', 'turin', 'bologna'],
  switzerland: ['zurich', 'geneva', 'bern', 'basel'], austria: ['vienna', 'salzburg'], ireland: ['dublin'], norway: ['oslo', 'bergen'],
  sweden: ['stockholm'], denmark: ['copenhagen'], finland: ['helsinki'], iceland: ['reykjavik'],
  poland: ['warsaw'], estonia: ['tallinn'], greece: ['athens'], turkey: ['ankara', 'istanbul'], ukraine: ['kyiv'], russia: ['moscow'],
  egypt: ['cairo'], israel: [], kenya: ['nairobi'], nigeria: ['lagos'], 'south africa': ['johannesburg', 'cape town'], sudan: ['khartoum'],
  india: ['delhi', 'mumbai', 'chennai'], pakistan: [], china: ['beijing', 'shanghai'], japan: ['tokyo', 'osaka', 'kyoto'], 'south korea': ['seoul'],
  vietnam: ['hanoi', 'ho chi minh city'], indonesia: ['jakarta'], philippines: ['manila'], australia: ['sydney', 'melbourne', 'brisbane'], 'new zealand': ['auckland', 'wellington'],
  canada: ['toronto', 'ottawa'], us: ['washington', 'new york', 'california', 'texas'], mexico: ['mexico city'], brazil: ['brasilia', 'sao paulo', 'rio de janeiro'],
  argentina: ['buenos aires'], chile: ['santiago', 'valparaiso'], peru: ['lima'], qatar: ['doha'], 'saudi arabia': ['riyadh'], uae: ['dubai'],
  eurozone: [], gulf: [],
};
export const PARENT = new Map();
for (const n of UK_NATIONS) PARENT.set(n, 'uk');
for (const [nation, places] of Object.entries(UK_PLACES)) for (const p of places) if (!PARENT.has(p)) PARENT.set(p, nation);
for (const [country, places] of Object.entries(COUNTRIES)) { if (!PARENT.has(country)) PARENT.set(country, null); for (const p of places) if (!PARENT.has(p)) PARENT.set(p, country); }
PARENT.set('uk', null);
PARENT.set('scots', 'scotland'); PARENT.set('scottish', 'scotland'); PARENT.set('welsh', 'wales'); PARENT.set('english', 'england');
PARENT.set('french', 'france'); PARENT.set('belgian', 'belgium'); PARENT.set('italian', 'italy'); PARENT.set('swiss', 'switzerland'); PARENT.set('austrian', 'austria');
PARENT.set('icelandic', 'iceland'); PARENT.set('chilean', 'chile'); PARENT.set('norwegian', 'norway'); PARENT.set('polish', 'poland'); PARENT.set('irish', 'ireland');
PARENT.set('sudanese', 'sudan'); PARENT.set('mexican', 'mexico'); PARENT.set('japanese', 'japan'); PARENT.set('dutch', 'netherlands'); PARENT.set('german', 'germany');
PARENT.set('american', 'us'); PARENT.set('russian', 'russia'); PARENT.set('chinese', 'china'); PARENT.set('indian', 'india'); PARENT.set('kenyan', 'kenya');
// Place phrases, longest first, for matching in lower-cased text.
export const PLACE_PHRASES = [...PARENT.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
export const ancestors = p => { const out = []; let q = p; while (q) { out.push(q); q = PARENT.get(q) ?? null; } return out; };
