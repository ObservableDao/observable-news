// Regression tests: outbound requests and redirects never reach loopback,
// private, link-local, metadata or other special-purpose destinations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { unsafeAddress, checkUrl, guardedLookup } from '../src/ingest/netguard.mjs';
import { createFetcher, guardedFetch } from '../src/ingest/fetcher.mjs';

test('N1 special-purpose IPv4 addresses are refused, public ones allowed', () => {
  for (const ip of ['127.0.0.1', '127.255.255.254', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255'])
    assert.ok(unsafeAddress(ip), ip);
  for (const ip of ['8.8.8.8', '93.184.215.14', '151.101.1.140', '172.32.0.1', '100.128.0.1', '1.1.1.1']) assert.equal(unsafeAddress(ip), null, ip);
});

test('N2 IPv6: only global unicast is allowed; embedded IPv4 is judged by its IPv4', () => {
  for (const ip of ['::', '::1', 'fe80::1', 'fe80::1%eth0', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1',
    '::ffff:169.254.169.254', '64:ff9b::a9fe:a9fe', '64:ff9b::7f00:1', '2001:db8::1', '2001::1', '2002:7f00:1::1', '::127.0.0.1', '3fff::1', '[::1]'])
    assert.ok(unsafeAddress(ip), ip);
  for (const ip of ['2606:4700:4700::1111', '2a00:1450:4009:81f::200e', '::ffff:8.8.8.8']) assert.equal(unsafeAddress(ip), null, ip);
});

test('N3 URLs: local names, IP tricks, odd ports and schemes are refused before any request', () => {
  const bad = ['http://localhost/feed', 'http://LOCALHOST./feed', 'http://api.localhost/', 'http://printer.local/', 'http://metadata.google.internal/',
    'http://router.home.arpa/', 'http://intranet/feed', 'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/',
    'http://0177.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/',
    'https://example.org:8443/feed', 'http://example.org:22/', 'ftp://example.org/', 'file:///etc/passwd', 'http://user:pw@example.org/', 'javascript:alert(1)'];
  for (const u of bad) assert.ok(checkUrl(u), u);
  for (const u of ['https://www.example.org/feed.xml', 'http://news.example.co.uk/rss', 'https://example.org:443/x', 'https://93.184.215.14/feed'])
    assert.equal(checkUrl(u), null, u);
});

// A fake web that records every request it receives.
function fakeWeb(routes) {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    const r = routes[url];
    if (r === undefined) return new Response('not found', { status: 404 });
    return new Response(r.body ?? null, { status: r.status, headers: r.headers || {} });
  };
  return { requests, fetcher: createFetcher({ fetchImpl }) };
}

test('N4 a redirect to loopback, metadata or a private address is not followed, and nothing is sent there', async () => {
  for (const target of ['http://127.0.0.1/admin', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://192.168.0.1/', 'http://localhost/', 'http://2130706433/']) {
    const { requests, fetcher } = fakeWeb({
      'https://news.example.org/robots.txt': { status: 200, body: 'User-agent: *\nAllow: /' },
      'https://news.example.org/feed.xml': { status: 302, headers: { location: target } },
    });
    const r = await fetcher.get('https://news.example.org/feed.xml');
    assert.equal(r.status, 'blocked', target);
    assert.match(r.code, /unsafe destination/);
    assert.deepEqual(requests, ['https://news.example.org/robots.txt', 'https://news.example.org/feed.xml'], target); // no robots.txt or request to the target
  }
});

test('N5 an unsafe starting URL sends no request at all, not even for robots.txt', async () => {
  const { requests, fetcher } = fakeWeb({});
  const r = await fetcher.get('http://10.0.0.5/feed.xml');
  assert.equal(r.status, 'blocked');
  assert.deepEqual(requests, []);
});

test('N6 a robots.txt redirect to an unsafe destination counts as "disallow everything"', async () => {
  const { requests, fetcher } = fakeWeb({ 'https://news.example.org/robots.txt': { status: 301, headers: { location: 'http://127.0.0.1/robots.txt' } } });
  const r = await fetcher.get('https://news.example.org/feed.xml');
  assert.equal(r.status, 'blocked');
  assert.deepEqual(requests, ['https://news.example.org/robots.txt']);
});

test('N7 DNS answers are checked at connect time: any non-public address refuses the host', async () => {
  const fake = answers => (host, opts, cb) => cb(null, answers);
  const run = (answers, opts = {}) => new Promise(res => guardedLookup(fake(answers))('feeds.example.org', opts, (err, addr) => res({ err, addr })));
  assert.equal((await run([{ address: '10.0.0.7', family: 4 }])).err.code, 'EUNSAFEDEST');
  assert.equal((await run([{ address: '93.184.215.14', family: 4 }, { address: '127.0.0.1', family: 4 }])).err.code, 'EUNSAFEDEST'); // mixed answers
  assert.equal((await run([{ address: '::ffff:192.168.1.1', family: 6 }])).err.code, 'EUNSAFEDEST');
  const ok = await run([{ address: '93.184.215.14', family: 4 }]);
  assert.equal(ok.err, null); assert.equal(ok.addr, '93.184.215.14');
  const all = await run([{ address: '2606:4700:4700::1111', family: 6 }], { all: true });
  assert.deepEqual(all.addr, [{ address: '2606:4700:4700::1111', family: 6 }]);
});

test('N8 the real transport never connects to a local server, by name or by address', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => { hits++; res.end('secret'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, 'http://127.0.0.1/', 'http://localhost/']) {
      await assert.rejects(guardedFetch(url), e => e.code === 'EUNSAFEDEST', url);
    }
    // A public-looking name that resolves to loopback is refused at lookup, before connecting.
    const rebinding = guardedLookup((host, opts, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    await assert.rejects(guardedFetch('http://feeds.example.org/', { lookup: rebinding }), e => e.code === 'EUNSAFEDEST');
    // The same through the fetcher reports "blocked", not a generic error.
    const f = createFetcher({ fetchImpl: (url, o) => guardedFetch(url, { ...o, lookup: rebinding }) });
    const r = await f.get('http://feeds.example.org/feed.xml');
    assert.equal(r.status, 'blocked');   // robots.txt unreachable for an unsafe host means disallow everything
  } finally { server.close(); }
  assert.equal(hits, 0);
});
