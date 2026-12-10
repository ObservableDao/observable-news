// P5A, revised 9 December 2026 (21:43): the operator identifier (the User-Agent) for a future Personal fetcher, decided PER SOURCE.
// Each source's reviewed configuration states what its evidence requires (src/personal/identification.mjs):
//   product-only       ObservablePersonal/<version>
//   contact-url        ObservablePersonal/<version> (+<contact URL>)
//   monitored-contact  the same, and the activation record must state that the route IS monitored
// The identifier is INACTIVE until a record in the Personal home activates it; it states, truthfully, the contact URL if there is one and whether
// that route is monitored. With no record (the case today) no real request can be made: it fails closed. An unknown or unresolved requirement fails
// closed. Nothing here creates a contact route, an address or an account, and no contact address is built into the program.
export const PRODUCT_TOKEN = 'ObservablePersonal';
export const MAX_IDENTIFIER_LENGTH = 120;
export const IDENTIFIER_RECORD = 'config/operator-identifier.json';

export class IdentifierRefused extends Error { constructor(code, detail) { super(`operator identifier refused: ${code}${detail ? ` (${detail})` : ''}`); this.name = 'IdentifierRefused'; this.code = code; } }

const VERSION = /^\d+\.\d+\.\d+$/;
const ALLOWED = /^[A-Za-z0-9/.\-()+: ]+$/;   // letters, digits and the symbols / . - ( ) + : and the space; nothing else (ONS: plain letters, numbers and basic symbols)

// Build the one string. `contactUrl` is the HTTPS address of the project information page. Never built from a feed, a source configuration or
// the person's input; the caller passes the program's own version.
export function buildUserAgent({ version, contactUrl }) {
  if (typeof version !== 'string' || !VERSION.test(version)) throw new IdentifierRefused('bad-version', 'digits and dots only, as 1.0.0');
  if (typeof contactUrl !== 'string' || !contactUrl) throw new IdentifierRefused('no-contact-url');
  let u; try { u = new URL(contactUrl); } catch { throw new IdentifierRefused('contact-url-not-a-url'); }
  if (u.protocol !== 'https:') throw new IdentifierRefused('contact-url-not-https');
  if (u.username || u.password) throw new IdentifierRefused('contact-url-has-credentials');
  if (u.search || u.hash) throw new IdentifierRefused('contact-url-has-query-or-fragment');
  if (u.port) throw new IdentifierRefused('contact-url-has-a-port');
  if (/^\d|^\[/.test(u.hostname) || !u.hostname.includes('.') || /\.(local|localhost|internal|invalid)$/.test(u.hostname)) throw new IdentifierRefused('contact-url-host-not-a-public-name');
  const ua = `${PRODUCT_TOKEN}/${version} (+${u.href})`;
  if (ua.includes('@')) throw new IdentifierRefused('contains-at-sign', 'no email addresses or usernames');
  if (!ALLOWED.test(ua)) throw new IdentifierRefused('disallowed-characters', 'ASCII letters, digits and / . - ( ) + : only');
  if (ua.length > MAX_IDENTIFIER_LENGTH) throw new IdentifierRefused('too-long', `${ua.length} > ${MAX_IDENTIFIER_LENGTH}`);
  return ua;
}

// The program name and version alone (the product-only form).
export function buildProductAgent(version) {
  if (typeof version !== 'string' || !VERSION.test(version)) throw new IdentifierRefused('bad-version', 'digits and dots only, as 1.0.0');
  return `${PRODUCT_TOKEN}/${version}`;
}

// The activation record, in the Personal home: Dream's statement that the program may identify itself for real requests, with the contact URL if there
// is one and whether that route is monitored, both stated truthfully. Absent or malformed means INACTIVE. A record never makes a route monitored: it
// only says whether it is. (`evidence` is free text for the person's own record; nothing reads it as proof.)
export function identifierStatus(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return { active: false, reason: 'no-activation-record' };
  if (typeof record.activatedAt !== 'string' || Number.isNaN(Date.parse(record.activatedAt))) return { active: false, reason: 'record-has-no-activation-date' };
  if (typeof record.contactRouteMonitored !== 'boolean') return { active: false, reason: 'record-does-not-state-whether-the-route-is-monitored' };
  if (record.contactUrl !== undefined && record.contactUrl !== null && typeof record.contactUrl !== 'string') return { active: false, reason: 'record-contact-url-malformed' };
  const contactUrl = record.contactUrl || null;
  if (!contactUrl && record.contactRouteMonitored) return { active: false, reason: 'monitored-route-without-a-contact-url' };
  return { active: true, contactUrl, contactRouteMonitored: record.contactRouteMonitored };
}

// The identifier for requests to a source with the given reviewed requirement, or a refusal. `version` is the program's version.
export function userAgentFor(record, version, requirement) {
  const st = identifierStatus(record);
  if (!st.active) throw new IdentifierRefused('inactive', st.reason);
  if (requirement === 'product-only') return buildProductAgent(version);
  if (requirement === 'contact-url') { if (!st.contactUrl) throw new IdentifierRefused('contact-url-required'); return buildUserAgent({ version, contactUrl: st.contactUrl }); }
  if (requirement === 'monitored-contact') {
    if (!st.contactUrl) throw new IdentifierRefused('contact-url-required');
    if (st.contactRouteMonitored !== true) throw new IdentifierRefused('monitored-contact-required', 'the recorded route is not monitored');
    return buildUserAgent({ version, contactUrl: st.contactUrl });
  }
  throw new IdentifierRefused('identification-requirement-unresolved');
}
