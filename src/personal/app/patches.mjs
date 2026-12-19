// P3: the small, asserted patches the Personal build applies to its COPY of the site (never to the tracked Public files), plus the Personal-only
// script. A patch whose anchor is missing stops the build, so a change to the Public layout cannot silently drop a Personal control.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BAR_INNER } from './frame.mjs';

export const PERSONAL_CSS = `.personal-page .saved-row{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-start;min-width:0}
.personal-page .row{display:flex;flex-wrap:wrap;gap:12px}
.personal-page .tap,.personal-page .toggle,.personal-page .btnk{min-height:44px;min-width:44px;padding:8px 14px;cursor:pointer}
.personal-page .saved-row a.hD{display:inline-block;padding:4px 0}
.personal-page .confirm{flex:1 0 100%;box-sizing:border-box;margin:4px 0 0;padding:10px 0 10px 14px;border-left:3px solid var(--ink)}
.personal-page .confirm[hidden]{display:none}
.personal-page .confirm p{margin:0 0 8px}
.personal-page .code{font-family:ui-monospace,Menlo,Consolas,monospace}
.personal-page .saved-row>*{min-width:0;max-width:100%}
.personal-page input[type=url]{box-sizing:border-box;max-width:100%;min-width:0;width:100%}
.personal-page{overflow-wrap:anywhere}
.pbar{background:var(--bg);color:var(--ink2);border-bottom:1px solid var(--rule);font-size:13px;line-height:1.4}
.pbar-in{position:relative;display:flex;flex-wrap:nowrap;align-items:center;gap:6px 16px;min-height:44px;padding-top:4px;padding-bottom:4px}
.pbar-meta{flex:1 1 auto;min-width:0;margin:0;color:var(--ink2)}
.pbar-status{flex:0 1 auto;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;justify-content:flex-end;gap:2px 12px;text-align:right}
.pbar-short{color:var(--ink);font-weight:600}
.pbar-flag{color:var(--vert);font-weight:700}
.pbar-flag[data-level="warn"]::before{content:"";display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:50%;background:var(--ver);vertical-align:1px}
.pbar-flag[data-level="info"]{color:var(--ink2);font-weight:600}
.pbar-flag[hidden],.pbar-panel [hidden]{display:none}
.pbar-more{flex:none}
.pbar-more>summary{display:inline-flex;align-items:center;min-height:32px;padding:0 2px;cursor:pointer;list-style:none;font-weight:600;color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.pbar-more>summary::-webkit-details-marker{display:none}
.pbar-more>summary:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.pbar-panel{position:absolute;z-index:60;top:100%;right:40px;width:min(440px,calc(100vw - 32px));box-sizing:border-box;max-height:70vh;overflow:auto;margin-top:1px;padding:12px 16px;background:var(--bg);color:var(--ink2);border:1px solid var(--rule);border-top:2px solid var(--ink);box-shadow:0 8px 24px rgba(0,0,0,.12);font-size:14px;text-align:left}
.pbar-panel p{margin:0 0 6px;white-space:pre-line}
.pbar-panel p:last-child{margin-bottom:0}
.pbar-state{color:var(--ink);font-weight:700}
.pbar-warn{padding-left:10px;border-left:3px solid var(--vert);color:var(--ink);font-weight:600}
.pbar-panel a{color:var(--ink);font-weight:600;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.pbar-roo{padding-top:6px;border-top:1px solid var(--rule)}
.pbar-roo-off,.roo-off{margin-left:6px;min-height:32px;padding:4px 12px;font:inherit;font-weight:600;color:var(--ink);background:var(--bg);border:1px solid var(--ink);border-radius:2px;cursor:pointer}
.pbar-roo-off:focus-visible,.roo-off:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.pbar-roo-off[aria-disabled="true"],.roo-off[aria-disabled="true"]{opacity:.6;cursor:default}
.pbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;min-width:44px;padding:0 14px;border:0;border-radius:0;background:var(--ink);color:var(--bg);font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.pbtn:hover{text-decoration:underline;text-underline-offset:3px}
.pbtn:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
.pbtn[aria-disabled="true"]{opacity:.75;cursor:progress;text-decoration:none}
.pbtn-i{flex:none}
.pbtn[aria-disabled="true"] .pbtn-i{animation:pspin 1.2s linear infinite}
@keyframes pspin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.pbtn[aria-disabled="true"] .pbtn-i{animation:none}}
.pbar-note{margin:0;padding-bottom:8px;font-size:13px;color:var(--ink2)}
.plabel{display:inline-block;font-family:'DM Sans Variable','DM Sans',system-ui,sans-serif;font-style:normal;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;line-height:1.2;color:var(--ink);border-top:2px solid var(--ver);padding-top:2px;vertical-align:baseline}
.utility.no-phone{display:none !important}
.msec.msec-none{display:none !important}
.roundups-m,#roundups{display:none !important}
.latest-ro{margin:0 0 8px}
@media (max-width:640px){
.pbar-in{gap:4px 10px;min-height:48px}
.pbar-meta{display:none}
.pbar-status{flex:1 1 auto;justify-content:flex-start;text-align:left}
.pbar-panel{left:16px;right:16px;width:auto}
.pbtn{padding:0 12px;min-height:40px}
.mhead .mhead-in{grid-template-columns:minmax(0,1fr) auto;height:48px;gap:12px}
.mhead .mhead-brand{justify-self:start;justify-content:flex-start;gap:8px}
.mhead .mhead-brand .plabel{font-size:11px}
.mhead .mhead-date{justify-self:end;font-size:12.5px;color:var(--ink3);white-space:nowrap}
}
@media (max-width:359px){.mhead .mhead-date{display:none}}
.personal-page .prose a.btnk{color:var(--bg);text-decoration:none}
.personal-page .prose a.btnl{color:var(--ink);text-decoration:none}
.personal-page .prose a.btnk:hover,.personal-page .prose a.btnl:hover{text-decoration:underline;text-underline-offset:4px}
.personal-page .prose a.hD{color:var(--ink);text-decoration:none}
.personal-page .prose a.hD:hover{text-decoration:underline;text-underline-offset:4px}
.personal-page .prose p.row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.personal-page .prose .toggle{color:var(--ink)}
.personal-page .prose .saved-row{color:var(--ink2)}
.personal-page .prose ul.stack{list-style:none;padding-left:0}
html.obs-applying main{opacity:.6;transition:opacity .2s}
.pnote{pointer-events:none;position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:70;max-width:560px;margin:0 auto;padding:12px 16px;background:var(--ink);color:var(--bg);border-left:4px solid var(--ver);font-size:15px;line-height:1.4;box-shadow:0 2px 10px rgba(0,0,0,.25)}
.pnote[data-bad]{border-left-color:#ff6448;font-weight:600}
@media (min-width:641px){.pnote{bottom:24px}}
.latest-main{min-width:0}
.search-ro{margin:4px 0 0}
/* U2: reading-only stories (Read now on the home page, Reading now). Same type scale and palette as the editorial pages. */
.ro-title,.ro-h{font-family:'Crimson Text',Georgia,serif;margin:0;color:var(--ink)}
.ro-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 16px;padding-bottom:10px;border-bottom:2px solid var(--ink)}
.ro-title{font-size:44px;font-weight:700;line-height:1.04;letter-spacing:-.012em}
.ro-title-s{font-size:28px;line-height:1.1}
.ro-label{margin:0;font-size:14px;line-height:1.4;color:var(--ink3)}
.ro-list{list-style:none;margin:0;padding:0}
.ro-lane{margin-top:28px;padding-top:12px;border-top:2px solid var(--ink)}
.ro-lane-h{margin:0 0 4px;font-size:1.05rem;font-weight:700}
.ro-lane-list{list-style:none;margin:0;padding:0}
.ro-lane-item{padding:14px 0;border-bottom:1px solid var(--rule)}
.ro-lane-t{margin:0;font-size:1.05rem;line-height:1.35}
.ro-lane-d{margin:6px 0 0;color:var(--ink2)}
.ro-lane-n,.ro-lane-p{margin:4px 0 0}
.ro-lane-b{margin:4px 0 0}.ro-lane-b img{display:block;max-height:60px;max-width:240px;height:auto}
/* The home page with nothing kept: the approved front page ("refined A", 17 December 2026). Editorial lead and two columns of headlines beside
   a pass-through lane's own column; technical wording in Details. Theme colours only (light and dark). */
.home-cols.solo:has(.rf){max-width:none}
.rf>.ro-title{margin:0 0 14px;font-family:'DM Sans Variable','DM Sans',system-ui,sans-serif;line-height:1.3;font-size:12.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--vert)}
.rf-cols{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:56px;align-items:start}
.rf-no-lane .rf-cols,.rf-lane-only .rf-cols{grid-template-columns:minmax(0,1fr)}
.rf-no-lane .rf-main{max-width:920px}
.rf-main,.rf-side{min-width:0}
.rf .ro-item{display:flex;align-items:flex-start;gap:8px;padding:0;border:0}
.rf-body{flex:1 1 auto;min-width:0}
.rf-lead{padding:22px 0 28px}
.rf-kick{margin:0;font-size:11.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--vert)}
.rf-kick a{color:inherit}
.rf-h{margin:6px 0 0;font-family:'Crimson Text',Georgia,serif;font-size:25px;font-weight:600;line-height:1.12;color:var(--ink)}
.rf-h-lead{margin-top:10px;font-size:56px;font-weight:700;line-height:1;letter-spacing:-.015em}
.rf-h a,.rf-row-h,.rf-lane-t a{color:var(--ink);text-decoration:none}
.rf-h a:hover,.rf-row-h:hover,.rf-lane-t a:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.rf-h a:focus-visible,.rf-row-h:focus-visible,.rf-lane-t a:focus-visible,.rf-credit:focus-visible,.rf-about summary:focus-visible,.rf-jump a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.rf-meta{margin:8px 0 0;font-size:12.5px;line-height:1.45;color:var(--ink3)}
.rf-lead .rf-meta{margin-top:14px;font-size:13.5px}
.rf-credit{color:var(--ink2);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.rf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:36px}
.rf-grid .rf-item{padding:18px 0 20px;border-top:1px solid var(--rule)}
.rf-save{flex:none;width:44px;height:44px;min-width:44px;margin:-6px -10px 0 0;padding:0;justify-content:center}
.rf-more{margin-top:28px;padding-top:12px;border-top:2px solid var(--ink)}
.rf-more-h{margin:0 0 6px;font-family:'Crimson Text',Georgia,serif;font-size:24px;font-weight:700;line-height:1.15}
.rf-more-list{list-style:none;margin:0;padding:0}
.rf .rf-row{gap:14px;padding:10px 0;border-top:1px solid var(--rule)}
.rf-row-t{flex:none;width:44px;padding-top:4px;font-size:12.5px;color:var(--ink3);font-variant-numeric:tabular-nums}
.rf-row-h{font-family:'Crimson Text',Georgia,serif;font-size:20px;font-weight:600;line-height:1.2}
.rf-row .rf-meta{margin-top:3px}
.rf-all{margin:10px 0 0}.rf-all .lnk{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.rf-about{margin-top:16px;border-top:1px solid var(--rule)}
.rf-about summary{display:flex;align-items:center;min-height:44px;cursor:pointer;list-style:none;font-size:13.5px;font-weight:600;color:var(--ink2)}
.rf-about summary::-webkit-details-marker{display:none}
.rf-about summary span{text-decoration:underline;text-underline-offset:3px}
.rf-about-in{padding:0 0 10px;font-size:13.5px;line-height:1.5;color:var(--ink2)}
.rf-about-in p{margin:0 0 8px;max-width:68ch}
.rf-side{border-top:2px solid var(--ink);padding-top:18px}
.rf-lane-head{display:flex;align-items:center;gap:16px}
.rf-lane-img{display:block;flex:none;max-height:60px;max-width:160px;height:auto;width:auto}
.rf-lane-h{margin:0;font-family:'Crimson Text',Georgia,serif;font-size:34px;font-weight:700;line-height:1}
.rf-lane-h a{color:var(--ink);text-decoration:none}
.rf-lane-sub{margin:5px 0 0;font-size:12.5px;color:var(--ink3)}
.rf-lane-list{list-style:none;margin:16px 0 0;padding:0}
.rf-lane-item{padding:14px 0;border-top:1px solid var(--rule)}
.rf-lane-t{margin:0;font-family:'Crimson Text',Georgia,serif;font-size:22px;font-weight:600;line-height:1.15}
.rf-lane-d{margin:5px 0 0;font-size:14.5px;line-height:1.5;color:var(--ink2)}
.rf-lane-only .rf-side{max-width:820px}
.rf-jump{display:none}
@media (max-width:899px){
.rf-cols{grid-template-columns:minmax(0,1fr);gap:28px}
.rf-jump{display:flex;margin:0 0 6px;border-bottom:1px solid var(--rule)}
.rf-jump a{flex:1;display:flex;align-items:center;justify-content:center;min-height:44px;font-size:14px;font-weight:600;color:var(--ink2);text-decoration:none}
.rf-jump a:first-child{color:var(--ink);box-shadow:inset 0 -2px var(--ver)}
.rf-h-lead{font-size:34px;line-height:1.04}.rf-h-lead.rf-long{font-size:28px}.rf-h-lead.rf-xlong{font-size:24px;line-height:1.12}
.rf-grid{grid-template-columns:minmax(0,1fr)}
.rf-h{font-size:22px}
.rf-lane-h{font-size:28px}.rf-lane-t{font-size:20px}.rf-lane-img{max-height:48px}
}
.mast-det{display:inline-block;text-align:right}.mast-det summary{display:inline-flex;align-items:center;min-height:44px;cursor:pointer;list-style:none;font-weight:600;color:var(--ink2)}.mast-det summary::-webkit-details-marker{display:none}.mast-det summary span{text-decoration:underline;text-underline-offset:3px}.mast-det p{margin:0;max-width:30ch;font-weight:400;color:var(--ink3)}
@media (min-width:1200px){.secbar-empty{display:none !important}}
.mast-det p{margin:0 0 6px}
/* Saved: the person's own label for a link (19 December 2026) */
.personal-page .saved-row .saved-label{flex:1 1 100%;margin-top:-8px}
.saved-label summary{display:inline-flex;align-items:center;min-height:44px;cursor:pointer;list-style:none;font-size:13.5px;font-weight:600;color:var(--ink2)}
.saved-label summary::-webkit-details-marker{display:none}
.saved-label summary span{text-decoration:underline;text-underline-offset:3px}
.saved-label form{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 12px;padding:4px 0 8px}
.saved-label label{flex:1 1 100%;font-size:13.5px;color:var(--ink2)}
.saved-label input{flex:1 1 260px;min-width:0;min-height:44px;padding:0 10px;border:1px solid var(--ink3);background:var(--bg);color:var(--ink);font:inherit}
.saved-label input:focus-visible,.saved-label button:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.saved-label button{min-height:44px;padding:0 14px;border:1.5px solid var(--ink);background:none;color:var(--ink);font-weight:600;font-size:14px;cursor:pointer}
/* Lead headline: a size step chosen by length; the wording is never changed or cut */
.rf-h-lead{font-size:clamp(40px,3.2vw + 12px,56px);text-wrap:balance}
.rf-h-lead.rf-long{font-size:clamp(34px,2.2vw + 12px,44px);line-height:1.05}
.rf-h-lead.rf-xlong{font-size:clamp(28px,1.6vw + 12px,36px);line-height:1.1}
.rf-h{text-wrap:pretty}
.ro-item{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;padding:16px 0;border-bottom:1px solid var(--rule)}
.ro-item>*{grid-column:1;min-width:0}
.ro-item>.ro-save{grid-column:2;grid-row:1 / span 4;align-self:start}
.ro-h{font-size:22px;font-weight:700;line-height:1.15}
.ro-big .ro-h{font-size:28px;line-height:1.1}
.ro-h a{color:var(--ink);text-decoration:none}
.ro-h a:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.ro-h a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.ro-meta{margin:6px 0 0;font-size:14px;line-height:1.4;color:var(--ink2)}
.ro-ex{margin:6px 0 0;max-width:68ch;font-family:'Crimson Text',Georgia,serif;font-size:18px;line-height:1.4;color:var(--ink2)}
.ro-save{display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;padding:0 10px;font-size:14px;font-weight:600;color:var(--ink2);cursor:pointer;white-space:nowrap}
.ro-save:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.ro-save:focus-visible,.ro-sum:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.ro-save[aria-pressed="true"]{color:var(--ink)}
.ro-save[aria-pressed="true"] .ro-save-i path{fill:currentColor}
.ro-save[aria-disabled="true"]{opacity:.6;cursor:progress}
.ro-all,.ro-act{margin:12px 0 0}
.ro-note{margin:12px 0 0;max-width:68ch}
.ro-empty>p{max-width:68ch;margin:8px 0 0}
.ro-band{display:flex;flex-direction:column;gap:12px}
.ro-slot-band:has([data-ro-body]:empty){display:none}
.ro-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px}
.ro-gone{margin:0;padding:12px 0;font-size:15px;line-height:1.5;color:var(--ink2)}
.ro-none>p{margin:8px 0 0}
.ro-wide{min-width:0}
.ro-page{display:grid;grid-template-columns:minmax(0,720px);gap:16px 48px}
.ro-main{min-width:0}
.ro-label-page{padding-bottom:10px;border-bottom:2px solid var(--ink)}
.ro-side{min-width:0}
.ro-panel{border:1px solid var(--rule);background:var(--bg)}
.ro-sum{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;min-height:44px;box-sizing:border-box;padding:10px 14px;cursor:pointer;list-style:none}
.ro-sum::-webkit-details-marker{display:none}
.ro-sum::after{content:"Show";margin-left:auto;font-size:13px;font-weight:600;color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.ro-panel[open] .ro-sum::after{content:"Hide"}
.ro-sum-t{font-size:12.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--ink)}
.ro-sum-s{font-size:14px;color:var(--ink2)}
.ro-panel-in{padding:0 14px 14px;font-size:14px;line-height:1.45;color:var(--ink2)}
.ro-panel-in>p{margin:0 0 8px}
.ro-facts{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;margin:8px 0 4px}
.ro-facts dt{font-weight:600;color:var(--ink)}
.ro-facts dd{margin:0}
.ro-side-h{margin:14px 0 4px;font-size:12.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--ink)}
.ro-srcs{list-style:none;margin:0;padding:0}
.ro-srcs li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;padding:6px 0;border-top:1px solid var(--rule)}
.ro-src-n{color:var(--ink);font-weight:600}
.ro-panel-in a.hl{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
@media (min-width:1200px){
.ro-page{grid-template-columns:minmax(0,720px) 320px;grid-template-areas:"main side";justify-content:start}
.ro-main{grid-area:main}
.ro-side{grid-area:side;align-self:start;position:sticky;top:16px}
.ro-sum{cursor:default}
.ro-sum::after{display:none}
}
@media (max-width:640px){
.ro-title{font-size:34px}
.ro-h{font-size:20px}
.ro-big .ro-h{font-size:24px}
.ro-grid{grid-template-columns:minmax(0,1fr)}
.ro-item{grid-template-columns:minmax(0,1fr)}
.ro-item>.ro-save{grid-column:1;grid-row:auto;justify-self:start;margin-left:-10px}
}
`;
// Loaded in the head, BEFORE site.js. The Public site keeps saved stories in the browser's own storage (key obs.saved). Personal must not keep
// publisher wording there, so this shim answers that one key from the server (a meta tag at load, in-memory afterwards), turns every change into a
// request to this computer's server (ids only), and persists nothing. Every other key (theme, density) is untouched.
export const PERSONAL_JS = String.raw`/* Observable Personal controls. Saved stories live on this computer's own server, never in browser storage. */
(function () {
  var KEY = 'obs.saved';
  function meta(n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.getAttribute('content') : ''; }
  var token = meta('obs-token'), KEPT = meta('obs-kept'), links = {}, state = {};
  try { state = JSON.parse(meta('obs-saved') || '{}') || {}; } catch (e) { state = {}; }
  try { links = JSON.parse(meta('obs-links') || '{}') || {}; } catch (e) { links = {}; }
  function api(path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-obs-token': token }, body: JSON.stringify(body || {}), credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }); }
  var proto = Storage.prototype, get = proto.getItem, set = proto.setItem, del = proto.removeItem;
  proto.getItem = function (k) { return k === KEY ? JSON.stringify(state) : get.call(this, k); };
  proto.removeItem = function (k) { if (k !== KEY) return del.call(this, k); sync({}); };
  proto.setItem = function (k, v) {
    if (k !== KEY) return set.call(this, k, v);
    var next = {}; try { next = JSON.parse(v) || {}; } catch (e) { return; }
    sync(next);
  };
  function sync(next) {
    Object.keys(state).forEach(function (id) { if (!next[id]) api('/api/bookmark', { key: id, remove: true }).catch(function () {}); });
    Object.keys(next).forEach(function (id) {
      if (state[id]) return;
      next[id].href = '/go/' + encodeURIComponent(id);
      api('/api/bookmark', { key: id }).then(function (j) { if (!j || !j.ok) { delete state[id]; document.dispatchEvent(new CustomEvent('personal-save-failed', { detail: id })); } }).catch(function () { delete state[id]; });
    });
    state = next;
  }
  document.addEventListener('DOMContentLoaded', function () {
    // The page's own status lines (Reading now, Sources) and the Personal bar's status (U1: line, detail, Refresh control) are kept apart: the bar is
    // drawn from the server's content-free frame (frame.mjs), the page lines from the plain status text.
    // Looked up each time: Reading now's panel facts (which hold one) are replaced in place (U2 corrections, finding C).
    var statuses = function () { return [].slice.call(document.querySelectorAll('[data-personal-status]')).filter(function (n) { return !n.closest('.pbar'); }); };
    var bars = [].slice.call(document.querySelectorAll('.pbar [data-obs="status"]'));
    var buttons = function () { return [].slice.call(document.querySelectorAll('[data-personal-refresh]')); };
    function show(t, bad) { statuses().forEach(function (n) { n.textContent = t; if (bad) n.setAttribute('data-bad', ''); else n.removeAttribute('data-bad'); }); }
    function busyButtons(on) { buttons().forEach(function (b) { if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); var l = b.querySelector('[data-obs="label"]'); if (l) l.textContent = on ? 'Refreshing…' : 'Refresh'; }); }
    // The bar's parts (U1 corrections): the state and its key fact, warnings in full, the rest in Details. A part is only rewritten when its words
    // change, so a poll that finds nothing new announces nothing; an open Details stays open.
    function fill(el, texts, link) {
      var t = texts.join('\n'), want = t + (link ? (t ? ' ' : '') + link.text : '');
      if (el.textContent === want) return false;
      el.textContent = t;
      if (link) { if (t) el.appendChild(document.createTextNode(' ')); var a = document.createElement('a'); a.className = 'hl'; a.href = link.href; a.textContent = link.text; el.appendChild(a); }
      return true;
    }
    var lastShort = '';
    function renderFrame(f) {
      if (!f) return; lastShort = f.short || lastShort;
      bars.forEach(function (n) {
        var bar = n.closest('.pbar') || document, q = function (k) { return bar.querySelector('[data-obs="' + k + '"]'); };
        var short = q('short'), flag = q('flag'), line = q('line'), key = q('key'), warn = q('warn'), more = q('moretext'), sub = q('sub'), at = function (w) { return f.link && f.linkIn === w ? f.link : null; };
        // The live region holds only the short status and its flag: each is rewritten only when its words change, so a poll announces nothing new.
        if (short && short.textContent !== (f.short || '')) short.textContent = f.short || '';
        if (flag) { if (flag.textContent !== (f.flag || '')) flag.textContent = f.flag || ''; flag.hidden = !f.flag; if (f.flagLevel) flag.setAttribute('data-level', f.flagLevel); else flag.removeAttribute('data-level'); }
        // Details: its text is changed in place; the disclosure itself, its open state and the focus inside it are never touched.
        if (line && line.textContent !== f.line) line.textContent = f.line;
        if (warn) { fill(warn, f.warn || [], at('warn')); warn.hidden = !(f.warn && f.warn.length); }
        if (key) { fill(key, f.key ? [f.key] : [], at('key')); key.hidden = !(f.key || at('key')); }
        if (more) { fill(more, f.more || [], at('more')); more.hidden = !((f.more && f.more.length) || at('more')); }
        if (sub) fill(sub, f.sub || [], f.link);   // a page made by the first U1 draft
        var roo = q('roo');   // Refresh on open: its words, and the Turn off control while there is something to turn off
        if (roo) { var rt = f.roo ? f.roo.text : '', has = !!roo.querySelector('[data-roo-off]'), want = !!(f.roo && f.roo.canTurnOff);
          if (roo.firstChild === null || (roo.firstChild.nodeValue || '').trim() !== rt || has !== want) { roo.textContent = rt; if (want) { roo.appendChild(document.createTextNode(' ')); var ob = document.createElement('button'); ob.type = 'button'; ob.className = 'pbar-roo-off'; ob.setAttribute('data-roo-off', ''); ob.textContent = 'Turn off'; roo.appendChild(ob); } }
          roo.hidden = !rt; }
        n.setAttribute('data-state', f.state || ''); if (f.flagLevel === 'warn') n.setAttribute('data-bad', ''); else n.removeAttribute('data-bad');
      });
      if (!refreshing) busyButtons(!!f.busy);
    }
    // Escape closes an open Details and returns focus to its control.
    document.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; var d = e.target.closest && e.target.closest('.pbar details[open]'); if (d) { d.open = false; var su = d.querySelector('summary'); if (su) su.focus(); } });
    // A page update waits while Details is open, as it does for an open question, so reading it is never interrupted.
    function holding() { return document.querySelector('[data-confirm]:not([hidden])') || document.querySelector('.pbar details[open]'); }
    var refreshing = false;
    // U2: the reading-only sections (home page and Reading now) update in place when what they show changes, from the server's content signature,
    // not from a rising count. Nothing is reloaded, the scroll position is kept, and the new count is announced politely.
    // Two kinds of change are kept apart (U2 corrections, finding A):
    //  - Removal: a story the server no longer lists (withdrawn, suspended, narrowed) is taken off the page as soon as the page learns of it, even
    //    while a question or Details is open or the keyboard is in the section. Only that story goes; if the focus was in it, it moves to the heading.
    //  - An ordinary update (new stories, a fresh copy of the section) waits while a question or Details is open, or the keyboard is in the section.
    // Answers are ordered (finding B): a section answer is shown only if it is the latest asked for that section, was asked after the last removal,
    // and comes from the session that served this page; whatever it holds, nothing the server no longer lists is shown.
    function slots() { return [].slice.call(document.querySelectorAll('[data-ro-slot]')); }
    var INSTANCE = meta('obs-instance'), roTimer = null, roSeq = 0, roEpoch = 0, allowed = null;
    var GONE = 'Observable Personal is not running. Stories from reading-only sources were only in memory, so they are gone. Start it again and refresh to read them.';
    var RESTARTED = 'Observable Personal was restarted since this page was opened. Stories from reading-only sources before that were only in memory, so they are gone. Reload this page to see what can be read now.';
    var UNUSABLE = 'These stories cannot be shown now: Observable Personal could not confirm what may be shown. Nothing from before is shown. Reload the page to try again.';
    function headingOf(sl) { return sl.querySelector('h1, h2') || document.querySelector('main h1'); }
    function focusHeading(sl) { var h = headingOf(sl); if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
    function prune(keys) {
      if (!Array.isArray(keys)) return; allowed = {}; keys.forEach(function (k) { allowed[k] = 1; }); applyAllowed();
    }
    // Saved: a title taken from this session's story goes back to the neutral title once that story may no longer be shown.
    function neutralTitles(all) {
      [].slice.call(document.querySelectorAll('[data-ro-title-aria]')).forEach(function (n) { var k = n.getAttribute('data-ro-title-aria'); if (all || !allowed || !allowed[k]) { n.setAttribute('aria-label', n.getAttribute('data-neutral-aria') || 'Remove from saved: Saved article link'); n.removeAttribute('data-ro-title-aria'); } }); [].slice.call(document.querySelectorAll('[data-ro-title]')).forEach(function (n) { var k = n.getAttribute('data-ro-title'); if (all || !allowed || !allowed[k]) { n.textContent = n.getAttribute('data-neutral') || 'Saved article link'; n.removeAttribute('data-ro-title'); var note = document.querySelector('[data-ro-title-note="' + k + '"]'); if (note) note.parentNode.removeChild(note); } }); }
    function applyAllowed() {
      if (!allowed) return;
      neutralTitles(false);
      slots().forEach(function (sl) {
        var out = [].slice.call(sl.querySelectorAll('[data-ro-item]')).filter(function (li) { return !allowed[li.getAttribute('data-ro-item')]; });
        if (!out.length) return;
        var ae = document.activeElement, lost = out.some(function (li) { return li.contains(ae); });
        out.forEach(function (li) { li.parentNode.removeChild(li); });
        [].slice.call(sl.querySelectorAll('[data-ro-lane]')).forEach(function (l) { if (!l.querySelector('[data-ro-item]')) l.parentNode.removeChild(l); });   // a lane left empty goes too
        roEpoch++; sl.setAttribute('data-ro-sig', 'pruned');   // answers asked before this are not shown; the next ordinary update redraws the section
        if (lost) focusHeading(sl);
        var a = sl.querySelector('[data-ro-announce]'); if (a) a.textContent = out.length === 1 ? 'A story is no longer available here and was removed.' : out.length + ' stories are no longer available here and were removed.';
      });
    }
    function updateReading(sig) {
      slots().forEach(function (sl) {
        if (!sig || sl.getAttribute('data-ro-sig') === sig || sl.getAttribute('data-ro-ended')) return;
        var body = sl.querySelector('[data-ro-body]'); if (!body) return;
        var ae = document.activeElement, fromRefresh = !!(ae && body.contains(ae) && ae.hasAttribute('data-personal-refresh'));
        if (holding() || (ae && body.contains(ae) && !fromRefresh)) { clearTimeout(roTimer); roTimer = setTimeout(function () { updateReading(sig); }, 2000); return; }
        var seq = ++roSeq, epoch = roEpoch; sl.setAttribute('data-ro-req', String(seq));
        fetch('/api/reading-now?variant=' + encodeURIComponent(sl.getAttribute('data-ro-slot')), { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }, function () { return { ok: false, j: null }; }); }).then(function (x) {
          if (epoch !== roEpoch || sl.getAttribute('data-ro-req') !== String(seq)) return;   // an older answer, or one asked before a removal or a stop
          var j = x.j;
          if (!x.ok || !j || typeof j.html !== 'string' || typeof j.sig !== 'string') { refreshStatus(); return; }   // the state says why, honestly
          if (INSTANCE && j.instance !== INSTANCE) { ended(RESTARTED); return; }
          if (sl.getAttribute('data-ro-sig') === j.sig) return;
          var y = window.scrollY; body.innerHTML = j.html; sl.setAttribute('data-ro-sig', j.sig); if (window.scrollY !== y) window.scrollTo(0, y);
          applyAllowed();   // and never anything the server stopped listing after this answer was asked for
          [].slice.call(document.querySelectorAll('[data-ro-count]')).forEach(function (n) { n.textContent = j.words; });
          [].slice.call(document.querySelectorAll('[data-ro-sum]')).forEach(function (n) { n.textContent = (lastShort ? lastShort + ' · ' : '') + j.words; });
          var a = sl.querySelector('[data-ro-announce]'); if (a) a.textContent = j.words + '.';
          if (fromRefresh) focusHeading(sl);
        }).catch(function () { if (epoch === roEpoch) refreshStatus(); });
      });
    }
    // Reading now's panel facts (status, next possible refresh, sources) come from the server too, so they stay true after an in-place update, even
    // when the stories are the same (finding C). Refresh and the link are outside the part that is replaced.
    var panelSeq = 0;
    function updatePanel() {
      var facts = document.querySelector('[data-ro-facts]'); if (!facts || document.querySelector('[data-ro-ended]')) return;
      if (facts.contains(document.activeElement)) return;
      var seq = ++panelSeq, epoch = roEpoch;
      fetch('/api/reading-now?variant=panel', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j || seq !== panelSeq || epoch !== roEpoch || (INSTANCE && j.instance !== INSTANCE) || typeof j.html !== 'string') return;
        if (facts.innerHTML !== j.html && !facts.contains(document.activeElement)) facts.innerHTML = j.html;
      }).catch(function () {});
    }
    // The stories cannot be shown any more: the program stopped, was restarted, or cannot say what may be shown. The page says which, rather than
    // go on showing them (also for a page restored by Back or Forward), and later answers asked before this are not shown.
    function ended(text) {
      roEpoch++; neutralTitles(true);
      slots().forEach(function (sl) { var b = sl.querySelector('[data-ro-body]'); if (!b) return; var had = b.contains(document.activeElement); b.textContent = ''; var p = document.createElement('p'); p.className = 'ro-gone'; p.setAttribute('role', 'status'); p.textContent = text; b.appendChild(p); sl.setAttribute('data-ro-sig', 'gone'); if (text !== GONE) sl.setAttribute('data-ro-ended', '1'); if (had) focusHeading(sl); });
      [].slice.call(document.querySelectorAll('[data-ro-count]')).forEach(function (n) { n.textContent = 'Nothing to read'; });
    }
    function endReading() { ended(GONE); }
    // One state answer: what may be shown now. An unusable answer (the configuration cannot be used, or an answer that is not the state) ends the
    // stories; a different session means a restart.
    function takeState(s) {
      if (!s || s.ok === false || typeof s.readingSig !== 'string') { ended(UNUSABLE); return false; }
      if (INSTANCE && s.instance !== INSTANCE) { ended(RESTARTED); return false; }
      prune(s.readingKeys); updateReading(s.readingSig); return true;
    }
    function refreshStatus() {
      fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json().then(function (s) { return { ok: r.ok, s: s }; }, function () { return { ok: false, s: null }; }); }).then(function (x) {
        var s = x.s;
        if (!x.ok) ended(UNUSABLE);
        if (!x.ok || !takeState(s)) { show('Observable Personal cannot show what may be shown now' + (s && s.error ? ' (' + s.error + ')' : ''), true); return; }
        renderFrame(s.frame); updatePanel();
        // The page's own status line says what the server says (statusLine) and flags only what the bar flags: no count of its own that could
        // contradict the bar (U1 corrections, finding B).
        show(s.status + (s.building ? ' · rebuilding' : '') + (s.error ? ' · ' + s.error : ''), !!(s.error || (s.frame && s.frame.alert)));
      }).catch(function () { show('This program is not running', true); endReading(); bars.forEach(function (n) { var b = n.closest('.pbar') || document, l = b.querySelector('[data-obs="short"]'), g = b.querySelector('[data-obs="flag"]'); if (l) l.textContent = 'Not answering'; if (g) { g.textContent = 'Observable Personal is not running'; g.hidden = false; g.setAttribute('data-level', 'warn'); } n.setAttribute('data-bad', ''); }); });
    }
    // A change (a topic level, a subscription, a deletion, a refresh) is sent to this computer's server and then waited for: the page keeps its own layout, says
    // what is happening, switches to the new state by itself when the rebuilt pages are ready, and says plainly when something did not work. Nothing here
    // reloads the page while the pages are being rebuilt (that would show a half-built site); changes in a row are all applied and the page updates once.
    var note = null, inflight = 0, waiting = false;
    function say(t, bad) {
      if (!t) { if (note) { note.parentNode.removeChild(note); note = null; } return; }
      if (!note) { note = document.createElement('div'); note.className = 'pnote'; document.body.appendChild(note); }
      note.textContent = t; note.setAttribute('role', bad ? 'alert' : 'status'); if (bad) note.setAttribute('data-bad', ''); else note.removeAttribute('data-bad');
    }
    function busy(on) { var m = document.getElementById('main'); document.documentElement.classList.toggle('obs-applying', !!on); if (m) { if (on) m.setAttribute('aria-busy', 'true'); else m.removeAttribute('aria-busy'); } }
    // After a Refresh (soft): when the pages are ready and the KEPT stories they show are unchanged, the page is not reloaded: only its reading-only
    // sections update in place, so the scroll position and anything typed are kept. A change to the kept stories still reloads the page to show them.
    function waitReady(first, soft) {
      if (waiting) return; waiting = true; if (!soft) busy(true); var t0 = Date.now(), fails = 0;
      (function poll() {
        fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('state'); return r.json(); }).then(function (s) {
          fails = 0;
          if (soft) { if (!takeState(s)) { waiting = false; busy(false); say(''); return; } updatePanel(); }
          if (soft && !s.pending && !s.building && inflight === 0 && s.kept === KEPT) { waiting = false; busy(false); say(''); renderFrame(s.frame); show(s.status, !!(s.error || (s.frame && s.frame.alert))); return; }
          if (!s.pending && !s.building && inflight === 0) {
            // A reload replaces the document and so closes any open confirmation, and a click on its button can then be lost. The update is held while a question is open and applied as soon as it is answered or cancelled.
            if (holding()) { busy(false); say(document.querySelector('[data-confirm]:not([hidden])') ? 'The page has been updated. It refreshes once you confirm or cancel the question.' : 'The page has been updated. It refreshes when you close Details.'); setTimeout(poll, 300); return; }
            say('Ready. Showing the updated page.'); location.reload(); return;
          }
          if (s.error && !s.building && s.pending && inflight === 0) { waiting = false; busy(false); say(s.error + ' Reload the page to try again.', true); return; }
          if (Date.now() - t0 > 180000) { waiting = false; busy(false); say('This is taking longer than expected. Observable Personal is still running; reload the page to check again.', true); return; }
          if (!soft) busy(true); say(soft ? 'Updating the pages after the refresh. Stories to read appear as they arrive.' : first ? 'Rebuilding the pages after the change. This page updates by itself.' : 'Rebuilding the pages after your change. This page updates by itself.'); setTimeout(poll, 300);
        }).catch(function () { if (++fails >= 4) { waiting = false; busy(false); say('Observable Personal is not answering. If it was stopped, start it again and reload this page.', true); } else setTimeout(poll, 700); });
      })();
    }
    function optimistic(b) {
      if (!b) return; var g = b.closest && b.closest('[data-topic]');
      if (g && b.hasAttribute('data-level')) { [].slice.call(g.querySelectorAll('button[data-level]')).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); return; }
      if (b.getAttribute('data-api') === '/api/subscribe' && b.hasAttribute('aria-pressed')) { var on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Subscribed' : 'Subscribe'; try { var d = JSON.parse(b.getAttribute('data-body') || '{}'); d.on = !on; b.setAttribute('data-body', JSON.stringify(d)); } catch (x) {} }
    }
    function why(j) { var e = j && j.error; if (e === 'token') return 'This page is from an earlier run of Observable Personal. Reload it and try again.'; return 'That did not work' + (e ? ' (' + e + ')' : '') + '. Nothing was changed by it.'; }
    function apply(path, body, button, then) {
      inflight++; if (button) button.setAttribute('aria-disabled', 'true'); say('Applying your change…');
      api(path, body).then(function (j) {
        inflight--; if (button) button.removeAttribute('aria-disabled');
        if (j && j.ok !== false) { optimistic(button); if (then) then(j); else waitReady(); } else say(why(j), true);
      }).catch(function () { inflight--; if (button) button.removeAttribute('aria-disabled'); say('The change could not be sent: Observable Personal is not answering. If it was stopped, start it again and reload this page.', true); });
    }
    document.addEventListener('click', function (e) {
      var r = e.target.closest && e.target.closest('[data-personal-refresh]'); if (!r) return;
      // Manual only (decision D3): one Refresh at a time, and the control says so while it runs; the server refuses a second one as well.
      e.preventDefault(); if (refreshing || r.getAttribute('aria-disabled') === 'true') return; refreshing = true; busyButtons(true); show('Refreshing now'); [].slice.call(document.querySelectorAll('.pbar [data-obs="short"]')).forEach(function (x) { x.textContent = 'Refreshing news…'; }); say('Refreshing your sources…'); follow();
      var done = function () { refreshing = false; busyButtons(false); following = false; };
      api('/api/refresh', {}).then(function (j) {
        done();
        if (j && (j.status === 'ok' || j.status === 'partial')) { waitReady(true, true); return; }
        var w = j && j.words, worse = j && j.attempt && ['unsuccessful', 'refused', 'unavailable', 'partial'].indexOf(j.attempt.outcome) >= 0;
        say(w ? w + '.' : (j && j.status === 'already-refreshing' ? 'A refresh is already running.' : ''), !!worse); refreshStatus();
      }).catch(function () { done(); say('The refresh could not be started: Observable Personal is not answering.', true); refreshStatus(); });
    });
    // While a refresh runs (an everyday refresh hands stories over origin by origin), the status follows its progress, and Reading now reloads when new
    // stories have been handed over, unless a question is open. Nothing is stored in the browser.
    var following = false;
    // The first answer can come before the server has registered the Refresh just pressed (found with a real browser, PR #65 review): "not refreshing"
    // ends the following only once a refresh has been seen, or after a short grace. The count of stories handed over is taken from the first answer,
    // whatever it says, so a hand-over between the press and the first "refreshing" answer still reloads Reading now.
    function follow() {
      if (following) return; following = true; var seen = null, sawRefreshing = false, t0 = Date.now();
      (function step() {
        if (!following) return;
        fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r2) { return r2.json(); }).then(function (s) {
          if (seen === null && typeof s.adopted === 'number') seen = s.adopted;
          if (!s.refreshing) {
            if (!sawRefreshing && Date.now() - t0 < 5000) { setTimeout(step, 250); return; }
            following = false; refreshStatus(); return;
          }
          sawRefreshing = true;
          show(s.status); renderFrame(s.frame);
          if (takeState(s)) updatePanel(); else { following = false; return; }   // stories handed over during the refresh appear in place; withdrawn ones go at once
          setTimeout(step, 1000);
        }).catch(function () { setTimeout(step, 2000); });
      })();
    }
    if (document.querySelector('.pbar [data-obs="status"][data-state="refreshing"]') || statuses().some(function (n) { return /^Refreshing/.test(n.textContent || ''); })) follow();
    // Confirmation for deleting kept stories: the opener only shows the region; the confirm button inside it carries the request; Cancel and Escape close it and change nothing.
    function closeConfirm(g, back) { if (!g) return; g.hidden = true; var o = document.querySelector('[data-confirm-open][aria-controls="' + g.id + '"]'); if (o) { o.setAttribute('aria-expanded', 'false'); if (back) o.focus(); } }
    document.addEventListener('click', function (e) {
      var o = e.target.closest && e.target.closest('[data-confirm-open]');
      if (o) { e.preventDefault(); var g = document.getElementById(o.getAttribute('aria-controls')); if (!g) return; var open = g.hidden; [].slice.call(document.querySelectorAll('[data-confirm]')).forEach(function (x) { closeConfirm(x, false); }); if (open) { g.hidden = false; o.setAttribute('aria-expanded', 'true'); var c = g.querySelector('[data-confirm-cancel]'); if (c) c.focus(); } return; }
      var c2 = e.target.closest && e.target.closest('[data-confirm-cancel]'); if (c2) { e.preventDefault(); closeConfirm(c2.closest('[data-confirm]'), true); return; }
      var ok = e.target.closest && e.target.closest('[data-confirm] [data-api]'); if (ok) { var g2 = ok.closest('[data-confirm]'); setTimeout(function () { closeConfirm(g2, false); }, 0); }
    }, true);
    // Saved: the person's own label for a link. Sent as typed; an empty label removes it.
    document.addEventListener('submit', function (e) {
      var f = e.target.closest && e.target.closest('form[data-bookmark-label]'); if (!f) return;
      e.preventDefault(); var i = f.querySelector('input'), b = f.querySelector('button');
      apply('/api/bookmark-label', { key: f.getAttribute('data-key'), label: i ? i.value : '' }, b);
    });
    document.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; var g = e.target.closest && e.target.closest('[data-confirm]'); if (g && !g.hidden) { e.preventDefault(); closeConfirm(g, true); } });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-api]'); if (!b) return;
      e.preventDefault(); if (b.getAttribute('aria-disabled') === 'true') return; var body = {}; try { body = JSON.parse(b.getAttribute('data-body') || '{}'); } catch (x) {}
      apply(b.getAttribute('data-api'), body, b);
    });
    // Refresh on open: turning it off only narrows what happens, so it needs no question. It applies from the next start; nothing is reloaded. Its
    // words change in place (in Details and on Sources), the control goes, and the focus moves to the words if it was on the control.
    var ROO_OFF = 'Refresh on open: off. Nothing is collected until you press Refresh.';
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-roo-off]'); if (!b) return;
      e.preventDefault(); if (b.getAttribute('aria-disabled') === 'true') return; b.setAttribute('aria-disabled', 'true');
      api('/api/refresh-on-open/disable', {}).then(function (j) {
        b.removeAttribute('aria-disabled');
        if (!(j && j.ok)) { say(why(j), true); return; }
        var had = document.activeElement === b, mine = b.closest('[data-obs="roo"], #refresh-on-open');
        [].slice.call(document.querySelectorAll('.pbar [data-obs="roo"], [data-roo-page]')).forEach(function (n) { n.textContent = ROO_OFF; n.hidden = false; });
        [].slice.call(document.querySelectorAll('.roo-off')).forEach(function (n) { n.parentNode.removeChild(n); });
        if (had && mine) { mine.setAttribute('tabindex', '-1'); mine.focus(); }
        say('Refresh on open is off. Starting Observable will no longer refresh; press Refresh when you want news.'); refreshStatus();
      }).catch(function () { b.removeAttribute('aria-disabled'); say('The change could not be sent: Observable Personal is not answering.', true); });
    });
    document.addEventListener('submit', function (e) {
      var f = e.target.closest && e.target.closest('[data-custom-feed]'); if (!f) return;
      e.preventDefault(); apply('/api/custom-feed', { url: f.url.value }, f.querySelector('button'));
    });
    // A deliberate click on a kept story's link to the publisher records the read (ids only). Prefetch and scripts never reach this.
    function opened(e) {
      var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
      var id = links[a.href]; if (!id) return;
      fetch('/api/opened', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-obs-token': token }, body: JSON.stringify({ key: id }), credentials: 'same-origin' }).catch(function () {});
    }
    document.addEventListener('click', opened); document.addEventListener('auxclick', opened);
    // A kept story whose publisher is a reserved, never-resolving name (.example and similar: the fictional preview) opens through this program, which says so
    // and records the read. Real publisher links are left exactly as they are.
    [].slice.call(document.querySelectorAll('a[href]')).forEach(function (a) {
      var id = links[a.href]; if (!id) return; var h; try { h = new URL(a.href).hostname; } catch (e) { return; }
      if (/\.(example|invalid|test)$/i.test(h)) a.setAttribute('href', '/go/' + encodeURIComponent(id));
    });
    // A page opened (or reloaded) while the pages are being rebuilt watches for the new state by itself, whatever the reason for the rebuild.
    function checkPending() { fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) { if (s.pending || /Updating/.test(document.title)) waitReady(true); }).catch(function () {}); }
    // U2: Save link on a reading-only story. The link (never the publisher's wording) is kept in Saved on this computer; the button says "Saved" with
    // aria-pressed, the change is announced politely, and the page is not reloaded. Pressing it again removes the link.
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-save-link]'); if (!b) return;
      e.preventDefault(); if (b.getAttribute('aria-disabled') === 'true') return;
      var id = b.getAttribute('data-save-link'), on = b.getAttribute('aria-pressed') === 'true', label = b.querySelector('[data-save-label]'), sl = b.closest('[data-ro-slot]'), a = sl && sl.querySelector('[data-ro-announce]');
      b.setAttribute('aria-disabled', 'true');
      api('/api/bookmark', on ? { key: id, remove: true } : { key: id }).then(function (j) {
        b.removeAttribute('aria-disabled');
        if (!j || j.ok === false) { say(why(j), true); return; }
        b.setAttribute('aria-pressed', on ? 'false' : 'true'); if (label) label.textContent = on ? 'Save link' : 'Saved';
        if (a) a.textContent = on ? 'Removed from Saved.' : 'Saved. Only the link is kept, in Saved.';
      }).catch(function () { b.removeAttribute('aria-disabled'); say('The link could not be saved: Observable Personal is not answering.', true); });
    });
    // A page restored by Back or Forward is checked at once: reading-only stories that have since gone are not left on screen.
    window.addEventListener('pageshow', function (e) { if (e.persisted) refreshStatus(); });
    // Reading now's side panel is always open beside the list on a wide screen (1200 px and up); narrower, it is one line you can open.
    var wide = window.matchMedia ? window.matchMedia('(min-width: 1200px)') : null;
    function syncPanels() { if (wide && wide.matches) [].slice.call(document.querySelectorAll('[data-ro-panel]')).forEach(function (p) { p.open = true; }); }
    syncPanels(); if (wide && wide.addEventListener) wide.addEventListener('change', syncPanels);
    document.addEventListener('click', function (e) { var s = e.target.closest && e.target.closest('[data-ro-panel] > summary'); if (s && wide && wide.matches) e.preventDefault(); });
    refreshStatus(); checkPending(); setInterval(refreshStatus, 15000);
  });
})();
`;

// The page shown before any site has ever been built has no layout script: this small one makes it update itself (its own meta refresh covers a browser without scripts).
export const FIRST_RUN_JS = "document.addEventListener('DOMContentLoaded',function(){function p(){fetch('/api/state',{cache:'no-store'}).then(function(r){return r.json()}).then(function(s){if(!s.pending&&!s.building)location.reload()}).catch(function(){})}setInterval(p,1500)})";

// U1: Personal never shows the Public demonstration banner. Its own bar (PERSONAL_BAR) is placed by the layout on every page, at every width.
export const BANNER = `---
// Observable Personal: the Public demonstration banner is not used. The Personal bar (PersonalBar.astro) is placed by the layout instead.
---
`;
// The Personal bar (U1): the freshness line and the manual Refresh control. Its text is written by this computer's server when each page is served
// (frame.mjs, fillFrame), so a page built on an earlier day still shows today's state; the words here are only what a page says before that.
// Content-free: no story, headline or publisher wording, so it may stand in the stored shell. The markers (data-obs) are what the server fills.
export const PERSONAL_BAR = `---
import { SYNTHETIC } from '../lib/data';
---
<div class="pbar" role="region" aria-label="Observable Personal: refresh and status">
<div class="wrap pbar-in">${BAR_INNER}</div>
{SYNTHETIC && <p class="wrap pbar-note">Fictional preview: every story here is invented. Nothing is collected from the internet and no publisher is involved.</p>}
</div>
`;
// Files the Personal copy gains (none may exist in the Public site: the build stops if one does).
export const ADDED_FILES = { 'src/components/PersonalBar.astro': PERSONAL_BAR };
export const REPLACED_FILES = { 'src/components/DemoBanner.astro': BANNER };

// [file in the workspace, anchor that must occur exactly once, replacement]
export const PATCHES = [
  ['src/layouts/Base.astro', '<script is:inline src={`/js/prefs.js?v=${v}`}></script>', '<script is:inline src={`/js/prefs.js?v=${v}`}></script>\n<link rel="stylesheet" href="/css/personal.css">\n<script is:inline src="/js/personal.js"></script>'],
  ['src/pages/explore/index.astro', 'Topics, saved stories and settings are stored in this browser only. We do not build a profile of you, and nothing is sent to us.', 'Topics and display settings are stored in this browser. Saved stories are kept by Observable Personal on this computer, never in the browser, and nothing is sent anywhere.'],
  ['src/layouts/Base.astro', "{ name: 'Saved', href: '/explore/#saved', icon: 'saved' }", "{ name: 'Saved', href: '/saved/', icon: 'saved' }"],
  ['src/components/Menu.astro', '<a class="mrow bt msaved" href="/explore/#saved">', '<a class="mrow bt msaved" href="/saved/">'],
  ['src/pages/explore/index.astro', '<ul data-saved-list data-variant="full"></ul>', '<p class="body-s"><a class="hl" href="/saved/">Open all saved stories</a></p>'],
  // P4: the home-screen app is named for what it is. (The manifest, icons and iPhone meta tags come from the shared layout; there is no service worker.)
  ['src/layouts/Base.astro', '<meta name="apple-mobile-web-app-title" content="Observable">', '<meta name="apple-mobile-web-app-title" content="Observable Personal">'],
  ['public/manifest.webmanifest', '"name": "Observable",', '"name": "Observable Personal",'],
  ['public/manifest.webmanifest', '"short_name": "Observable",', '"short_name": "Personal",'],
  ['public/manifest.webmanifest', '"description": "The day\'s news from permitted sources, every story linked to the original reporting.",', '"description": "Your private reader on this computer: your sources, your saved stories and your topics.",'],
  ['src/components/Footer.astro', '<a class="hl" href="/contact/">Contact</a><a class="hl" href="/removal/">Removal requests</a>', ''],
  ['src/components/Footer.astro', "'Demonstration: every publisher, headline, excerpt and assessment on this site is fictional, and no real news is collected. '", "'Fictional preview: every publisher, headline, excerpt and assessment here is invented, and no real news is collected. '"],
  ['src/components/Edition.astro', 'This demonstration has no feed and no daily schedule. The editions shown are fictional examples, not a news service.', 'This preview has no daily schedule. The editions shown are fictional examples, not a news service.'],
  // P4: the briefing says which rule placed each story, and that it is shaped by the person's topics.
  ['src/components/Edition.astro', ' selected by fixed rules from permitted sources. The same for every reader.</p>', " selected by fixed rules from permitted sources.{ed.personal ? ' Shaped by the topics you set. Top stories and general news keep their place where eligible stories exist; the briefing says when they do not.' : ' The same for every reader.'} <a class=\"hl\" href=\"/preferences/\">Your topics</a></p>"],
  // PR #49: the home page's briefing card and the briefing section (the same sentence appears in both). The Public wording (selected each morning, the same for every reader) is wrong for Personal: its briefing is
  // personalised, is built on this computer when the person refreshes, and nothing is collected in the background. The card's shortfall note is untouched.
  // Patches are applied in order and each anchor must occur exactly once in the file AS IT STANDS: the second occurrence (the briefing section, which ends with
  // </span></div>) is replaced first, which leaves the card's as the only one. (No anchor spans a line: a checkout with Windows line endings would not match it.)
  ['src/pages/index.astro', 'Selected automatically each morning, the same for every reader.</span></div>', 'Built on this computer when you refresh, from your own sources and topics. Nothing is collected in the background.</span></div>'],
  ['src/pages/index.astro', 'Selected automatically each morning, the same for every reader.', 'Built on this computer when you refresh, from your own sources and topics. Nothing is collected in the background.'],
  // PR #49 (second review): every other Personal surface that carried the Public claim of a scheduled morning selection, or of one briefing for every reader.
  // Personal builds its briefing on this computer when the person refreshes, from a rolling 24-hour window, shaped by their topics. (Public wording is not touched.)
  ['src/components/Menu.astro', "d: 'Selected each morning, the same for every reader'", "d: 'Built on this computer from your sources and topics'"],
  ['src/components/Edition.astro', '{ed.items.length} stories from overnight,', "{ed.items.length} {ed.items.length === 1 ? 'story' : 'stories'} from the last 24 hours,"],
  // U1 refinement: counts of one are singular in the Personal copy ("1 story"). The Public files are not changed.
  ['src/components/Edition.astro', '<span class="meta">{e.items.length} stories</span>', "<span class=\"meta\">{e.items.length} {e.items.length === 1 ? 'story' : 'stories'}</span>"],
  ['src/pages/index.astro', '{weekday(ed.builtAt)} edition · {ed.items.length} stories</span>', "{weekday(ed.builtAt)} edition · {ed.items.length} {ed.items.length === 1 ? 'story' : 'stories'}</span>"],
  ['src/pages/latest/index.astro', '{ids.length} stories in the last 72 hours', "{ids.length} {ids.length === 1 ? 'story' : 'stories'} in the last 72 hours"],
  ['src/components/Edition.astro', 'It is on this page every morning, normally by 07:05 UK time. You can also follow it in a feed reader.', 'It is built on this computer when you refresh. There is no daily schedule.'],
  ['src/components/Edition.astro', 'fewer than six stories met the rules this morning.', 'fewer than six stories met the rules in this edition.'],
  ['src/pages/index.astro', 'fewer than six stories met the rules this morning.', 'fewer than six stories met the rules in this edition.'],
  ['src/components/Edition.astro', 'Chosen because its topics match this morning’s top stories.', 'Chosen because its topics match the top stories in this edition.'],
  ['src/pages/briefing/index.astro', 'description="The morning edition: overnight stories selected by fixed rules from permitted sources, in the publishers’ own words."', 'description="Your briefing: recent stories selected by fixed rules from your permitted sources and shaped by your topics, in the publishers’ own words."'],
  ['src/pages/about/index.astro', 'Grouping, ranking and the morning briefing are fixed rules on metadata (who reported, when, how many publishers), the same for every reader.', 'Grouping and ranking are fixed rules on metadata (who reported, when, how many publishers). The briefing uses the same rules and is then shaped by the topics you set, which change order and prominence only.'],
  ['src/pages/about/sources/index.astro', 'Each morning the briefing takes stories published from 06:00 the previous day to 05:45, UK time. It scores them the same way,', 'The briefing is built on this computer when you refresh, from stories published in the previous 24 hours. It scores them the same way,'],
  ['src/components/Edition.astro', '{isLatest && <div class="notice ink" role="status" data-delay-notice hidden>', '{ed.shortfalls && ed.shortfalls.length > 0 && <div class="notice ink" role="status" data-shortfalls><span class="msg"><Icon name="unclear" size={16} />{ed.shortfalls.map(x => x.text).join(\' \')}</span></div>}\n{isLatest && <div class="notice ink" role="status" data-delay-notice hidden>'],
  ['src/components/Edition.astro', '<Headline item={i} group={g} class="hB" tag="h2" id={`bh-${k + 1}`} />', '<Headline item={i} group={g} class="hB" tag="h2" id={`bh-${k + 1}`} />\n{e.why && <p class="meta-s why" data-why={e.why.rule}>{e.why.text}</p>}'],
  // U1: the Personal group, each entry's title and description on their own lines (the menu's two-line entry style), and no status or action in it:
  // Refresh and its status are in the Personal bar on every page.
  ['src/components/Menu.astro', '<section aria-labelledby="mg-you">', `<section aria-labelledby="mg-personal"><h3 id="mg-personal" class="gh">Your reader</h3>
<ul class="mlist mstart">
<li><a href="/live/"><span class="hl hE">Reading now</span><span class="meta">Every story you may read here but not keep</span></a></li>
<li><a href="/subscriptions/"><span class="hl hE">Subscriptions</span><span class="meta">Choose the sources you follow</span></a></li>
<li><a href="/sources/"><span class="hl hE">Sources and health</span><span class="meta">Approvals, permissions and the last refresh</span></a></li>
<li><a href="/preferences/"><span class="hl hE">Your topics</span><span class="meta">More or less of a topic in your briefing</span></a></li>
<li><a href="/history/"><span class="hl hE">Reading history</span><span class="meta">Stories you have opened from here</span></a></li>
</ul>
</section>
<section aria-labelledby="mg-you">`],
  // ---- U1: the Personal frame (13 December 2026). Identity, the bar, today's date, adaptive sections and the phone navigation. ----
  ['src/layouts/Base.astro', "import DemoBanner from '../components/DemoBanner.astro';", "import DemoBanner from '../components/DemoBanner.astro';\nimport PersonalBar from '../components/PersonalBar.astro';"],
  ['src/layouts/Base.astro', "import { snap, SYNTHETIC, newsSections, latestEdition, sectionsById } from '../lib/data';", "import { snap, SYNTHETIC, newsSections, latestEdition, sectionsById, inSection, items as keptItems } from '../lib/data';"],
  ['src/layouts/Base.astro', "const fullTitle = title === 'Observable' ? 'Observable — The world, in perspective' : `${title} · Observable`;", "const fullTitle = title === 'Observable' ? 'Observable Personal' : `${title} · Observable Personal`;"],
  // Sections lead the navigation only where kept stories exist (decision D7); every section stays in the menu, with its honest empty page.
  ['src/layouts/Base.astro', "function sectionList() { return [...newsSections].concat([sectionsById.get('history-impact')!]).filter(Boolean); }", "function sectionList() { return [...newsSections].concat([sectionsById.get('history-impact')!]).filter(Boolean).filter(s => s.id === 'history-impact' || inSection(s.id).groups.length > 0); }"],
  ['src/layouts/Base.astro', "const quick = ['world', 'uk', 'politics', 'economy', 'ai', 'science', 'space'];", "const quick = ['world', 'uk', 'politics', 'economy', 'ai', 'science', 'space'].filter(id => inSection(id).groups.length > 0);"],
  // The briefing card states when the edition was built, never "today" as of a build that may be days old.
  ['src/layouts/Base.astro', "const edLabel = latestEdition ? `${latestEdition.items.length} stories · ${latestEdition.date === snap.today ? 'today' : dateShort(latestEdition.builtAt)}` : '';", "const edLabel = latestEdition ? `${latestEdition.items.length} ${latestEdition.items.length === 1 ? 'story' : 'stories'} · built ${dateShort(latestEdition.builtAt)}, ${hm(latestEdition.builtAt)}` : '';"],
  ['src/layouts/Base.astro', '{SYNTHETIC && <DemoBanner />}', ''],
  // Phone: the header holds the name and today's date; Menu and Search move to the tab bar (decision D2), so neither is shown twice.
  ['src/layouts/Base.astro', '<a id="top-menu" class="mhead-menu" href="#menu" role="button" data-menu-open="panel" aria-haspopup="dialog" aria-expanded="false" aria-controls="menu"><Icon name="menu" />Menu</a>', ''],
  ['src/layouts/Base.astro', '<a class="mhead-brand" href="/" aria-label="Observable, home"><Wordmark class="wm-m" /></a>', '<a class="mhead-brand" href="/" aria-label="Observable Personal, home"><Wordmark class="wm-m" /><span class="plabel">Personal</span></a><span class="mhead-date" data-obs="today-short">{dateShort(snap.generatedAt)}</span>'],
  ['src/layouts/Base.astro', '<a id="top-search" class="mhead-search" href="/search/" data-menu-open="search" aria-haspopup="dialog"><Icon name="search" size={19} />Search</a>', ''],
  ['src/layouts/Base.astro', '<div class="msec only-phone">', "<PersonalBar />\n<div class={quick.length ? 'msec only-phone' : 'msec only-phone msec-none'}>"],
  ['src/layouts/Base.astro', '<div class="msec-top"><span>{dateShort(snap.generatedAt)} · Page updated {hm(updated)}</span></div>', ''],
  // Today's date is written when the page is served (frame.mjs); the build's date is only the fallback.
  ['src/layouts/Base.astro', '<div class="row gap-utility"><span>{dateLong(snap.generatedAt)}</span></div>', '<div class="row gap-utility"><span data-obs="today">{dateLong(snap.generatedAt)}</span></div>'],
  ['src/layouts/Base.astro', '<span>Free to read. No account needed.</span>', '<span>Private reader · No background collection.</span>'],
  ['src/layouts/Base.astro', '<span class="kk c-vert">This morning</span>', '<span class="kk c-vert">Your briefing</span>'],
  ['src/layouts/Base.astro', '<span class="hl ser mast-brief">The Daily Briefing is ready</span>', '<span class="hl ser mast-brief">The Daily Briefing</span>'],
  // The masthead says how old the KEPT stories are (a fact of this set of pages), not "page updated" as if it were live.
  ['src/layouts/Base.astro', '<span class="row mast-upd"><span class="dot dot8" aria-hidden="true"></span>Page updated <time datetime={updated}>{hm(updated)} {zone(updated)}</time></span>', "<span class=\"row mast-upd\">{keptItems.size ? <>Kept stories as of <time datetime={updated}>{dateShort(updated)}, {hm(updated)} {zone(updated)}</time></> : <details class=\"mast-det\"><summary><span>About this page</span></summary><p>No stories are kept on this computer yet: your sources allow reading, not keeping.</p><p>No news section has kept stories yet. Every section, History &amp; Impact included, is in the menu.</p></details>}</span>"],
  ['src/layouts/Base.astro', '<Wordmark /><span class="tagline">The world, in perspective.</span>', '<Wordmark /><span class="tagline"><span class="plabel">Personal</span> Your private news reader.</span>'],
  ['src/layouts/Base.astro', '<Wordmark class="wm-c" /><span class="tagline">The world, in perspective.</span>', '<Wordmark class="wm-c" /><span class="tagline"><span class="plabel">Personal</span> Your private news reader.</span>'],
  // Section bar with no news section kept (everyday use, 19 December 2026): hidden where the rail carries Menu and Search (1200 px and wider);
  // narrower, it stays as the route to Menu, All sections and Search, without the empty-state words, which are in the masthead's Details.
  ['src/layouts/Base.astro', '<nav class="secbar no-phone" aria-label="News sections">', "<nav class={bar.every(s => s.id === 'history-impact') ? 'secbar no-phone secbar-empty' : 'secbar no-phone'} aria-label=\"News sections\">"],
  ['src/layouts/Base.astro', "<a href={d.href} aria-current={dest === d.name ? 'page' : undefined}><Icon name={d.icon} size={22} />{d.name}</a>", "(d.name === 'Briefing' || d.name === 'Explore') ? null : <><a href={d.href} aria-current={dest === d.name ? 'page' : undefined}><Icon name={d.icon} size={22} />{d.name}</a>{d.name === 'Saved' && <><a href=\"/search/\" aria-current={Astro.url.pathname.startsWith('/search') ? 'page' : undefined}><Icon name=\"search\" size={22} />Search</a><a href=\"#menu\" role=\"button\" data-menu-open=\"panel\" aria-haspopup=\"dialog\" aria-expanded=\"false\" aria-controls=\"menu\"><Icon name=\"menu\" size={22} />Menu</a></>}</>"],
  // Wording that is untrue or irrelevant for Personal (decision D6): the Public tagline, planned roundups and "this morning".
  // U2 (finding 2): the Menu is for finding your way and managing the reader; Search has its own page and tab, so the Menu holds no search box.
  ['src/components/Menu.astro', '<span class="meta">Everything on Observable, in one place.</span>', '<span class="meta">Every page and section, and the settings for your reader.</span>'],
  ['src/components/Menu.astro', '<form role="search" action="/search/" method="get" class="stack menu-search">', ''],
  ['src/components/Menu.astro', '<label for="menu-search" class="gh">Search Observable</label>', ''],
  ['src/components/Menu.astro', '<div class="searchrow"><Icon name="search" size={20} /><input id="menu-search" name="q" type="search" placeholder="Stories, topics or sources" autocomplete="off"><button type="submit" class="btnk">Search</button></div>', ''],
  ['src/components/Menu.astro', '</form>', ''],
  ['src/components/Menu.astro', "{ n: 'Home', d: 'Today’s front page', h: '/' },", "{ n: 'Home', d: 'Read now and your kept stories', h: '/' },"],
  ['src/components/Menu.astro', "{ n: 'Latest', d: 'Every story as it arrives', h: '/latest/' },", "{ n: 'Latest', d: 'Kept stories, newest first', h: '/latest/' },"],
  // The desktop search button goes to the Search page too (it used to open the Menu at its search box).
  ['src/layouts/Base.astro', '<a id="bar-search" class="tbm bar-search" href="/search/" data-menu-open="search" aria-haspopup="dialog" aria-label="Search">', '<a id="bar-search" class="tbm bar-search" href="/search/" aria-label="Search kept stories">'],
  ['src/layouts/Base.astro', '<a id="rail-search" class="rail-item" href="/search/" data-menu-open="search" aria-haspopup="dialog">', '<a id="rail-search" class="rail-item" href="/search/">'],
  // U2 (finding 3): opening the Menu hid the page with aria-hidden while the button that opened it still had the focus ("Blocked aria-hidden on an
  // element because its descendant retained focus"). The focus now moves into the dialog first, and the page behind is made inert (which also hides
  // it from assistive technology); aria-hidden is no longer set. Personal copy only: the Public script is not changed.
  ['public/js/site.js', "if (bg) { bg.inert = true; bg.setAttribute('aria-hidden', 'true'); }", "var into = what === 'search' ? $('#menu-search') : what === 'news' ? $('#mg-news') : panel; (into || panel).focus({ preventScroll: true }); if (bg) { bg.inert = true; }"],
  // U2: Search is its own experience: what it searches, and that reading-only stories are not searchable because they are not kept.
  ['src/pages/search/index.astro', '<Base title="Search" description="Search Observable’s stories, sections and library.">', '<Base title="Search" description="Search the stories kept on this computer, their sections and the library.">'],
  ['src/pages/search/index.astro', '<label for="q" class="kk c-ink3">Search Observable</label>', '<label for="q" class="kk c-ink3">Search kept stories</label>'],
  ['src/pages/search/index.astro', '<input id="q" name="q" type="search" placeholder="Stories, topics or sources" autocomplete="off">', '<input id="q" name="q" type="search" placeholder="Headlines, topics or sources" autocomplete="off" enterkeyhint="search" autofocus>'],
  ['src/pages/search/index.astro', "<p class=\"meta\">Searches story pages, sections, briefings and the library{snap.synthetic ? ' of this synthetic preview' : ''}. Search runs in your browser; your query is not sent to us.</p>", "<p class=\"meta\">Searches the stories kept on this computer, their sections, briefings and the library{snap.synthetic ? ' of this fictional preview' : ''}. Search runs in your browser; nothing is sent anywhere.</p>\n<p class=\"body-s search-ro\">Stories from sources you may read but not keep cannot be searched, because they are not kept. They are in <a class=\"hl\" href=\"/live/\">Reading now</a> and on the front page.</p>"],
  ['src/components/Menu.astro', '<div class="bt roundups-m">', '<div class="bt roundups-m" hidden>'],
  // Image credits (Personal): only a pass-through feed's own branding image is ever shown, as supplied and credited to its publisher.
  ['src/components/Footer.astro', ": 'No images are shown yet.'}", ": 'No photographs are shown. Where a news feed embeds its own branding image, such as BBC News, that image is shown as supplied, loaded from and credited to its publisher; article images are not loaded.'}"],
  ['src/components/Footer.astro', '<p class="ser italic foot-tag">The world, in perspective. Free to read, with every source linked.</p>', '<p class="ser italic foot-tag">Your private news reader. Every story links to its original source.</p>'],
  ['src/pages/index.astro', '<span class="kk c-vert">This morning</span><span class="hE">The Daily Briefing is ready · {ed.items.length} stories</span>', '<span class="kk c-vert">Your briefing</span><span class="hE">The Daily Briefing · {ed.items.length} {ed.items.length === 1 ? \'story\' : \'stories\'}</span>'],
  ['src/pages/index.astro', '<div class="row roundup-line"><span class="c-ink3">Specialist roundups:</span><a class="hl w6" href="/briefing/#roundups">Defence &amp; Aerospace Weekly</a><span class="c-ink3">· Space &amp; Science Weekly planned</span></div>', ''],
  // Latest holds kept stories only: it points to Reading now for the rest, and when nothing is kept it says so. U2 (finding 1): the note, the feed and
  // the button are ONE column of the page's two-column grid. As three separate children, the note took the wide column and the feed was pushed into
  // the narrow right-hand one.
  ['src/pages/latest/index.astro', '<Feed groupIds={ids} />', '<div class="stack gap18 latest-main">\n<p class="body-s latest-ro">Stories from sources you may read here but not keep are in <a class="hl" href="/live/">Reading now</a> and on the front page.</p>\n{ids.length ? <Feed groupIds={ids} /> : <div class="empty" data-latest-none><h2 class="hB">No kept stories yet</h2><p class="body">No stories are kept on this computer yet. Stories from sources you may read but not keep are in Reading now and on the front page.</p><a class="btnk" href="/live/">Open Reading now</a></div>}\n</div>'],
  // U2 (finding 4): no "live feed" in Personal. Nothing arrives by itself: the lists change when the person refreshes.
  ['src/pages/latest/index.astro', '<span class="kk c-vert row gap7"><span class="dot dot8" aria-hidden="true"></span>Live feed</span>', '<span class="kk c-vert">Kept stories</span>'],
  ['src/pages/latest/index.astro', 'Every story as it arrives. When several outlets report the same thing, we group them so you can compare the coverage.', 'The stories kept on this computer, newest first. This page changes when you refresh. When several outlets report the same thing, they are grouped so you can compare the coverage.'],
  ['src/pages/latest/index.astro', 'Page updated {hm(updated)} {zone(updated)} · times in {zone(updated)}', 'Kept stories as of {hm(updated)} {zone(updated)} · times in {zone(updated)}'],
  ['src/pages/latest/index.astro', 'description="Every story as it arrives, from permitted sources, with each report linked."', 'description="The stories kept on this computer, newest first, with each report linked."'],
  ['src/pages/index.astro', '<span class="row live"><span class="dot" aria-hidden="true"></span>Live feed</span>', '<span class="meta-s">Kept stories</span>'],
  ['src/pages/index.astro', '<p class="meta-s">New stories wait here until you look. Nothing reloads while you read.</p>', '<p class="meta-s">This list changes when you refresh. Nothing reloads while you read.</p>'],
  // ---- U2: reading-only stories on the home page (approved design H2, decision D1). The build places two empty markers and nothing else; the server
  // fills them from memory on each response (reading-now.mjs). No reading-only story is ever passed to the build. With nothing kept, Read now takes
  // the empty home page's place and is its heading; beside kept stories, it sits after the lead story and above Top stories, never displacing them.
  ['src/pages/index.astro', '<div class="stack gap8 empty-main">', '<div class="ro-lead-wrap min0">'],
  ['src/pages/index.astro', '<h1 class="h1p h1s">No stories to show yet</h1>', '<div data-obs-slot="reading-now" data-kept="no"></div>'],
  ['src/pages/index.astro', '<p class="body">Stories appear here once they have been collected and may be shown.</p>', ''],
  ['src/pages/index.astro', '{anyTop && (', '{(L || anyTop) && <div data-obs-slot="reading-now" data-kept="yes"></div>}\n{anyTop && ('],
];

// The Public demonstration's contact and removal pages read the Public deployment settings from outside the site folder. Personal has no
// public contact or removal route (it runs on this computer), so the workspace copy gets plain local pages in their place.
const LOCAL_PAGE = (title, dek, body) => `---
import ProsePage from '../../components/ProsePage.astro';
---
<ProsePage title="${title}" kicker="Observable Personal" dek="${dek}">
${body}
</ProsePage>
`;
export const REPLACED_PAGES = {
  'src/pages/contact/index.astro': LOCAL_PAGE('Contact', 'This copy runs on your own computer.', '<p>Observable Personal is a private reader on this computer. There is no public contact address and nothing is sent anywhere.</p>'),
  'src/pages/removal/index.astro': LOCAL_PAGE('Removal', 'Delete what is kept here.', '<p>Everything kept by Observable Personal is on this computer. Use <a href="/subscriptions/">Subscriptions</a> to delete a source\'s kept stories or all of them, and <a href="/history/">Reading history</a> to clear history.</p>'),
};

export function applyPatches(dir) {
  const done = [];
  for (const [file, anchor, replacement] of PATCHES) {
    const f = join(dir, file); const s = readFileSync(f, 'utf8');
    const n = s.split(anchor).length - 1;
    if (n !== 1) throw new Error(`personal patch anchor for ${file} occurs ${n} times (expected once)`);
    writeFileSync(f, s.replace(anchor, () => replacement)); done.push(file);
  }
  for (const [f, text] of Object.entries(ADDED_FILES)) { if (existsSync(join(dir, f))) throw new Error(`personal file to add already exists: ${f}`); writeFileSync(join(dir, f), text); done.push(f); }
  for (const [f, text] of Object.entries({ ...REPLACED_FILES, ...REPLACED_PAGES })) { if (!existsSync(join(dir, f))) throw new Error(`personal page to replace is missing: ${f}`); writeFileSync(join(dir, f), text); done.push(f); }
  mkdirSync(join(dir, 'public/css'), { recursive: true }); writeFileSync(join(dir, 'public/css/personal.css'), PERSONAL_CSS); done.push('public/css/personal.css');
  writeFileSync(join(dir, 'public/js/personal.js'), PERSONAL_JS); done.push('public/js/personal.js');
  return done;
}
