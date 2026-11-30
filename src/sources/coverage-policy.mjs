// One place for the launch-readiness thresholds, and the one definition of "active".
// coverage() (the register gate) and readiness() (the report) both read this file, so a
// figure in the report cannot drift from the gate.
//
// APPROVED (30 Nov 2026): five independent organisations with confirmed rights AND active feeds,
//   across at least three sections; "active" means at least one item in the last 30 days.
// APPROVED (30 Nov 2026, Dream): verificationMaxAgeDays = 7, alongside the 30-day newest-item requirement.
//   A recorded "active" must be re-verified this recently or it only counts as historical.
export const COVERAGE_POLICY = Object.freeze({
  independentOrganisations: 5,
  independentSections: 3,
  sourcesPerSection: 3,
  sectionsMeeting: 3,
  activeIndependentOrganisations: 5,
  activityWindowDays: 30,
  verificationMaxAgeDays: 7,
});

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = d => (typeof d === 'string' && DATE.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN);
export const today = () => new Date().toISOString().slice(0, 10);

// What the last live check recorded, in the register's `operational.status` words:
//   active       the feed was fetched and parsed
//   stale        the feed was fetched and parsed, and its newest item was already older than the window
//   blocked      robots.txt or the server refused the request
//   moved, not-found, unreachable, unverifiable
//                the check could not establish the state: a redirect, a 404, a network or server error, a
//                malformed feed, a source outside the allow-list, or a not-modified reply with no earlier evidence
// Only "stale" is evidence that a feed is inactive. A check that FAILED is never evidence of inactivity.
const FAILED = new Set(['moved', 'not-found', 'unreachable', 'unverifiable']);

// What the register's evidence lets us say about a feed's activity, as of a date.
//   unchecked                 no live check is recorded, it is dated after the as-of date, or a date is not YYYY-MM-DD
//   unreachable               the last check could not reach or read the feed: no evidence of activity either way
//   blocked                   the last check was refused (robots.txt or the server); not evidence of inactivity
//   verified-inactive         a check that WORKED found the newest item already more than the window old
//   active-undated            recorded "active", but with no newest-item date, so the 30-day rule cannot be
//                             established. Legacy records are here until re-verified
//   historical-active         was active when verified, but the check is older than the verification limit or
//                             the newest item has since aged past the window. Not current
//   recently-verified-active  checked within the limit, and the newest item within the window
// Only the last counts as active. The states never change a rights status.
//
// Boundaries are inclusive and use whole UTC calendar days: a check made exactly `verificationMaxAgeDays` days
// before the as-of date still counts, and a newest item exactly `activityWindowDays` old still counts. One day
// more does not. Dates must be YYYY-MM-DD; anything else is "unchecked", never active.
export const ACTIVITY_STATES = ['unchecked', 'unreachable', 'blocked', 'verified-inactive', 'active-undated', 'historical-active', 'recently-verified-active'];

export function activityState(source, asOf = today(), policy = COVERAGE_POLICY) {
  const op = source.operational;
  const out = (state, reason) => ({ state, active: state === 'recently-verified-active', reason });
  if (!op) return out('unchecked', 'no live check is recorded');
  const now = day(asOf);
  if (Number.isNaN(now)) throw new Error(`asOf must be YYYY-MM-DD, got ${asOf}`);
  const checked = day(op.checkedAt);
  if (Number.isNaN(checked)) return out('unchecked', `the recorded check date (${op.checkedAt}) is not YYYY-MM-DD`);
  if (checked > now) return out('unchecked', `the recorded check (${op.checkedAt}) is dated after ${asOf}`);
  if (op.status === 'blocked') return out('blocked', `the last check (${op.checkedAt}) was refused, so it says nothing about activity`);
  if (FAILED.has(op.status)) return out('unreachable', `the last check (${op.checkedAt}) could not establish the feed's state (${op.status}), so it says nothing about activity`);
  if (op.status === 'stale') return out('verified-inactive', `the last check (${op.checkedAt}) fetched the feed and found it stale`);
  if (!op.newestItemAt) return out('active-undated', 'recorded active without a newest-item date, so the 30-day rule cannot be established');
  const newest = day(op.newestItemAt);
  if (Number.isNaN(newest)) return out('unchecked', `the newest-item date (${op.newestItemAt}) is not YYYY-MM-DD`);
  const window = policy.activityWindowDays;
  if ((checked - newest) / DAY > window) return out('verified-inactive', `the newest item (${op.newestItemAt}) was already more than ${window} days old at the check`);
  const checkAge = Math.round((now - checked) / DAY), itemAge = Math.round((now - newest) / DAY);
  if (checkAge > policy.verificationMaxAgeDays) return out('historical-active', `verified ${checkAge} days ago; the limit is ${policy.verificationMaxAgeDays}`);
  if (itemAge > window) return out('historical-active', `the newest item is ${itemAge} days old; the window is ${window}`);
  return out('recently-verified-active', `verified ${checkAge} days ago; newest item ${itemAge} days old`);
}
