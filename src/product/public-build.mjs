// The Public snapshot-building path. It refuses contaminated inputs BEFORE the shared builder runs: the state must be trusted Public state
// (collected.mjs), the register must have come through the intake, and nothing in either may name a Personal product or home.
import { buildSiteSnapshot } from '../site/snapshot.mjs';
import { admitPublicInput, admitPublicRegister } from './intake.mjs';

export function buildPublicSnapshot(ctx, args) {
  admitPublicRegister(ctx, args.register);
  admitPublicInput(ctx, { route: 'collector', artefact: args.state });
  return buildSiteSnapshot({ ...args, stamp: { product: 'public' } });
}
