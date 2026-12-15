// U2 corrections (review of PR #68, findings A to C): the reading-only sections in a real browser. Used by RB-1 (CI, the actual build and Chrome)
// with a running session whose memory the checks change directly (session.transient, session.refreshInfo): the same state a withdrawal, a
// suspension, a narrowing or a Refresh leaves, without any request. Fictional stories only. The page is asked to check at once through its
// Back/Forward handler (a pageshow event with persisted: true), instead of waiting for its 15-second poll.
import assert from 'node:assert/strict';

export async function readingBrowserChecks({ browser, base, session, sourceId, stop = null, log = () => {} }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(u => !String(u).startsWith(base), r => r.abort());
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
  const text = () => page.evaluate(() => document.body.innerText);
  const poke = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  const gone = (t, timeout = 6000) => page.waitForFunction(x => !document.body.innerText.includes(x), t, { timeout });
  const shown = (t, timeout = 8000) => page.waitForFunction(x => document.body.innerText.includes(x), t, { timeout });
  const keep = session.transient.slice(); assert.ok(keep.length >= 2, 'two reading-only stories to work with');
  const [one, two] = keep, done = [];
  const reset = async () => { session.transient = keep.slice(); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await poke(); await shown(one.title); await shown(two.title); };
  try {
    // A1: a story withdrawn while the bar's Details is open goes at once; Details stays open, and the other story stays.
    await page.goto(base + '/', { waitUntil: 'load' }); await shown(two.title);
    await page.locator('.pbar details summary').click(); assert.equal(await page.evaluate(() => document.querySelector('.pbar details').open), true);
    session.transient = keep.filter(x => x !== two); await poke(); await gone(two.title);
    assert.equal(await page.evaluate(() => document.querySelector('.pbar details').open), true, 'A1: Details stays open'); assert.ok((await text()).includes(one.title), 'A1: the other story stays');
    assert.match(await page.locator('[data-ro-announce]').first().textContent(), /no longer available here and was removed/, 'A1: the removal is announced');
    await page.locator('.pbar details summary').click(); await reset(); done.push('A1 withdrawn while Details open');
    // A2: the keyboard is in the section. Withdrawing another story keeps the focus where it is; withdrawing the focused story moves it to the heading.
    await page.locator(`[data-ro-item] [data-save-link="${one.id}"]`).focus();
    session.transient = keep.filter(x => x !== two); await poke(); await gone(two.title);
    assert.equal(await page.evaluate(id => document.activeElement && document.activeElement.getAttribute('data-save-link') === id, one.id), true, 'A2: the focus stays on the story being read');
    session.transient = []; await poke(); await gone(one.title);
    assert.equal(await page.evaluate(() => !!document.activeElement && document.activeElement.matches('h1, h2') && /Read now/.test(document.activeElement.textContent)), true, 'A2: the focus moves to the heading, not to the page');
    await reset(); done.push('A2 withdrawn while the keyboard is in the section');
    // A3: narrowing. An excerpt that stops being permitted is not left on screen while Details is open.
    const EXC = 'Fictional excerpt that stops being permitted';
    one.excerpt = EXC; await poke(); await shown(EXC);
    await page.locator('.pbar details summary').click(); one.excerpt = ''; await poke(); await gone(EXC);
    await page.locator('.pbar details summary').click(); await poke(); await shown(one.title); assert.ok(!(await text()).includes(EXC), 'A3: the story returns without the excerpt'); done.push('A3 narrowed while Details open');
    // B1: an older answer arriving after a newer removal does not bring the story back.
    const extra = { ...one, id: `${one.id}-extra`, title: 'Fictional story that is withdrawn before its answer arrives' };
    let release, held = 0; const gate = new Promise(r => { release = r; });
    await page.route('**/api/reading-now?variant=lead', async rt => { const resp = await rt.fetch(); if (held++ === 0) await gate; await rt.fulfill({ response: resp }); });
    session.transient = [...keep, extra]; await poke(); await page.waitForTimeout(700);   // asked for while the extra story existed: held
    session.transient = keep.slice(); await poke(); await page.waitForTimeout(1200);
    release(); await page.waitForTimeout(1500); assert.ok(!(await text()).includes(extra.title), 'B1: the older answer is not shown'); await page.unroute('**/api/reading-now?variant=lead');
    await reset(); done.push('B1 older answer after a removal');
    // B3: Back after a withdrawal: the restored page does not show the withdrawn story (from the back-forward cache or not).
    await page.goto(base + '/live/', { waitUntil: 'load' }); await shown(two.title); await page.goto(base + '/', { waitUntil: 'load' });
    session.transient = keep.filter(x => x !== two); await page.goBack({ waitUntil: 'load' }); await poke(); await gone(two.title);
    assert.equal(new URL(page.url()).pathname, '/live/'); await page.goto(base + '/', { waitUntil: 'load' }); await reset(); done.push('B3 Back after a withdrawal');
    // C: Reading now's panel facts follow the session after an in-place update, with the same stories.
    await page.goto(base + '/live/', { waitUntil: 'load' }); await shown(one.title);
    const ri = session.refreshInfo[sourceId], next = new Date(Date.now() + 47 * 60_000).toISOString();
    session.refreshInfo[sourceId] = { ...(ri || {}), status: 'skipped', reason: 'minimum interval', nextAllowedAt: next }; await poke();
    await page.waitForFunction(() => /Next possible after/.test((document.querySelector('[data-ro-facts]') || {}).innerText || ''), null, { timeout: 6000 });
    if (ri === undefined) delete session.refreshInfo[sourceId]; else session.refreshInfo[sourceId] = ri; done.push('C panel facts in place');
    // B4: an unusable answer (the configuration cannot be used) ends the stories honestly.
    await page.goto(base + '/', { waitUntil: 'load' }); await shown(one.title);
    const unusable = rt => rt.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"configuration-unusable"}' });
    await page.route('**/api/state', unusable); await page.route('**/api/reading-now**', unusable); await poke();
    await shown('could not confirm what may be shown'); assert.ok(!(await text()).includes(one.title) && !(await text()).includes(two.title), 'B4: no story is left');
    await page.unroute('**/api/state'); await page.unroute('**/api/reading-now**'); done.push('B4 unusable answer');
    // B5: a different session (a restart) ends the stories from before; the page says to reload.
    await page.goto(base + '/', { waitUntil: 'load' }); await shown(one.title);
    await page.route('**/api/state', async rt => { const resp = await rt.fetch(); const j = await resp.json(); j.instance = 'another-session'; await rt.fulfill({ response: resp, body: JSON.stringify(j) }); });
    await poke(); await shown('was restarted since this page was opened'); assert.ok(!(await text()).includes(one.title), 'B5: nothing from the earlier session');
    await page.unroute('**/api/state'); done.push('B5 restart');
    // B2: an answer that left before the program stopped is not shown after it.
    if (stop) {
      await page.goto(base + '/', { waitUntil: 'load' }); await shown(one.title);
      const last = { ...one, id: `${one.id}-last`, title: 'Fictional story read just before the program stopped' };
      let rel2; const gate2 = new Promise(r => { rel2 = r; });
      await page.route('**/api/reading-now?variant=lead', async rt => { const resp = await rt.fetch(); await gate2; await rt.fulfill({ response: resp }); });
      session.transient = [...keep, last]; await poke(); await page.waitForTimeout(700);
      await stop(); await poke(); await shown('Observable Personal is not running. Stories from reading-only sources were only in memory');
      rel2(); await page.waitForTimeout(1500); const t = await text();
      assert.ok(!t.includes(last.title) && !t.includes(one.title), 'B2: nothing comes back after the stop'); assert.ok(/Observable Personal is not running\. Stories from reading-only sources/.test(t), 'B2: the page still says why');
      done.push('B2 answer after the stop');
    }
    assert.deepEqual(errors, [], 'no script error');
    log(`READING-NOW browser checks passed: ${done.join('; ')}`);
    return done;
  } finally { if (!stop) session.transient = keep.slice(); await ctx.close(); }
}
