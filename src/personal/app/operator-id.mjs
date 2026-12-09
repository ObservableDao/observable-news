// P5A: the operator identifier (the User-Agent) for a future Personal fetcher. Format accepted in principle on 8 December 2026:
//   ObservablePersonal/<version> (+<project-contact-URL>)
// The identifier is INACTIVE until a record in the Personal home says that its contact route exists, is monitored and satisfies the archived
// requirements. With no such record (the case today) the fetcher cannot be constructed: it fails closed. Nothing here creates a contact route,
// an address or an account, and no contact address is built into the program.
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

// The activation record: Dream's statement, in the Personal home, that the three conditions hold. Absent, malformed or with any condition false
// means INACTIVE. (`evidence` is free text for the person's own record; nothing reads it as proof.)
export function identifierStatus(record) {
  if (!record || typeof record !== 'object') return { active: false, reason: 'no-activation-record' };
  if (typeof record.contactUrl !== 'string') return { active: false, reason: 'record-has-no-contact-url' };
  for (const k of ['routeExists', 'routeMonitored', 'meetsArchivedRequirements']) if (record[k] !== true) return { active: false, reason: `${k}-not-confirmed` };
  if (typeof record.activatedAt !== 'string' || Number.isNaN(Date.parse(record.activatedAt))) return { active: false, reason: 'record-has-no-activation-date' };
  return { active: true, contactUrl: record.contactUrl };
}

// The identifier for a run, or a refusal. `version` is the program's version.
export function activeUserAgent(record, version) {
  const st = identifierStatus(record);
  if (!st.active) throw new IdentifierRefused('inactive', st.reason);
  return buildUserAgent({ version, contactUrl: st.contactUrl });
}
