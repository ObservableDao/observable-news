# Observable website (M1)

The approved R4 design, built with Astro as a static site. In M1 it renders **synthetic fixture
content only**: fictional publishers, headlines marked “Sample:”, links to the reserved `.example`
domain, and computer-generated sample illustrations. Nothing here is real news.

## See it on your computer

Needs Node.js 22.12 or later. From this folder:

```sh
npm ci            # installs exactly what package-lock.json lists
npm run build     # snapshot from the fixtures, Astro build, Pagefind search index
npm run preview   # serves dist/ with the production security headers
```

Then open http://127.0.0.1:4321/. Nothing is deployed and nothing leaves your computer.
For live editing of templates and styles, use `npm run dev` instead (no search index, no headers).

## How it fits together

1. `../fixtures/site/world.mjs` defines the synthetic world. `../scripts/build-site-data.mjs` records
   it as RSS feeds and runs the **real pipeline** (`../src/ingest/collect.mjs`: parse, validate,
   rights, group).
2. `../src/site/` builds the **snapshot**:
   - rule-based section tagging from `../config/taxonomy.json`;
   - deterministic ranking;
   - the Daily Briefing rules from the architecture;
   - reviewed-library attachments.

   Then `../src/site/validate.mjs` checks it. Rights are applied here: no headline without a
   headline right, excerpts and images only where licensed.
3. Astro renders `src/data/snapshot.json`:
   - components in `src/components/`, pages in `src/pages/`;
   - one stylesheet built from the R4 tokens (`src/styles/site.css`);
   - plain browser scripts in `public/js/`.

## Checks (run on every pull request by `.github/workflows/site.yml`)

| Command | What it proves |
|---|---|
| `node scripts/check-dist.mjs dist` | No canary text (items without display rights) anywhere, the search index included. No inline script, style or event handler, so the CSP needs no exceptions. Internal links resolve, external links carry `rel="noopener"`. Every page has its sample label and `noindex`. File count stays under 15,000, and page and asset sizes stay within budget. |
| `node scripts/browser-checks.mjs` | axe-core (WCAG 2.0 to 2.2, A and AA) on 20 pages at 1440, 1024 and 390 px in both themes, with no CSP violations, console errors or sideways scrolling. The Menu dialog's focus handling, Save, Follow with “My topics”, theme memory, search and no-JavaScript reading all work. Also records page weight and screenshots. |
| `node scripts/bench-site.mjs [--scale]` | Build timings over 20 runs, and a full-volume build at 2,000 items a day for 14 days. |
