// The home page with nothing kept: the approved front page ("refined A", 17 December 2026). Renderer level, fictional data only: the balanced
// selection by publisher and publication time, full attribution once per story, the pass-through lane's own column, and the empty, partial and
// full reading states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderReadingNow, frontSelection, itemKey, laneKey, LEAD_MAX, FRONT_GRID, FRONT_PER_PUBLISHER, FRONT_LANE_MAX } from '../src/personal/app/reading-now.mjs';

const NOW = Date.parse('2026-12-17T21:40:00Z');
const story = (id, pub, minsAgo, extra = {}) => ({ id, title: `Fictional headline ${id}`, url: `https://${pub}.example/${id}`, excerpt: '', sourceName: `${pub} feed`, sectionHtml: '', attribution: `Source: Fictional ${pub}`, publishedAt: NOW - minsAgo * 60_000, saved: false, ...extra });
const LOGO = 'https://img.lane-fictional.example/branding/logo.gif';
const lane = (n, branding = { state: 'shown', url: LOGO }) => ({ id: 'lanefic', name: 'Lane Fictional', credit: 'Lane Fictional News (https://www.lane-fictional.example/news)', homepage: null, branding,
  items: Array.from({ length: n }, (_, i) => ({ id: `lanefic:${i + 1}:x`, title: `Lane story ${i + 1}`, description: `Lane description ${i + 1}, whole.`, url: `https://www.lane-fictional.example/news/${i + 1}`, partial: false })) });

test('HF-1 balance: the newest story leads; publishers take turns, at most two each, so one publishing many at once cannot fill the column', () => {
  // A publishes six at once (newest), B and C two each, D one.
  const items = [...Array.from({ length: 6 }, (_, i) => story(`a${i}`, 'alpha', i)), story('b0', 'beta', 10), story('b1', 'beta', 20), story('c0', 'gamma', 15), story('c1', 'gamma', 30), story('d0', 'delta', 40)];
  const { lead, grid, more } = frontSelection(items);
  assert.equal(lead.id, 'a0', 'the newest leads');
  assert.equal(grid.length, FRONT_GRID);
  const per = grid.reduce((m, x) => ({ ...m, [x.attribution]: (m[x.attribution] || 0) + 1 }), {});
  assert.ok(Object.values(per).every(c => c <= FRONT_PER_PUBLISHER), JSON.stringify(per));
  assert.deepEqual(grid.map(x => x.id), ['a1', 'b0', 'c0', 'd0', 'a2', 'b1'], 'turns by each publisher\'s newest, then the next round');
  assert.equal(1 + grid.length + more.length, LEAD_MAX, 'eight on the home page in all');
  assert.deepEqual(more.map(x => x.id), ['a3'], 'the rest, newest first');
  // Only permitted metadata decides: the same stories with different wording are selected the same way.
  assert.deepEqual(frontSelection(items.map(x => ({ ...x, title: `${x.title} (reworded)` }))).grid.map(x => x.id), grid.map(x => x.id));
  // No publication time: hand-over order, after the dated stories.
  assert.equal(frontSelection([story('u', 'alpha', 0, { publishedAt: null }), story('v', 'beta', 5)]).lead.id, 'v');
});

test('HF-2 the full state: lead, grid and per-publisher list beside the lane column; attribution once per story; bookmarks; Details', () => {
  const items = [...Array.from({ length: 5 }, (_, i) => story(`a${i}`, 'alpha', i)), story('b0', 'beta', 10)];
  const r = renderReadingNow({ variant: 'lead', items, lanes: [lane(12)], now: NOW });
  const html = r.html, main = html.slice(0, html.indexOf('<aside class="rf-side"')), side = html.slice(html.indexOf('<aside class="rf-side"'));
  assert.equal(r.count, 6);
  assert.match(html, /<h1 id="ro-h" class="ro-title">Read now<\/h1>/, 'one page heading');
  for (const x of items) { assert.ok(main.includes(`data-ro-item="${itemKey(x)}"`), x.id); assert.equal(main.split(`Source: Fictional ${x.id.startsWith('a') ? 'alpha' : 'beta'}`).length - 1 >= 1, true); }
  assert.equal((main.match(/data-attribution/g) || []).length, 6, 'the reviewed attribution once per story');
  assert.match(main, /<section class="rf-more" aria-label="More from Fictional alpha"><h3 class="rf-more-h">More from Fictional alpha<\/h3>/);
  assert.equal((main.match(/class="ro-save rf-save"/g) || []).length, 6, 'a bookmark on every story');
  assert.match(main, /<details class="rf-about rf-about-main"><summary><span>About these headlines<\/span><\/summary>[\s\S]*From your reading-only sources · not kept/);
  // The lane column: credited, its feed's own image, the first eight whole and in order, the rest on Reading now, every item keyed.
  assert.match(side, /<h2 id="rf-lane-0" class="rf-lane-h"><a class="hl" href="https:\/\/www\.lane-fictional\.example\/news" rel="noreferrer">Lane Fictional News<\/a><\/h2>/);
  assert.match(side, new RegExp(`<img class="rf-lane-img" src="${LOGO.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}" alt="Lane Fictional News, the feed's own image" referrerpolicy="no-referrer"`));
  assert.equal((side.match(/<li class="rf-lane-item"/g) || []).length, FRONT_LANE_MAX);
  for (let i = 1; i < FRONT_LANE_MAX; i++) assert.ok(side.indexOf(`Lane story ${i}<`) < side.indexOf(`Lane story ${i + 1}<`), `order ${i}`);
  assert.ok(side.includes('Lane description 1, whole.'));
  const L = lane(12); for (const x of L.items.slice(0, FRONT_LANE_MAX)) assert.ok(side.includes(`data-ro-item="${laneKey(L, x)}"`));
  assert.match(side, /Continue with all 12 Lane Fictional News stories/);
  assert.match(side, /About Lane Fictional News here[\s\S]*the feed's own Lane Fictional News branding, loaded from Lane Fictional News; article images are not loaded/);
  assert.doesNotMatch(side, /\/go\/|data-save-link|<time/, 'lane: direct links, no Save link or date');
  assert.match(html, /<nav class="rf-jump" aria-label="On this page"><a href="#ro-h"><span>Top stories<\/span><\/a><a href="#rf-lane"><span>Lane Fictional News · 12<\/span><\/a><\/nav>/, 'the phone jump bar');
});

test('HF-3 partial and empty states: stories only, lane only, a withheld lane, and nothing at all', () => {
  const only = renderReadingNow({ variant: 'lead', items: [story('a0', 'alpha', 1)], now: NOW }).html;
  assert.match(only, /class="ro ro-lead rf rf-no-lane"/); assert.doesNotMatch(only, /rf-side|rf-jump/, 'stories only: no lane column, no jump bar');
  const laneOnly = renderReadingNow({ variant: 'lead', items: [], lanes: [lane(3)], now: NOW });
  assert.equal(laneOnly.count, 0); assert.match(laneOnly.html, /class="ro ro-lead rf rf-lane-only"/); assert.match(laneOnly.html, /<aside class="rf-side"/); assert.doesNotMatch(laneOnly.html, /rf-main|rf-jump/);
  assert.match(laneOnly.html, /Open Lane Fictional News in Reading now/, 'all shown: the link says open, not continue');
  const withheld = renderReadingNow({ variant: 'lead', items: [story('a0', 'alpha', 1)], lanes: [{ ...lane(0), branding: { state: 'withheld' } }], now: NOW }).html;
  assert.match(withheld, /stories are not shown: the branding in its feed is not the reviewed branding/); assert.doesNotMatch(withheld, /<img|rf-lane-item/);
  const none = renderReadingNow({ variant: 'lead', items: [], lanes: [], now: NOW, next: NOW + 1800_000 }).html;
  assert.match(none, /Nothing to read yet[\s\S]*data-personal-refresh/); assert.doesNotMatch(none, /rf-cols/);
});

test('HF-4 the lead headline takes a size step by length; the wording is never changed or cut', () => {
  for (const [n, cls] of [[40, 'rf-h rf-h-lead"'], [89, 'rf-h rf-h-lead rf-long"'], [140, 'rf-h rf-h-lead rf-xlong"']]) {
    const title = 'W'.repeat(n), html = renderReadingNow({ variant: 'lead', items: [story('a0', 'alpha', 1, { title })], now: NOW }).html;
    assert.ok(html.includes(`<h2 class="${cls}><a class="hl" href="/go/a0">${title}</a></h2>`), String(n));
  }
});
