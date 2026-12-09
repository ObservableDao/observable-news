// The project's own limits for the first real collection (approved as a direction on 9 December 2026; nothing here activates anything). They are
// floors: a publisher's stricter requirement always prevails, and a plan may be stricter than these but never looser. They are enforced where a real
// run starts (runApprovedRefresh) and in the permission layer (excerpts, retention); the transport itself takes whatever limits the approved plan states,
// so that offline tests can use small ones.
//
//   a feed is requested no more than once an hour                      minFeedIntervalMinutes   60
//   an origin is visited by one collection batch an hour; the reviewed
//     feeds of that origin are all collected within that batch         originBatchMinutes      60
//   at least two seconds between outbound requests                     minSpacingMs          2000
//   kept stories are removed after at most 14 days (where kept at all) maxRetentionDays        14
//   excerpts are at most 240 characters (where shown at all)           maxExcerptChars        240
//   no publisher imagery, no article bodies, no external AI processing (not features of this program; the permission model has no way to turn them on)
import { PlanRefused } from './run-plan.mjs';

export const PROJECT_POLICY = Object.freeze({ minFeedIntervalMinutes: 60, originBatchMinutes: 60, minSpacingMs: 2000, maxRetentionDays: 14, maxExcerptChars: 240, images: false, articleBodies: false, externalAi: false });

// Throws PlanRefused('below-project-policy') naming every limit the plan is looser than.
export function checkProjectPolicy(plan) {
  const P = PROJECT_POLICY, bad = [];
  for (const s of (plan && plan.sources) || []) if (!(s.minIntervalMinutes >= P.minFeedIntervalMinutes)) bad.push(`${s.sourceId}: interval ${s.minIntervalMinutes} < ${P.minFeedIntervalMinutes} min`);
  const L = (plan && plan.limits) || {};
  if (!(L.originBatchMinutes >= P.originBatchMinutes)) bad.push(`origin batch ${L.originBatchMinutes} < ${P.originBatchMinutes} min`);
  if (!(L.globalMinSpacingMs >= P.minSpacingMs)) bad.push(`spacing ${L.globalMinSpacingMs} < ${P.minSpacingMs} ms`);
  if (bad.length) throw new PlanRefused('below-project-policy', bad.join('; '));
  return true;
}
