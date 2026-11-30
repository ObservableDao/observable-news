// One place for the launch-readiness thresholds, and the one definition of "active".
// coverage() (the register gate) and readiness() (the report) both read this file, so a
// figure in the report cannot drift from the gate.
//
// APPROVED (30 Nov 2026): five independent organisations with confirmed rights AND active feeds,
//   across at least three sections; "active" means at least one item in the last 30 days.
// PROPOSED, NOT YET APPROVED: verificationMaxAgeDays. A recorded "active" must be re-verified
//   this recently or it only counts as historical. Raise or lower it here; nothing else changes.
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
const day = d => Date.parse(`${d}T00:00:00Z`);
export const today = () => new Date().toISOString().slice(0, 10);
const DOWN = new Set(['stale', 'blocked', 'moved', 'not-found']);

// What the register's evidence lets us say about a feed's activity, as of a date.
//   unchecked                 no live check is recorded (or it is dated after the as-of date)
//   verified-inactive         the last check found the feed stale, blocked, moved or missing, or its
//                             newest item was already more than the window old when checked
//   active-undated            recorded "active", but with no newest-item date, so the 30-day rule
//                             cannot be established. Legacy records are here until re-verified
//   historical-active         was active when verified, but the check is older than the verification
//                             limit or the newest item has since aged past the window. Not current
//   recently-verified-active  checked within the limit, and the newest item within the window
// Only the last counts as active. The states never change a rights status.
export const ACTIVITY_STATES = ['unchecked', 'verified-inactive', 'active-undated', 'historical-active', 'recently-verified-active'];

export function activityState(source, asOf = today(), policy = COVERAGE_POLICY) {
  const op = source.operational;
  const out = (state, reason) => ({ state, active: state === 'recently-verified-active', reason });
  if (!op) return out('unchecked', 'no live check is recorded');
  const now = day(asOf), checked = day(op.checkedAt);
  if (Number.isNaN(now)) throw new Error(`asOf must be YYYY-MM-DD, got ${asOf}`);
  if (checked > now) return out('unchecked', `the recorded check (${op.checkedAt}) is dated after ${asOf}`);
  if (DOWN.has(op.status)) return out('verified-inactive', `the last check (${op.checkedAt}) found the feed ${op.status}`);
  if (!op.newestItemAt) return out('active-undated', 'recorded active without a newest-item date, so the 30-day rule cannot be established');
  const newest = day(op.newestItemAt);
  const window = policy.activityWindowDays;
  if ((checked - newest) / DAY > window) return out('verified-inactive', `the newest item (${op.newestItemAt}) was already more than ${window} days old at the check`);
  const checkAge = Math.round((now - checked) / DAY), itemAge = Math.round((now - newest) / DAY);
  if (checkAge > policy.verificationMaxAgeDays) return out('historical-active', `verified ${checkAge} days ago; the limit is ${policy.verificationMaxAgeDays}`);
  if (itemAge > window) return out('historical-active', `the newest item is ${itemAge} days old; the window is ${window}`);
  return out('recently-verified-active', `verified ${checkAge} days ago; newest item ${itemAge} days old`);
}
