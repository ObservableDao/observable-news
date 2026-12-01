# Demonstration: manual deployment checklist (not approved, not run)

**Nothing in this document deploys anything.** Deployment is a separate decision by Dream, made after reviewing the
demonstration pull request and its CI report. No workflow in this repository deploys the demonstration, holds a Cloudflare
credential or runs on a schedule; a test (`D16`) fails if one is added. Every step below is done by Dream, by hand.

## A. Before approving deployment (all must be true)

1. The demonstration PR is merged by Dream, and the artifact to deploy is the CI `site-preview-<run id>` artifact (or a
   local `npm run build` of the same commit). The commit is named in the approval, and the build is not redone from a
   different commit. The artifact carries `provenance.json` and `dist-manifest.sha256`: the tested commit, the tested **tree**,
   (for a pull request run) the head and base commits, and a SHA-256 of every file in `dist`. A pull-request run is built on a
   *temporary* merge commit that is not the final merge commit, so the approval names the artifact of a run **on `main` at the
   final merge commit** (manual run of the `site` workflow on `main`), and the checker confirms its `testedCommit` is that commit.
2. `node scripts/check-demonstration.mjs site/dist --ready` passes. **It refuses while `config/demonstration.json` has no
   monitored contact address.** The address is recorded by Dream in a reviewed change, only if Dream will read it, together
   with `monitoredConfirmedBy` and `monitoredConfirmedAt`. Until then the contact and removal pages say that no address
   exists and the site must not be published. A placeholder is never accepted.
3. `/contact/` shows a working mailto link to that address and no other address appears anywhere in the artifact.
4. No response or removal deadline is stated unless Dream has approved one and recorded it in `config/demonstration.json`.
5. The CI `demonstration-report.json` shows: files under 20,000 (and well under 5,000), no file near 25 MiB, `_headers`
   within 100 rules and 2,000 characters a line, no Worker script, Functions, redirects or sitemap.
6. Screenshots (`shots/`) and the browser report show no axe violations at desktop, tablet and phone widths, in light and
   dark, including `/contact/` and `/removal/`.
   The demonstration has **no Daily Briefing feed** (no `feed.xml`, no autodiscovery link), and every Bigger Picture
   assessment is labelled a fictional editorial example; the checker fails the build otherwise.
7. Hosting decision recorded: Workers static assets, assets only (recommended in the plan), or Pages Direct Upload as the
   fallback, or no hosting. Domain: the platform's own `*.workers.dev` or `*.pages.dev` name only.

## B. Account-level resource checks (Cloudflare dashboard, before the first upload)

These protect Daymark and Observable Dao Translations, which share the account's free limits.

1. Note the account's current Workers request count for the day and the number of Workers (limit 100 on the free plan).
2. Confirm no paid plan, add-on or usage-based product is switched on for the new project, and that no R2, KV, D1,
   Functions, analytics, Access or custom domain is attached to it.
3. Create or choose **one** project name that does not collide with any existing Worker or Pages project. Use no shared
   bindings, secrets, routes or zones.
4. Deploy from Dream's own machine with an interactive login. **No API token is created, stored in GitHub, or put in CI.**
5. Immediately after the first deployment: open the project's metrics and confirm **zero Worker invocations** (assets only,
   so none are expected), and that the account's request count has not moved for the other projects.
6. Fetch the demonstration URL and confirm: the banner on `/`, `/contact/`, `/removal/` and a 404 URL; the response
   headers include the `Content-Security-Policy` and `X-Robots-Tag: noindex, nofollow` (Workers apply `_headers` only to
   static asset responses, which is all this project serves); `/robots.txt` shows `Disallow: /`; the search box works.
   If any header is missing, take the demonstration down: do not rely on the meta tags alone.
7. If any check fails, or the account usage shows an unexpected increase, take the demonstration down (section D) and do not
   touch the account further without Dream's decision.

## C. Sharing

`noindex`, `X-Robots-Tag` and `robots.txt` are requests to well-behaved crawlers. They are **not access controls** and
cannot guarantee the address stays undiscovered. Share the address only in private messages, never link it from a public
page or repository README, and treat it as findable. The content is fictional and labelled on every page, so being found
is not harmful, but it must never be described as the launch of Observable. It does not satisfy the launch-readiness gate.

## D. Rollback and removal

* **Take down (immediate):** delete the Workers project (or the Pages project) in the Cloudflare dashboard. This removes
  the site and its static files from the platform. Nothing else in the account is touched.
* **Roll back to the previous version:** redeploy the earlier `site-preview` artifact by hand, or use the dashboard's
  version history for the project if present.
* **Removal request received:** follow `/removal/`: stop any future use, take down the named page, name or reference by
  rebuilding from a corrected commit and redeploying by hand, check the search index no longer holds it, and record the
  request and what was done in the private desk repository. Reply to the sender saying what was done.
* **No other copies:** the demonstration is fictional, but any copy that was shared privately (a downloaded artifact) is
  also deleted if the request concerns something that was shown.
* **After removal:** check the dashboard shows no project, and that no DNS or route was ever created for it.

## E. What this document does not do

It does not deploy, create an account, repository, credential, token, domain or mailbox, contact a publisher or MOD, change
a permission, or start any collection. It does not make the demonstration part of the public launch.
