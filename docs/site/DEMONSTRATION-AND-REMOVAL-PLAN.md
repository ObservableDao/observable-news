# Plan: a fictional demonstration and a removal-request route (1 December 2026)

**Status: the plan is approved (Dream, 1 December 2026) and the demonstration build is implemented in a separate pull request. Nothing is deployed or created, and deployment stays separately gated: see `DEMONSTRATION-DEPLOYMENT-CHECKLIST.md`.**

(Original status line, kept for the record: "a plan only; not approved; nothing is built, deployed or created.") No account, repository, credential, token, hostname, mailbox or DNS record was created for this plan, and none may be created from it without Dream's separate, explicit approval of each. This document does not change code.

**A demonstration is not the public news launch and does not satisfy the launch-readiness gate.** The three gates stay separate (production integrity, public launch readiness, experimental grouping acceptance), and each is judged on its own evidence. A demonstration shows fictional content so that people can see the design, the attribution and the rules; it proves nothing about real sources, real permissions, real collection or readiness to publish.

## 1. What the demonstration is for

Before any message goes to a publisher or to the Ministry of Defence, the desk's outreach gate 2 asks for either a clearly labelled fictional demonstration with a published contact and a removal-request route, or a plain statement that no site exists yet. This plan describes the first option, so that Dream can choose between them. It is also what a publisher or MOD administrator could look at to see, concretely, what "headline, source, time and link" means.

It is **not** for: showing real headlines, testing real feeds, building an audience, being indexed, or demonstrating that the platform is ready.

## 2. What the demonstration contains

| Requirement | How it is met | Exists today? |
| --- | --- | --- |
| Clearly labelled fictional | The build already runs on the synthetic fixture world: fictional publishers, headlines marked "Sample:", a visible flag on every page ("Preview · synthetic sample content"), computer-generated illustrations, and an About paragraph that says so | Yes, in the merged site (`site/src/layouts/Base.astro`, `site/src/pages/about/index.astro`) |
| No real collected content | The fixture world is the only data source in the site build (`scripts/build-site-data.mjs`: "synthetic fixtures (the only mode in M1)"). The demo build must be produced by CI from the repository at a named commit, with no collection step, no network access to any publisher, and a check that no real publisher name or URL appears in `dist` | Fixtures yes; the "no real publisher name" check is **new** (see section 6) |
| No automatic publishing | Built once from a named commit and deployed by hand. No scheduled workflow, no deploy-on-push, no token in CI. Every redeployment is Dream's own action, and the status page says so | **New**: the status page text and a "no scheduled deploy" check (section 6) |
| Search-engine exclusion | Three layers already in the build: `X-Robots-Tag: noindex, nofollow` (`site/public/_headers`), `<meta name="robots" content="noindex, nofollow">` on synthetic builds, and `robots.txt` with `Disallow: /`. **These are requests to well-behaved crawlers, not access controls.** `noindex`, `X-Robots-Tag` and `robots.txt` do not stop anyone who has the address from opening the site, and they cannot guarantee that a publicly reachable URL stays undiscovered: a crawler that ignores them, a person who shares or links the address, or a mention elsewhere can all expose it. Also, `Disallow` stops a compliant crawler fetching the page, so it never sees the `noindex`, and a URL linked from elsewhere can still be listed without content. The URL is therefore shared only in private messages and never linked from a public page. Because the demonstration is fictional, exposure is not harmful, and the site must be safe to be found: it holds nothing private, and it is labelled on every page | Yes |
| Methodology and attribution explanation | `/about/`, `/about/sources/` and `/corrections/` exist and are covered by the wording and integrity tests. The demonstration adds one sentence to each stating that the content on show is fictional | Pages yes; the sentence is **new** |
| Accurate development status | The status page already says collection runs against recorded sample feeds. The demonstration adds: "Observable is in development. This demonstration contains fictional material only and collects no real news. Nothing here implies a partnership with, or endorsement by, any publisher." The wording does **not** say that Observable has no permissions from any publisher: some sources have recorded open-licence permissions in the register, and the demonstration neither uses nor implies them. No claim of permissions, partnerships, nonprofit status or an advertising policy | Partly; the wording is **new** |
| Publisher contact and removal-request route | See section 4 | **New**: today `/corrections/` says "A contact address … will be published before launch" |
| Free-tier resource use | See section 5 | Analysed here, not measured |
| Isolation from Daymark and Observable Dao Translations | See section 5 | Designed here, not tested |

## 3. Where it could be hosted: options, with a recommendation

Cloudflare's current documentation (read 1 December 2026) says the following. Requests to static assets are free and unlimited; Workers Free has a 100,000-requests-a-day limit across all Workers on the account, which applies to requests that invoke a Worker script; a Workers version may hold up to 20,000 static asset files on the free plan, each up to 25 MiB. Pages Free allows up to 20,000 files per site, 25 MiB per file and 500 builds a month, and Direct Upload of prebuilt files is a supported route that avoids Git-connected builds. Cloudflare's own Pages page now says that new static sites should start with Workers, and its migration guide states that requests for static assets on Workers are free like Pages. Its compatibility matrix marks custom HTTP headers for static assets as partly supported, so the `_headers` behaviour (the strict Content-Security-Policy and `X-Robots-Tag`) must be tested at the hosted-testing gate, not assumed.

| Option | Infrastructure and credentials | Fits the constraints? |
| --- | --- | --- |
| **A. Workers static assets, assets only (no Worker script, no Functions, no bindings), on the `*.workers.dev` hostname, deployed by hand from the CI-built `dist` with `wrangler deploy`** | One new project name inside an existing Cloudflare account. **No new account, no domain, no zone change, no token stored in GitHub, no CI deploy.** Dream deploys from their own machine with an interactive login | **Recommended: the simplest suitable option.** It is the route Cloudflare now points new static sites to; static requests are free and unlimited; no script runs, so the daily Worker request limit is not engaged |
| A2. Pages Direct Upload (`wrangler pages deploy` or drag and drop of a built folder) | Same: one project in an existing account, no domain, no token in CI | Equally free and equally static (20,000 files, 25 MiB). Pages is the older product and Cloudflare directs new sites to Workers; it is a reasonable fallback if Workers assets-only deployment misbehaves. Its 500-builds-a-month limit applies to Git builds, which this plan does not use |
| B. GitHub Pages from the existing public repository | No new service. But no custom response headers, so no CSP or `X-Robots-Tag`, and a project site cannot serve its own `robots.txt` at the host root | Weaker: loses the security headers the build is tested against; not recommended |
| C. No hosting: Dream shares the CI-built artifact privately for review | Nothing | Satisfies "no infrastructure" but gives no URL to a recipient, so outreach gate 2(a) cannot be met; useful for Dream's own review only |

**Decision for Dream:** A (recommended), A2 as a fallback, or C and use outreach gate 2(b) (no site yet) instead. Deployment remains separately gated: nothing here authorises it.

**Not used, in any option:** a custom domain, the Translations domain, Cloudflare Access, R2, KV, D1, Functions, analytics, a paid plan, Wrangler tokens in GitHub, or any new GitHub repository.

## 4. The publisher contact and removal-request route

The aim is that a publisher, or anyone whose name or work is mentioned, can reach a real person and be told what will happen, even though the demonstration contains no real publisher's content.

**What the route has to do.**

1. Be reachable from every page (a footer link) and from `/contact/` and `/removal/`.
2. Show a **monitored** address. Which address is Dream's decision (section 7); none has been created. An address that nobody reads is worse than none, so the route is not published until Dream confirms they will read it.
3. Say what a request can be about: a publisher's name, mark or work appearing anywhere in the demonstration (it should not, since all publishers are fictional; the route exists to catch an accidental resemblance and to be tested); a question about the project; a request to stop any future use; a concern about how a source is described.
4. Say what happens: acknowledge the request; take down the page, name or reference named in it; record the request in the private desk repository; tell the sender what was done. Observable does not argue about a removal request or ask a publisher to justify it.
5. State **only** what is true: an acknowledgement and a response time are **provisional** [Dream: choose 7 days, or another figure, or none; nothing is promised until Dream decides]. No promise on retention, indemnity, or what happens at launch.
6. State that a request to remove content from the demonstration is **separate** from any request about future collection, which would be handled under the permission register, and that **no publisher's silence or lack of objection is treated as permission**.

**Pages to add** (a code change, not made here): `/contact/` (the address, a one-paragraph description, the development status), `/removal/` (items 3 to 6), and a footer link on every page. The wording is subject to the existing retired-phrases and publisher-text checks.

**What it does not include:** a web form (it would need a processing service, a store for personal data, and a privacy notice), an automatic acknowledgement service, or any tracking.

## 5. Free-tier resource consumption and isolation

**Consumption.** The demonstration is a static build of the small fixture world; it needs no database, no storage service and no scheduled job.

- Files: not measured here, because the sandbox that prepared this plan has no installed site dependencies. The upper bound is the full-volume benchmark build at 7,044 files and about 177 MB, recorded in `docs/BENCHMARKS.md`, which is under the 20,000-file limit; the small fixture world will be far smaller, and the real count must be recorded when the demonstration is built. A build that exceeds 5,000 files is a fault in the demonstration, not a number to accept.
- Requests: static assets only, documented as free and unlimited. A demonstration visited by a handful of people is a trivial load; a prolonged spike would still be free for static assets, but the project is to be taken down rather than scaled if it draws unexpected traffic.
- Builds: one CI build per demonstration, on the existing public repository's standard runner. Public repositories are not charged for standard runner minutes under GitHub's published terms; Dream confirms on the account's billing page that no Actions budget above $0 applies.
- Storage and egress: no R2 or KV. No egress charge for static assets is documented for Workers.

**Isolation from Daymark and Observable Dao Translations.**

- A separate project with its own name, no shared bindings or secrets, no route on any existing zone, no use of any existing custom domain and no link to or from either.
- **Shared account limits are the only shared resource.** The Workers Free daily request limit and the 100-Workers count are account-wide, which is why the project has **no Worker script**, so it cannot consume the request limit that Daymark and Translations depend on. The first deployment is followed by a check in the Cloudflare dashboard that the project shows zero Worker invocations.
- The strict Content-Security-Policy (`default-src 'self'`, no frames, no third parties) means the demonstration cannot load or call anything from either project.
- No cookies, no analytics, no third-party scripts.
- If any check fails (the project shows Worker invocations, or the account's usage page shows an unexpected increase), the demonstration is taken down and the Cloudflare account is not touched further without Dream.

## 6. What would have to change in the repository (not done; for a later, separately approved pull request)

1. `/contact/`, `/removal/`, and a footer link; wording for sections 2 and 4; tests for the retired phrases and the publisher-text rules.
2. A build flag or a content check that fails the build if any real publisher name or feed URL from the register appears in `dist` (synthetic publishers are fictional, so this is a mechanical check).
3. A "demonstration" label, distinct from "preview", in the banner on every page, and the status-page text from section 2.
4. A CI check that no scheduled workflow or deploy step exists in the repository (the existing workflow check script already scans `.github/workflows`); it should also fail on any use of a write-capable token.
5. Recorded measurement of files, pages and size of the demonstration build.

None of this touches source permissions, the item-permission policy, collection, or any publisher's data.

## 7. Decisions for Dream before anything is built

1. Whether to have a demonstration at all, or to use outreach gate 2(b) (no site yet).
2. Hosting: option A or C (section 3).
3. A contact address Dream will monitor, and where it comes from. The plan does not choose it, and no mailbox, domain or routing has been created.
4. The removal-request response time, or whether to state none.
5. Whether the demonstration may be mentioned to publishers and to MOD, and in what words (the unsent drafts in the private desk repository have a bracket for this).
6. Who deploys, and when (Dream, by hand), and who takes it down if it is no longer wanted.

## 8. What this plan does not do

It does not deploy anything, create any account, repository, credential, hostname or mailbox, collect any content, contact any publisher, change any permission, turn on any automated publishing, or count towards the public launch gate. It does not decide that a demonstration will happen.

## Sources

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits (static asset files per version, file size, daily request limit)
- Cloudflare Workers static assets, billing and limitations: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations (static asset requests free and unlimited)
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits
- Cloudflare Pages Direct Upload: https://developers.cloudflare.com/pages/get-started/direct-upload/
- Cloudflare Pages overview (start new sites with Workers): https://developers.cloudflare.com/pages/
- Migrate from Pages to Workers: https://developers.cloudflare.com/workers/static-assets/migrate-from-pages/
- Repository: `site/public/_headers`, `site/public/robots.txt`, `site/src/layouts/Base.astro`, `scripts/build-site-data.mjs`, `docs/BENCHMARKS.md`
