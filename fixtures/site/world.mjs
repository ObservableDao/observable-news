// Deterministic SYNTHETIC news world for the M1 site preview.
//
// Everything here is invented: the publishers are fictional, every headline
// starts with "Sample:", every link points at the reserved .example domain,
// and excerpts say they are samples. It exists so the real ingestion pipeline
// (parse, validate, rights, group) and the site can be exercised end to end
// without showing anyone's real reporting. One source deliberately lacks
// headline rights; its items carry the canary marker and must never appear
// on any page.
export const NOW = '2026-11-25T14:36:00.000Z';   // Wednesday 25 November 2026, 14:36 GMT (the R4 sample time)
export const CANARY = 'CANARY-NO-DISPLAY-RIGHTS';
// Marks items of the mixed-organisation portal that the item policy excludes. It must never appear on any page.
export const ITEM_CANARY = 'CANARY-ITEM-EXCLUDED';

const C = (ok, extra = {}) => ok ? { status: 'confirmed', basis: 'synthetic fixture', clause: 'synthetic', ...extra } : { status: 'pending', basis: 'none', clause: 'synthetic' };
export function makeSource(id, name, { type = 'independent-news', label, owner = id, sections, excerpt = false, images = false, headline = true, history = false, attribution = null }) {
  return {
    id, name, ownerGroup: owner, sourceType: type, typeLabel: label, sections,
    homepage: `https://${id}.example/`, termsUrl: `https://${id}.example/terms`, licence: attribution ? { id: attribution.licence.name.replace(/[^A-Za-z0-9.]+/g, '-'), url: attribution.licence.url } : null,
    feeds: [{ url: `https://${id}.example/feed.xml`, verified: true }],
    rights: { fetch: C(true), analyse: C(true), group: C(true), headline: C(headline), excerpt: C(excerpt, { maxChars: 240 }), images: C(images), embed: C(false), ...(history ? { 'headline-history': C(true) } : {}) },
    conditions: [], evidence: { termsArchive: { status: 'synthetic' }, writtenPermission: { status: 'synthetic' } },
    summary: 'Fictional publisher for the synthetic preview.', reviewedBy: 'fixture', reviewedAt: '2026-11-25', nextReviewAt: '2027-05-25',
    ...(attribution ? { attribution } : {}),
  };
}


// Fictional attribution requirements with realistic shapes (the licences are invented; no real publisher's terms are reproduced).
// Open Ledger asks for the original author, the publisher, a link back, the licence, a notice and a change label.
// Fictional Space Agency names one designated credit line instead of an item author, and asks for a notice and a non-endorsement line.
export const ATTRIBUTION_LEDGER = {
  version: 1, basis: 'Fictional licence terms for the synthetic preview. Not a real licence.', reviewedAt: '2026-12-02',
  publisherCredit: 'Open Ledger', originalLink: true,
  licence: { name: 'Fictional Attribution Licence 2.0', url: 'https://licences.example/fal/2.0/' },
  author: { required: true, party: 'item-author', onMissing: 'omit-item' },
  notices: ['Open Ledger (a fictional publisher) shares its reporting under FAL 2.0 unless a piece says otherwise.'],
  modification: { shortened: 'Shortened by Observable.', plainText: 'Reduced to plain text by Observable: the original formatting, links and images are not shown.' },
  noEndorsement: 'Observable is not endorsed by, or connected with, Open Ledger or its authors.',
};
export const ATTRIBUTION_AGENCY = {
  version: 1, basis: 'Fictional re-use guidelines for the synthetic preview. Not a real agency policy.', reviewedAt: '2026-12-02',
  publisherCredit: 'Fictional Space Agency', originalLink: true,
  licence: { name: 'Fictional Open Data Licence 1.0', url: 'https://licences.example/fodl/1.0/' },
  author: { required: true, party: 'designated', designated: 'Fictional Space Agency Media Office', onMissing: 'omit-item' },
  notices: ['Contains information from the Fictional Space Agency, licensed under FODL 1.0.'],
  modification: { shortened: 'Shortened by Observable.', plainText: 'Reduced to plain text by Observable: the original formatting, links and images are not shown.' },
  noEndorsement: 'Observable is not endorsed by the Fictional Space Agency.',
};

export const register = {
  _comment: 'SYNTHETIC fixture register for the M1 preview. Fictional publishers only.',
  version: 1, synthetic: true,
  sections: ['uk', 'world', 'science-space', 'technology-ai', 'business'],
  sources: [
    makeSource('example-wire', 'Example Wire', { label: 'News agency', sections: ['uk', 'world'], history: true }),
    makeSource('demo-dispatch', 'Demo Dispatch', { label: 'National daily', sections: ['uk', 'world', 'business'], history: true }),
    makeSource('specimen-times', 'Specimen Times', { label: 'National daily', owner: 'sample-media-group', sections: ['uk', 'world', 'business'] }),
    makeSource('placeholder-post', 'Placeholder Post', { label: 'National daily', owner: 'sample-media-group', sections: ['uk', 'business', 'technology-ai'] }),
    makeSource('sample-gazette', 'Sample Gazette', { label: 'Regional daily', sections: ['uk', 'science-space'] }),
    makeSource('prototype-press', 'Prototype Press', { label: 'Science magazine', sections: ['science-space', 'technology-ai'], excerpt: true, images: true }),
    makeSource('model-monitor', 'Model Monitor', { label: 'Trade press', sections: ['business', 'technology-ai'] }),
    makeSource('trial-tribune', 'Trial Tribune', { label: 'National daily', sections: ['uk', 'world', 'business'] }),
    makeSource('open-ledger', 'Open Ledger', { label: 'Non-profit newsroom', sections: ['world', 'science-space', 'technology-ai', 'business'], excerpt: true, images: true, attribution: ATTRIBUTION_LEDGER }),
    makeSource('dept-sample-affairs', 'Department for Sample Affairs', { type: 'government', label: 'Government department', sections: ['uk', 'business', 'technology-ai'], excerpt: true }),
    makeSource('fictional-space-agency', 'Fictional Space Agency', { type: 'institution', label: 'Space agency', sections: ['science-space'], excerpt: true, images: true, attribution: ATTRIBUTION_AGENCY }),
    makeSource('office-sample-statistics', 'Office for Sample Statistics', { type: 'government', label: 'Statistics office', sections: ['business', 'uk'], excerpt: true }),
    makeSource('restricted-review', 'Restricted Review', { label: 'Weekly magazine', sections: ['uk', 'world'], headline: false }),
    // A fictional government portal whose feed mixes publishing organisations (the shape of a real aggregated feed). Its
    // source-level rights are broad; WHICH items may be used is decided per item by fixtures/site/item-policy.json.
    makeSource('sample-gov-portal', 'Sample Government Portal', { type: 'government', label: 'Government portal', sections: ['uk', 'business'] }),
  ],
};

// Story table. Each story is reported by one or more publishers; `alt` is the
// wording used by publishers marked with "~" (it differs only in ways the
// grouping treats as the same story: articles, stop words, punctuation).
// at: 'DD HH:MM' in November 2026, GMT. Publishers: [sourceId, minutes after first report].
const S = (key, sec, at, h, pubs, more = {}) => ({ key, sec, at, h, pubs, ...more });
export const stories = [
  // ---- Wednesday 25 November (today)
  S('lead', 'Space', '25 09:12', 'The deep-space observatory built to warn of solar storms is ready for launch',
    [['example-wire', 0], ['demo-dispatch', 28, '~'], ['restricted-review', 41], ['fictional-space-agency', 53, '~'], ['prototype-press', 95], ['sample-gazette', 120, '~'], ['specimen-times', 148, '~'], ['placeholder-post', 170], ['trial-tribune', 198, '~'], ['open-ledger', 243]],
    { alt: 'Deep-space observatory, built to warn of solar storms, is ready for launch', ex: 'The observatory was moved to the launch pad overnight. A readiness review is set for Friday; if it passes, the launch window opens next week.', image: 'fictional-space-agency' }),
  S('obsrev', 'Space', '25 14:22', 'Observatory launch-readiness review set for Friday', [['demo-dispatch', 0], ['fictional-space-agency', 3], ['example-wire', 6, '~']], { alt: 'Observatory launch readiness review is set for Friday', ex: 'Engineers will sign off the observatory before the launch window opens next week.' }),
  S('crew', 'Space', '25 14:33', 'Space agency confirms the crew for a spring mission', [['prototype-press', 0], ['fictional-space-agency', 1]], { ex: 'The four-person crew includes the agency’s first flight engineer.' }),
  S('minutes', 'Economy', '25 14:35', 'Central bank minutes show a split over the next rate move', [['specimen-times', 0], ['example-wire', 0, '~'], ['open-ledger', 1]], { alt: 'Central bank minutes show split over next rate move', ex: 'Members disagreed on how quickly prices are settling, the minutes show.' }),
  S('wind', 'UK', '25 14:34', 'Amber wind warning issued for the north-west', [['example-wire', 0], ['dept-sample-affairs', 1]], { ex: 'Gusts are expected along exposed coasts from this evening, with travel disruption likely.' }),
  S('rail', 'UK', '25 14:31', 'Rail operators publish winter timetable changes', [['example-wire', 0], ['dept-sample-affairs', 2, '~']], { alt: 'Rail operators publish their winter timetable changes', ex: 'Most changes affect early-morning and late-evening services from next month.' }),
  S('uk', 'UK', '25 14:24', 'Councils set out winter flood-defence plans for river towns', [['example-wire', 0], ['dept-sample-affairs', 4, '~'], ['sample-gazette', 7]], { alt: 'Councils set out winter flood defence plans for river towns', ex: 'The plans list which towns are covered, what is new this year and how warnings will reach residents.' }),
  S('hire', 'Economy', '25 14:05', 'Business survey points to slower hiring in services', [['sample-gazette', 0], ['office-sample-statistics', 20, '~']], { alt: 'Business survey points to slower hiring in the services', ex: 'Two surveys point the same way; one covers smaller firms only.' }),
  S('audit', 'AI', '25 13:48', 'Regulator opens a consultation on AI model audits', [['placeholder-post', 0], ['dept-sample-affairs', 6, '~'], ['demo-dispatch', 30], ['open-ledger', 41]], { alt: 'Regulator opens consultation on AI model audits', ex: 'The consultation asks who should check AI systems, and how often.' }),
  S('econ', 'Economy', '25 13:30', 'Why a café coffee keeps getting dearer even as inflation cools', [['placeholder-post', 0], ['open-ledger', 15, '~'], ['sample-gazette', 40], ['specimen-times', 55]], { alt: 'Why café coffee keeps getting dearer, even as inflation cools', ex: 'Wages, rents and bean prices pull in different directions.', image: 'open-ledger' }),
  S('coast', 'World', '25 13:20', 'Coastal cities sign a shared plan for storm-surge warnings', [['example-wire', 0], ['open-ledger', 22], ['trial-tribune', 38, '~']], { alt: 'Coastal cities sign shared plan for storm surge warnings', ex: 'The cities will share tide-gauge readings and issue joint alerts.' }),
  S('navy', 'Defence', '25 13:12', 'Navy confirms trials timetable for a new survey ship', [['demo-dispatch', 0]]),
  S('tech2', 'Technology', '25 13:05', 'Mobile operators agree to share rural masts', [['placeholder-post', 0], ['trial-tribune', 12]]),
  S('world', 'World', '25 12:31', 'Regional trade ministers meet in Beijing as tariff talks resume', [['specimen-times', 0], ['example-wire', 9, '~'], ['open-ledger', 20], ['demo-dispatch', 40], ['trial-tribune', 70, '~'], ['sample-gazette', 90]], { alt: 'Regional trade ministers meet in Beijing as the tariff talks resume', ex: 'Ministers meet for the first time since the spring talks stalled; officials say the agenda is narrower.', image: 'open-ledger' }),
  S('ai1', 'AI', '25 12:30', 'What the new AI safety code actually asks of developers', [['demo-dispatch', 0], ['example-wire', 14, '~'], ['dept-sample-affairs', 25], ['open-ledger', 33], ['specimen-times', 50], ['trial-tribune', 61, '~'], ['placeholder-post', 75]], { alt: 'What the new AI safety code actually asks of developers?', ex: 'Three obligations, two open questions and who checks the work.', image: 'open-ledger' }),
  S('bus', 'UK', '25 12:05', 'Bus franchising consultation opens in two city regions', [['example-wire', 0]]),
  // Two feeds of one publisher (sample-media-group) and nobody else: counts as one publisher, no comparison page.
  S('library', 'UK', '25 11:50', 'County library opening hours to be cut from January', [['specimen-times', 0], ['placeholder-post', 40, '~']], { alt: 'County library opening hours to be cut from the January' }),
  S('pol', 'Politics', '25 11:40', 'Committee publishes its report on lobbying rules', [['demo-dispatch', 0], ['example-wire', 11, '~'], ['specimen-times', 25], ['open-ledger', 50], ['trial-tribune', 64]], { alt: 'Committee publishes report on lobbying rules', ex: 'The committee recommends a public register of meetings and a longer cooling-off period.' }),
  S('def', 'Defence', '25 11:22', 'Allies agree a joint timetable for air-defence purchases', [['model-monitor', 0], ['example-wire', 10], ['demo-dispatch', 26, '~'], ['dept-sample-affairs', 40]], { alt: 'Allies agree joint timetable for air defence purchases', ex: 'The timetable covers orders over the next four years.' }),
  S('ai2', 'AI', '25 11:05', 'Lab publishes test results for a smaller open model', [['prototype-press', 0], ['open-ledger', 30], ['example-wire', 45, '~']], { alt: 'Lab publishes the test results for a smaller open model', ex: 'The results cover reasoning, safety and energy use, and the test set is public.' }),
  S('tech', 'Technology', '25 10:40', 'Undersea cable repair restores an island’s connection', [['placeholder-post', 0], ['example-wire', 15, '~'], ['open-ledger', 34]], { alt: 'Undersea cable repair restores island’s connection', ex: 'Repairs took nine days after a fishing vessel damaged the cable.' }),
  S('retail', 'Economy', '25 10:30', 'Retail sales edge up in October, official figures show', [['office-sample-statistics', 0], ['example-wire', 6], ['specimen-times', 20, '~']], { alt: 'Retail sales edge up in October, the official figures show', ex: 'Sales volumes rose slightly on the month, led by food stores.' }),
  S('ai3', 'AI', '25 10:15', 'Hospitals trial AI triage notes, with a clinician in charge', [['sample-gazette', 0], ['demo-dispatch', 20, '~'], ['open-ledger', 31], ['example-wire', 52]], { alt: 'Hospitals trial AI triage notes with a clinician in charge', ex: 'Every note is checked and signed by a clinician before it reaches a patient record.' }),
  S('byelection', 'Politics', '25 09:55', 'By-election date set for a coastal seat', [['demo-dispatch', 0]]),
  S('sci', 'Science', '25 09:35', 'Long-running garden surveys point to earlier flowering in the south', [['sample-gazette', 0], ['prototype-press', 18, '~'], ['open-ledger', 44]], { alt: 'Long-running garden surveys point to an earlier flowering in the south', ex: 'Volunteers recorded first flowers an average of nine days earlier than in the 1990s.', image: 'prototype-press' }),
  S('biz', 'Business', '25 09:20', 'Supermarkets trial shelf labels that show price per portion', [['trial-tribune', 0], ['example-wire', 12], ['placeholder-post', 35, '~'], ['sample-gazette', 50]], { alt: 'Supermarkets trial shelf labels that show the price per portion' }),
  S('aero', 'Aerospace', '25 08:45', 'Airlines and engine makers agree a common test for cleaner fuel', [['model-monitor', 0], ['example-wire', 15], ['trial-tribune', 30, '~'], ['demo-dispatch', 44], ['open-ledger', 70]], { alt: 'Airlines and engine makers agree common test for cleaner fuel', ex: 'The shared test measures emissions and engine wear for blended fuels.' }),
  S('libraries', 'UK', '25 08:30', 'Libraries extend winter opening hours in twelve towns', [['sample-gazette', 0], ['example-wire', 25, '~']], { alt: 'Libraries extend their winter opening hours in twelve towns' }),
  S('ai4', 'AI', '25 08:10', 'Why data-centre power is the new bottleneck', [['specimen-times', 0], ['open-ledger', 22], ['trial-tribune', 40, '~'], ['placeholder-post', 66]], { alt: 'Why data centre power is the new bottleneck', ex: 'Grid connections, not chips, now set the pace for new sites.' }),
  S('satellite', 'Space', '25 07:55', 'Weather satellite returns its first images', [['fictional-space-agency', 0], ['prototype-press', 25, '~']], { alt: 'Weather satellite returns first images', ex: 'The first images show a storm system over the Atlantic.' }),
  S('steel', 'Business', '25 07:40', 'Steelworks secures order for offshore wind towers', [['trial-tribune', 0]]),
  S('seabirds', 'Science', '25 07:15', 'Seabird counts recover on three northern islands', [['prototype-press', 0]], { ex: 'Counts are back to their level before the outbreak of bird flu on two of the three islands.' }),
  S('volcano', 'World', '25 06:50', 'Volcano monitoring raised to orange on a remote island', [['example-wire', 0], ['open-ledger', 30]], { ex: 'Scientists recorded a rise in small earthquakes over the past week.' }),
  S('fuelling', 'Space', '25 04:50', 'Observatory fuelling is complete, agency says', [['fictional-space-agency', 0]], { ex: 'Fuelling finished overnight; the spacecraft is now sealed inside its fairing.' }),
  S('chips', 'Business', '25 02:30', 'Chipmaker shares fall in early Asian trading', [['trial-tribune', 0]]),
  // ---- Tuesday 24 November
  S('quake', 'World', '24 23:15', 'Overnight earthquake shakes coastal towns, no injuries reported', [['example-wire', 0], ['open-ledger', 35, '~']], { alt: 'Overnight earthquake shakes coastal towns; no injuries reported', ex: 'The earthquake was felt along a 60-kilometre stretch of coast.' }),
  S('councilfunding', 'Politics', '24 19:40', 'Ministers face questions over council funding formula', [['demo-dispatch', 0], ['specimen-times', 30]]),
  S('ferries', 'UK', '24 18:20', 'Ferry services cancelled as gales reach the west coast', [['example-wire', 0], ['sample-gazette', 18, '~']], { alt: 'Ferry services are cancelled as gales reach the west coast' }),
  S('broadband', 'Technology', '24 16:45', 'Broadband outage hits two northern counties', [['example-wire', 0], ['placeholder-post', 25]]),
  S('delta', 'World', '24 15:20', 'River delta farmers report a second failed harvest', [['open-ledger', 0], ['trial-tribune', 50]], { ex: 'Farmers say salt water reached further inland than in any year on record.' }),
  S('drones', 'Defence', '24 14:10', 'Defence review sets out plans for drone units', [['dept-sample-affairs', 0], ['model-monitor', 20], ['demo-dispatch', 41, '~']], { alt: 'Defence review sets out its plans for drone units', ex: 'The review proposes two new units and a training centre.' }),
  S('draftcode', 'AI', '24 13:15', 'Draft AI safety code published for consultation', [['dept-sample-affairs', 0], ['demo-dispatch', 12], ['example-wire', 15, '~'], ['open-ledger', 40], ['placeholder-post', 62]], { alt: 'Draft AI safety code is published for consultation', ex: 'The draft sets out three obligations for developers; the consultation runs until January.' }),
  S('migration', 'Science', '24 12:40', 'Study links warmer winters to earlier bird migration', [['prototype-press', 0], ['open-ledger', 28], ['sample-gazette', 55, '~']], { alt: 'Study links warmer winters with earlier bird migration', ex: 'Migrants arrived about a week earlier after the warmest winters in the record.' }),
  S('inflation', 'Economy', '24 11:30', 'Inflation eases to its lowest level in two years', [['office-sample-statistics', 0], ['example-wire', 3, '~'], ['specimen-times', 15], ['placeholder-post', 32]], { alt: 'Inflation eases to lowest level in two years', ex: 'Annual inflation fell for a third month, led by lower fuel and food prices.' }),
  S('arrives', 'Space', '24 10:05', 'Observatory arrives at the launch site for final checks', [['fictional-space-agency', 0], ['example-wire', 22, '~'], ['prototype-press', 40], ['demo-dispatch', 61]], { alt: 'Observatory arrives at launch site for final checks', ex: 'Engineers will spend five days on final checks before fuelling.' }),
  S('fine', 'Business', '24 09:00', 'Energy supplier fined over billing errors', [['dept-sample-affairs', 0], ['specimen-times', 20], ['trial-tribune', 44, '~']], { alt: 'Energy supplier is fined over billing errors', ex: 'The regulator found that thousands of customers were overcharged.' }),
  S('ceasefire', 'World', '24 08:30', 'Ceasefire talks resume with a narrower agenda', [['example-wire', 0], ['restricted-review', 10], ['specimen-times', 25], ['demo-dispatch', 38, '~'], ['open-ledger', 52]], { alt: 'Ceasefire talks resume with narrower agenda', ex: 'Negotiators will focus on prisoner exchanges and aid corridors.' }),
  S('waiting', 'UK', '24 07:10', 'Hospitals publish winter waiting-time figures', [['dept-sample-affairs', 0], ['example-wire', 14, '~'], ['sample-gazette', 33]], { alt: 'Hospitals publish winter waiting time figures', ex: 'The figures cover emergency departments and planned operations.' }),
  // ---- Monday 23 November
  S('teachers', 'UK', '23 19:00', 'Teachers vote on new pay offer', [['demo-dispatch', 0], ['example-wire', 15, '~']], { alt: 'Teachers vote on a new pay offer' }),
  S('meters', 'Technology', '23 17:05', 'Smart meter rollout misses its target again', [['specimen-times', 0], ['trial-tribune', 28, '~']], { alt: 'Smart-meter rollout misses its target again' }),
  S('lunar', 'Space', '23 15:30', 'Space agency names landing sites for lunar rover', [['fictional-space-agency', 0], ['prototype-press', 21, '~']], { alt: 'Space agency names the landing sites for lunar rover', ex: 'Three sites near the south pole made the final list.' }),
  S('hydrogen', 'Aerospace', '23 14:40', 'Engine maker opens a hydrogen test facility', [['model-monitor', 0], ['trial-tribune', 32, '~']], { alt: 'Engine maker opens hydrogen test facility' }),
  S('convoy', 'World', '23 13:00', 'Aid convoy reaches flood-hit region', [['open-ledger', 0], ['example-wire', 18, '~']], { alt: 'Aid convoy reaches the flood-hit region', ex: 'The convoy carried water-treatment kits and shelter supplies.' }),
  S('airport', 'Business', '23 12:10', 'Airport expansion plans approved with noise limits', [['example-wire', 0], ['model-monitor', 25], ['sample-gazette', 47, '~']], { alt: 'Airport expansion plans are approved with noise limits' }),
  S('chatbot', 'AI', '23 11:20', 'Chatbot errors prompt review at benefits helpline', [['placeholder-post', 0], ['restricted-review', 9], ['demo-dispatch', 20, '~'], ['open-ledger', 41]], { alt: 'Chatbot errors prompt a review at benefits helpline', ex: 'The review will look at how answers are checked before they reach callers.' }),
  S('coral', 'Science', '23 10:15', 'Coral survey finds partial recovery on two reefs', [['prototype-press', 0], ['open-ledger', 30, '~']], { alt: 'Coral survey finds a partial recovery on two reefs', ex: 'Live coral cover rose on two of the five reefs surveyed.' }),
  S('tradedate', 'World', '23 09:30', 'Trade ministers set date for talks in Beijing', [['specimen-times', 0], ['example-wire', 12, '~'], ['open-ledger', 26]], { alt: 'Trade ministers set a date for talks in Beijing' }),
  S('fares', 'UK', '23 08:00', 'Rail fares freeze extended for another year', [['dept-sample-affairs', 0], ['example-wire', 5, '~'], ['sample-gazette', 26]], { alt: 'Rail fares freeze is extended for another year', ex: 'Regulated fares will stay at this year’s level until next December.' }),
  S('mortgages', 'Economy', '23 07:45', 'Mortgage approvals rise for a third month', [['office-sample-statistics', 0], ['specimen-times', 31, '~']], { alt: 'Mortgage approvals rise for third month', ex: 'Approvals for house purchase rose for the third month in a row.' }),
  // ---- Sunday 22 November
  S('secondjobs', 'Politics', '22 18:30', 'Committee calls for clearer rules on ministers’ second jobs', [['demo-dispatch', 0], ['specimen-times', 40, '~']], { alt: 'The committee calls for clearer rules on ministers’ second jobs' }),
  S('wildfire', 'World', '22 16:00', 'Wildfire season ends with record area burned', [['open-ledger', 0], ['specimen-times', 35]], { ex: 'The burned area was the largest since national records began.' }),
  S('savings', 'Economy', '22 15:10', 'Household savings fall as bills rise', [['office-sample-statistics', 0], ['placeholder-post', 30]], { ex: 'The saving ratio fell for a second quarter.' }),
  S('coursework', 'AI', '22 13:30', 'Universities publish shared guidance on AI in coursework', [['open-ledger', 0], ['demo-dispatch', 28, '~']], { alt: 'Universities publish their shared guidance on AI in coursework', ex: 'The guidance asks students to declare when and how they used AI tools.' }),
  S('carmaker', 'Business', '22 12:00', 'Car maker confirms new electric model will be built in the UK', [['trial-tribune', 0], ['example-wire', 15], ['model-monitor', 33, '~']], { alt: 'Car maker confirms its new electric model will be built in the UK' }),
  S('antibiotic', 'Science', '22 11:45', 'New antibiotic candidate passes early safety trial', [['prototype-press', 0], ['sample-gazette', 25, '~'], ['open-ledger', 48]], { alt: 'New antibiotic candidate passes an early safety trial', ex: 'The trial tested safety in 60 healthy volunteers; effectiveness comes next.' }),
  S('observers', 'World', '22 10:30', 'Election observers report calm voting in island nation', [['example-wire', 0], ['open-ledger', 20, '~']], { alt: 'Election observers report calm voting in the island nation' }),
  S('sewage', 'UK', '22 09:00', 'Water company sets out sewage spill reduction plan', [['dept-sample-affairs', 0], ['example-wire', 22], ['open-ledger', 41, '~']], { alt: 'Water company sets out its sewage spill reduction plan', ex: 'The plan sets yearly targets for storm-overflow spills.' }),
  S('star', 'Space', '22 08:20', 'Telescope captures detailed images of a forming star', [['fictional-space-agency', 0], ['prototype-press', 19, '~']], { alt: 'Telescope captures detailed images of forming star', ex: 'The images show jets of gas leaving the young star.' }),
  S('canary-solo', 'World', '24 21:00', 'Restricted weekly analysis of the week in world politics', [['restricted-review', 0]]),
];

// Generated sample illustrations (computer-generated, CC0, made by
// scripts/fixtures/make-images.py). Attached only where the reporting source's
// register entry permits images, and only in a synthetic snapshot.
export const images = {
  lead: { file: 'observatory', alt: 'Sample illustration: a spacecraft silhouette above a dark horizon with a rising sun.', ratio: '4/5' },
  econ: { file: 'cup', alt: 'Sample illustration: a cup and saucer drawn in warm geometric shapes.', ratio: '3/2' },
  world: { file: 'trade', alt: 'Sample illustration: interlocking arcs and a horizon in teal and sand.', ratio: '16/10' },
  sci: { file: 'flowering', alt: 'Sample illustration: stylised petals radiating from a centre.', ratio: '4/3' },
  ai1: { file: 'circuit', alt: 'Sample illustration: a grid of circuit lines around a central square.', ratio: '3/2' },
};
export const imageLicence = { kind: 'generated', creator: 'Observable fixture generator', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', note: 'Sample illustration (computer-generated) for the synthetic preview.' };

// Short synthetic excerpts are only ever shown for sources whose excerpt right is confirmed.
export function excerptFor(story) {
  return story.ex ? `Sample excerpt: ${story.ex}` : 'Sample excerpt: synthetic text standing in for a licensed summary of this report.';
}

export const at = s => { const [d, hm] = s.split(' '); return Date.parse(`2026-11-${d}T${hm}:00Z`); };
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '');

// One feed item per (story, publisher). Publisher-supplied categories carry the section.
// Items of the mixed-organisation portal. author is the organisation named in the feed item. Items for organisations the
// policy excludes, does not know, or that carry no organisation carry the canary and must never be shown.
export const portalStories = [
  { key: 'bridges', at: '25 13:05', author: 'Department for Sample Works', h: 'Regional bridge repair programme published', sec: 'UK' },
  { key: 'harbour', at: '25 12:40', author: 'Bureau of Sample Records', h: 'Harbour dredging schedule released', sec: 'UK' },
  { key: 'exercise', at: '25 12:10', author: 'Ministry of Imaginary Defence', h: 'Fictional exercise announced for the spring', sec: 'UK', canary: true },
  { key: 'nothing', at: '25 11:50', author: 'Agency of Nothing', h: 'Agency of Nothing publishes an unclassified notice', sec: 'UK', canary: true },
  { key: 'anon', at: '25 11:30', author: null, h: 'Notice with no named organisation', sec: 'UK', canary: true },
];
function portalItems() {
  return portalStories.map(p => ({ story: p.key, sourceId: 'sample-gov-portal', author: p.author, title: `${p.canary ? `${ITEM_CANARY} ` : ''}Sample: ${p.h}`, link: `https://sample-gov-portal.example/news/2026/11/${slug(p.h)}`, published: new Date(at(p.at)).toISOString(), category: p.sec, summary: excerptFor({}) }));
}


// Bylines for the attributed fictional source with item authors. Most items carry a name (one with an ampersand, to exercise escaping);
// two deliberately do not, so the fail-closed behaviour is visible in the preview: `coast` has no author element (absent) and
// `quake` has only an address (discarded). Neither item may appear anywhere on the site.
const BYLINES = ['Amara Okafor', 'Tomás Ribeiro', 'Priya Natarajan', 'Jonas Eklund', 'Lucía Mendoza', 'Rhys Evans & Noor Ali', 'Idris Haddad', 'Mei Tanaka'];
export const bylineFor = (sourceId, key, k = 0) => {
  if (sourceId !== 'open-ledger') return undefined;
  if (key === 'coast') return undefined;
  if (key === 'quake') return 'newsdesk@open-ledger.example';
  let h = 0; for (const c of `${key}${k}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BYLINES[h % BYLINES.length];
};

export function feedItems() {
  const out = [];
  for (const st of stories) {
    const t0 = at(st.at);
    for (const [sid, mins, mark] of st.pubs) {
      const title = sid === 'restricted-review' ? `${CANARY} Sample: ${st.h}` : `Sample: ${mark === '~' && st.alt ? st.alt : st.h}`;
      out.push({ story: st.key, sourceId: sid, title, link: `https://${sid}.example/news/2026/11/${slug(st.h)}`, published: new Date(t0 + mins * 60_000).toISOString(), category: st.sec, summary: excerptFor(st), creator: bylineFor(sid, st.key) });
    }
  }
  out.push(...portalItems());
  return out.filter(i => Date.parse(i.published) <= Date.parse(NOW));
}

// ---- A3: the fictional headline-revision scenario (fixtures only; no real source has any of this) ----
// The feeds are recorded at STAGES moments, STAGE_MINUTES apart, ending at NOW. Stage 0 carries each revised item's FIRST
// wording (chosen so grouping is unchanged); the last stage carries today's wording. Example Wire and Demo Dispatch have the
// fictional `headline-history` right; Trial Tribune and Specimen Times do not, so their earlier wording must never appear
// anywhere (it carries a canary). A fictional reviewed mapping marks one Trial Tribune item as the publisher's own correction.
// Built from two-letter parts so the grouping tokeniser (words of three or more letters) ignores it: the earlier wording
// groups exactly as before, and the marker still shows up anywhere the wording is leaked.
export const HISTORY_CANARY = '[NH-XQ]';
export const STAGES = 7, STAGE_MINUTES = 9;
const H = {
  'lead|example-wire': ['Sample: Deep-space observatory, built to warn of solar storms, is ready for launch', 'Sample: Observatory built to warn of solar storms is ready for launch', 'Sample: Solar-storm warning observatory is ready for launch, officials say', 'Sample: Solar-storm warning observatory moved to launch pad, ready for launch', 'Sample: Solar-storm observatory ready for launch after pad move', 'SAMPLE: The deep-space observatory built to warn of solar storms is Ready For Launch'],
  'ai1|demo-dispatch': ['Sample: What the new AI safety code actually asks of developers?'],
  'world|specimen-times': [`Sample: Regional trade ministers meet in Beijing as tariff talks resume ${HISTORY_CANARY}`],
  'tech2|trial-tribune': [`Sample: Mobile operators agree to share rural masts ${HISTORY_CANARY}`],
};
export const correctionSignals = { version: 1, sources: { 'trial-tribune': [{ id: 'sample-corrections-category', version: 1, purpose: 'display-publisher-mark', field: 'category', values: ['sample-correction'], kind: 'correction', evidence: { ref: 'fixture: fictional mapping, no real publisher', reviewedAt: '2026-11-25' } }] } };
export function feedItemsAt(stage) {
  const last = STAGES - 1;
  return feedItems().map(it => {
    const k = `${it.story}|${it.sourceId}`, steps = H[k];
    const out = { ...it };
    if (steps) {
      // steps lists the wordings BEFORE the current one, oldest first, spread over the stages; the last stage is today's.
      const idx = stage >= last ? -1 : Math.min(steps.length - 1, Math.floor(stage * steps.length / last));
      if (idx >= 0) out.title = steps[idx];
    }
    if (stage === last && k === 'lead|example-wire') out.updated = new Date(at('25 14:02')).toISOString();
    if (stage === last && it.sourceId === 'trial-tribune' && it.story === 'coast') out.extraCategories = ['sample-correction'];
    return out;
  });
}

const escXml = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export function rssFor(source, items) {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>${escXml(source.name)} (synthetic)</title><link>${source.homepage}</link>` +
    items.map(it => `<item><title>${escXml(it.title)}</title><link>${escXml(it.link)}</link><guid isPermaLink="true">${escXml(it.link)}</guid><pubDate>${new Date(it.published).toUTCString()}</pubDate>${it.creator ? `<dc:creator>${escXml(it.creator)}</dc:creator>` : ''}${it.author ? `<author>${escXml(it.author)}</author>` : ''}<category>${escXml(it.category)}</category>${(it.extraCategories || []).map(c => `<category>${escXml(c)}</category>`).join('')}${it.updated ? `<updated>${new Date(it.updated).toUTCString()}</updated>` : ''}<description>${escXml(it.summary)}</description></item>`).join('') +
    '</channel></rss>';
}
