// Source register: schema, rules and the M0 coverage gate.
// A missing or unclear right counts as "no". The gate is computed from the
// register, never asserted by hand.
import { T, ID, check } from '../content/schema.mjs';
import { COVERAGE_POLICY, activityState, today } from './coverage-policy.mjs';
import { gateEligible, GATE_PURPOSE } from './eligibility.mjs';
import { eligibleWithPolicy } from './item-eligibility.mjs';
import { ATTRIBUTION, attributionProblems } from './attribution.mjs';

export const SECTIONS = ['uk', 'world', 'science-space', 'technology-ai', 'business'];
export const SECTION_NAMES = { uk: 'UK', world: 'World', 'science-space': 'Science & Space', 'technology-ai': 'Technology & AI', business: 'Business' };
export const RIGHTS = ['fetch', 'analyse', 'group', 'headline', 'excerpt', 'images', 'embed'];
const STATUS = T.oneOf('confirmed', 'pending', 'not-permitted');
const BASIS = T.oneOf('open-licence', 'public-licence-terms', 'published-guidelines', 'written-permission', 'none');

const RIGHT = T.object({ status: STATUS, basis: BASIS, clause: T.text(400), maxChars: T.int(1, 600) }, ['maxChars']);
const NULLABLE_URL = { t: 'nullable-https' };

const SOURCE = T.object({
  id: ID,
  name: T.text(120),
  ownerGroup: ID,
  sourceType: T.oneOf('independent-news', 'government', 'institution', 'company'),
  sections: T.array(T.oneOf(...SECTIONS), { min: 1, max: 5 }),
  homepage: T.https(),
  termsUrl: NULLABLE_URL,
  licence: { t: 'nullable-object', schema: T.object({ id: T.text(60), url: T.https() }) },
  linkHosts: T.array(T.pattern(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 253), { max: 10 }),
  feeds: T.array(T.object({ url: T.https(), discoverFrom: T.https(), verified: T.bool() }, ['url', 'discoverFrom']), { max: 10 }),
  // A3: `headline-history` (retain and show previous headlines) is OPTIONAL and absent for every source today. It is not one of
  // RIGHTS, so no readiness, coverage or gate figure ever counts it.
  rights: T.object({ ...Object.fromEntries(RIGHTS.map(r => [r, RIGHT])), 'headline-history': RIGHT }, ['headline-history']),
  conditions: T.array(T.text(300), { max: 20 }),
  // Source-configured credit requirements (attribution.mjs). Optional; it states what must be shown, and grants nothing.
  attribution: ATTRIBUTION,
  evidence: T.object({
    termsArchive: T.object({ status: T.oneOf('pending', 'archived'), sha256: T.pattern(/^[0-9a-f]{64}$/, 64), textSha256: T.pattern(/^[0-9a-f]{64}$/, 64), retrievedAt: T.datetime(), url: T.https() }, ['sha256', 'textSha256', 'retrievedAt', 'url']),
    writtenPermission: T.object({ status: T.oneOf('not-requested', 'to-send', 'requested', 'granted', 'refused'), ref: T.pattern(/^wp-[a-z0-9-]{3,60}$/, 63) }, ['ref']),
  }),
  contact: T.pattern(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i, 120),
  operational: T.object({ status: T.oneOf('active', 'stale', 'blocked', 'moved', 'not-found', 'unreachable', 'unverifiable'), checkedAt: T.date(), newestItemAt: T.date(), note: T.text(300) }, ['newestItemAt']),
  summary: T.text(400),
  reviewedBy: ID,
  reviewedAt: T.date(),
  nextReviewAt: T.date(),
}, ['contact', 'operational', 'linkHosts', 'attribution']);

const REGISTER = T.object({
  _comment: T.text(600),
  version: T.literal(1),
  assumptions: T.object({ nonCommercial: T.text(300) }),
  sections: T.array(T.oneOf(...SECTIONS), { min: 1, max: 5 }),
  sources: T.array(SOURCE, { min: 1, max: 500 }),
});

// Two small extensions to the strict checker for nullable fields.
function checkExt(schema, value, path, errors) {
  if (schema.t === 'nullable-https') { if (value !== null) check(T.https(), value, path, errors); return; }
  if (schema.t === 'nullable-object') { if (value !== null) check(schema.schema, value, path, errors); return; }
  if (schema.t === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return errors.push(`type-object:${path}`);
    for (const k of Object.keys(value)) if (!(k in schema.props)) errors.push(`unexpected-field:${path}.${k}`);
    for (const [k, sub] of Object.entries(schema.props)) {
      if (!(k in value)) { if (!schema.optional.has(k)) errors.push(`required:${path}.${k}`); continue; }
      checkExt(sub, value[k], `${path}.${k}`, errors);
    }
    return;
  }
  if (schema.t === 'array') {
    if (!Array.isArray(value)) return errors.push(`type-array:${path}`);
    if (value.length < schema.min) errors.push(`min-items:${path}`);
    if (value.length > schema.max) errors.push(`max-items:${path}`);
    value.forEach((v, i) => checkExt(schema.items, v, `${path}[${i}]`, errors));
    return;
  }
  check(schema, value, path, errors);
}

export function validateRegister(reg) {
  const errors = [];
  checkExt(REGISTER, reg, '$', errors);
  if (errors.length) return { ok: false, errors };
  const seen = new Set();
  reg.sources.forEach((s, i) => {
    const p = `$.sources[${i}]`;
    if (seen.has(s.id)) errors.push(`duplicate-id:${p}`); seen.add(s.id);
    for (const r of RIGHTS) {
      const right = s.rights[r];
      if (right.status === 'confirmed' && right.basis === 'none') errors.push(`confirmed-without-basis:${p}.rights.${r}`);
      if (right.status !== 'confirmed' && right.basis !== 'none' && right.basis !== 'written-permission') errors.push(`basis-without-confirmation:${p}.rights.${r}`);
    }
    const hist = s.rights['headline-history'];
    if (hist) {
      if (hist.status === 'confirmed' && hist.basis === 'none') errors.push(`confirmed-without-basis:${p}.rights.headline-history`);
      if (hist.status !== 'confirmed' && hist.basis !== 'none' && hist.basis !== 'written-permission') errors.push(`basis-without-confirmation:${p}.rights.headline-history`);
      if (hist.status === 'confirmed' && s.rights.headline.status !== 'confirmed') errors.push(`history-without-headline:${p}`);
      if (hist.status === 'confirmed' && s.rights.fetch.status !== 'confirmed') errors.push(`right-without-fetch:${p}.rights.headline-history`);
    }
    if (s.rights.excerpt.status === 'confirmed' && !s.rights.excerpt.maxChars) errors.push(`excerpt-without-limit:${p}`);
    for (const r of ['analyse', 'group', 'headline', 'excerpt', 'images']) {
      if (s.rights[r].status === 'confirmed' && s.rights.fetch.status !== 'confirmed') errors.push(`right-without-fetch:${p}.rights.${r}`);
    }
    if (s.rights.excerpt.status === 'confirmed' && s.rights.headline.status !== 'confirmed') errors.push(`excerpt-without-headline:${p}`);
    if (s.rights.headline.status === 'confirmed' && !s.termsUrl) errors.push(`confirmed-without-terms-url:${p}`);
    if (s.rights.headline.status === 'confirmed' && s.feeds.length === 0) errors.push(`confirmed-without-feed:${p}`);
    if (s.rights.headline.status === 'confirmed' && s.rights.headline.basis === 'written-permission' && s.evidence.writtenPermission.status !== 'granted') errors.push(`written-permission-not-granted:${p}`);
    if (s.licence && /NC/.test(s.licence.id) && !reg.assumptions.nonCommercial) errors.push(`nc-licence-without-assumption:${p}`);
    if (s.evidence.termsArchive.status === 'archived' && !(s.evidence.termsArchive.sha256 && s.evidence.termsArchive.retrievedAt)) errors.push(`archive-incomplete:${p}`);
    errors.push(...attributionProblems(s).map(e => `attribution:${e}`));
    if (s.nextReviewAt <= s.reviewedAt) errors.push(`review-dates:${p}`);
    if (s.operational?.newestItemAt && s.operational.newestItemAt > s.operational.checkedAt) errors.push(`newest-item-after-check:${p}.operational`);
  });
  return { ok: errors.length === 0, errors };
}

// The launch gate (architecture doc, M0 acceptance; thresholds in coverage-policy.mjs):
//  * at least 3 sources permitting headline display in each launch section;
//  * at least 5 independent news organisations (by ownership group) across at least 3 sections.
// A source is counted only if it is eligible for display by the SAME rule the readiness report uses
// (eligibility.mjs): fetch and headline both confirmed, each with its evidence. A source the pipeline
// could not fetch or show is never counted, whatever else is recorded about it.
// "operational" additionally requires evidence of a live feed as of `asOf` (default: today): checked
// recently, with a newest item inside the activity window. A recorded status alone is not enough,
// and a stale or failed check never establishes readiness (see activityState).
// "recordedOnly" counts a headline right by its recorded status alone. It is INFORMATIONAL: it has no gate
// verdict (gate is null), because a figure that ignores fetch rights and evidence must not decide launch.
// The old "strict" option is now the default behaviour and is accepted only for compatibility.
// itemPolicy (A4): when given, a source under an item policy counts only through profiles that can let items through.
// ready: an optional predicate for IMPLEMENTATION readiness (for example, that a source's required credit can be rendered). It only
// narrows, and it never applies to the recorded-status figure, which reports evidence alone.
export function coverage(reg, { operational = false, asOf = today(), recordedOnly = false, itemPolicy = null, ready = null } = {}) {
  const ok = s => (recordedOnly ? s.rights.headline.status === 'confirmed' : (itemPolicy ? eligibleWithPolicy(s, GATE_PURPOSE, itemPolicy, asOf) : gateEligible(s)) && (!ready || ready(s))) && (!operational || activityState(s, asOf).active);
  const usable = reg.sources.filter(ok);
  const perSection = Object.fromEntries(reg.sections.map(sec => {
    const list = usable.filter(s => s.sections.includes(sec));
    const independent = new Set(list.filter(s => s.sourceType === 'independent-news').map(s => s.ownerGroup));
    return [sec, { sources: list.map(s => s.id), count: list.length, independentGroups: independent.size, meets: list.length >= COVERAGE_POLICY.sourcesPerSection }];
  }));
  const groups = new Map();
  for (const s of usable.filter(s => s.sourceType === 'independent-news')) {
    const g = groups.get(s.ownerGroup) || { sections: new Set(), sources: [] };
    s.sections.forEach(x => g.sections.add(x)); g.sources.push(s.id); groups.set(s.ownerGroup, g);
  }
  const independentSections = new Set([...groups.values()].flatMap(g => [...g.sections]));
  const independent = { organisations: groups.size, sections: [...independentSections], meets: groups.size >= (operational ? COVERAGE_POLICY.activeIndependentOrganisations : COVERAGE_POLICY.independentOrganisations) && independentSections.size >= COVERAGE_POLICY.independentSections };
  const pending = reg.sources.filter(s => s.rights.headline.status === 'pending').map(s => s.id);
  const archived = reg.sources.filter(s => s.evidence.termsArchive.status === 'archived').length;
  const sectionsMeeting = reg.sections.filter(sec => perSection[sec].meets);
  const verdict = independent.meets && sectionsMeeting.length >= COVERAGE_POLICY.sectionsMeeting ? (sectionsMeeting.length === reg.sections.length ? 'met' : 'met-with-fewer-sections') : 'not-met';
  return { basis: recordedOnly ? 'recorded-status-only' : 'display-eligible', operational, asOf: operational ? asOf : undefined, audited: reg.sources.length, archived, perSection, independent, pending, sectionsMeeting,
    gate: recordedOnly ? null : verdict, informationalGate: recordedOnly ? verdict : undefined }
}
