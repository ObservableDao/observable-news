// Test-only TLS certificates, made at test time (no key is ever committed). Not itself a test file.
// A throwaway certificate authority and one server certificate for a FICTIONAL host name, both valid for a day around now, so a local TLS
// server can present a certificate the client validates normally (chain and host name), once the test has added this CA to the trusted set.
// A minimal DER (X.509 v3) encoder over node:crypto: EC P-256 keys, ECDSA with SHA-256.
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';

const len = n => n < 0x80 ? Buffer.from([n]) : (() => { const b = []; while (n) { b.unshift(n & 0xff); n >>= 8; } return Buffer.from([0x80 | b.length, ...b]); })();
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...x) => tlv(0x30, Buffer.concat(x));
const set = (...x) => tlv(0x31, Buffer.concat(x));
const int = buf => tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf);
const oid = s => { const p = s.split('.').map(Number), out = [40 * p[0] + p[1]]; for (const v of p.slice(2)) { const b = [v & 0x7f]; let x = v >> 7; while (x) { b.unshift(0x80 | (x & 0x7f)); x >>= 7; } out.push(...b); } return tlv(0x06, Buffer.from(out)); };
const utf8 = s => tlv(0x0c, Buffer.from(s, 'utf8'));
const time = d => { const s = d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(s.slice(2))) : tlv(0x18, Buffer.from(s)); };
const bits = buf => tlv(0x03, Buffer.concat([Buffer.from([0]), buf]));
const octets = buf => tlv(0x04, buf);
const explicit = (n, body) => tlv(0xa0 + n, body);
const name = cn => seq(set(seq(oid('2.5.4.3'), utf8(cn))));
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const ext = (id, critical, value) => seq(oid(id), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), octets(value));
const pem = (label, der) => `-----BEGIN ${label}-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;

function certificate({ subject, issuer, publicKey, signingKey, ca, dnsName }) {
  const now = Date.now();
  const extensions = [ext('2.5.29.19', true, ca ? seq(tlv(0x01, Buffer.from([0xff]))) : seq())];
  if (ca) extensions.push(ext('2.5.29.15', true, tlv(0x03, Buffer.from([0x01, 0x06]))));                 // keyCertSign, cRLSign
  if (dnsName) extensions.push(ext('2.5.29.17', false, seq(tlv(0x82, Buffer.from(dnsName)))));          // subjectAltName: dNSName
  const tbs = seq(explicit(0, int(Buffer.from([2]))), int(randomBytes(12)), ECDSA_SHA256, name(issuer),
    seq(time(new Date(now - 86_400_000)), time(new Date(now + 86_400_000))), name(subject),
    publicKey.export({ type: 'spki', format: 'der' }), explicit(3, seq(...extensions)));
  return seq(tbs, ECDSA_SHA256, bits(sign('sha256', tbs, signingKey)));
}

// { caPem, certPem, keyPem } for `host`. The CA's private key is discarded once the server certificate is signed.
export function makeTestTls(host) {
  const ca = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), leaf = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const caName = 'Observable offline test CA (not trusted anywhere else)';
  const caDer = certificate({ subject: caName, issuer: caName, publicKey: ca.publicKey, signingKey: ca.privateKey, ca: true });
  const leafDer = certificate({ subject: host, issuer: caName, publicKey: leaf.publicKey, signingKey: ca.privateKey, ca: false, dnsName: host });
  return { caPem: pem('CERTIFICATE', caDer), certPem: pem('CERTIFICATE', leafDer), keyPem: leaf.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}
