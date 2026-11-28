// Machine-readable status for smoke tests and the "new stories" notice.
import { snap, editions } from '../lib/data';
export function GET() {
  return new Response(JSON.stringify({ build: snap.buildId, generatedAt: snap.generatedAt, synthetic: snap.synthetic, latestEdition: editions[0]?.date || null, items: snap.items.length, groups: snap.groups.length }), { headers: { 'Content-Type': 'application/json' } });
}
