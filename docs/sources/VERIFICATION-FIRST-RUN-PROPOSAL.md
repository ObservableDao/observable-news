# First verification run: the exact request plan (approved 1 December 2026; nothing has been run)

Updated 1 December 2026 (UTC). The tool is `scripts/verify-feeds.mjs` (PR #19, merged `1255528b`). **Dream approved this exact list on 1 December** (plan hash below); the approval is recorded in `config/verification-approval.json` (PR #22, `63d4711c`), valid 1 to 3 December, for one run. **Nothing has been run:** the preparing session cannot resolve publisher hosts, so the run was not started (and the single-use claim was not spent). A changed list or hash invalidates the approval. This document is the list the run uses; the method is in `FEED-VERIFICATION.md`.

## Approved in principle (30 Nov), subject to this exact list

The six registered feeds (Global Voices, Mongabay, Liberty Investigates, GOV.UK, ONS, NASA) and the six registered terms pages, plus four tier-2 pages Dream added: the National Archives Open Government Licence v3 page, the MOD copyright licensing information page, the MOD Crown Copyright News / Editorial Licence page, and the GOV.UK terms and conditions page. **Tier 3 remains prohibited.**

**Correction to the earlier proposal.** It said four independent organisations are represented. There are **three**: Global Voices, Mongabay and Liberty Investigates. GOV.UK (HM Government), ONS (UK Statistics Authority) and NASA are official sources, not independent news organisations. Liberty Investigates' newest recorded item is from January 2020, so a successful run may leave **two** independent organisations active, not three; the readiness report's "active" count (currently 2 of 5) can move only on evidence.

## The exact plan: 23 requests (7 robots.txt, 6 feeds, 10 pages)

Sequential, in this order. Each origin's robots.txt is asked for once, before its first request. No redirect is followed (robots.txt included), no conditional header is sent, nothing is crawled.

| # | Kind | Id | URL |
| --- | --- | --- | --- |
| 1 | robots |  | https://globalvoices.org/robots.txt |
| 2 | feed | global-voices | https://globalvoices.org/feed/ |
| 3 | robots |  | https://news.mongabay.com/robots.txt |
| 4 | feed | mongabay | https://news.mongabay.com/feed/ |
| 5 | robots |  | https://libertyinvestigates.org.uk/robots.txt |
| 6 | feed | liberty-investigates | https://libertyinvestigates.org.uk/feed/ |
| 7 | robots |  | https://www.gov.uk/robots.txt |
| 8 | feed | gov-uk | https://www.gov.uk/search/news-and-communications.atom |
| 9 | robots |  | https://www.ons.gov.uk/robots.txt |
| 10 | feed | ons | https://www.ons.gov.uk/releasecalendar?rss |
| 11 | robots |  | https://www.nasa.gov/robots.txt |
| 12 | feed | nasa | https://www.nasa.gov/news-release/feed/ |
| 13 | page | global-voices-terms | https://globalvoices.org/about/global-voices-attribution-policy/ |
| 14 | page | mongabay-terms | https://news.mongabay.com/copyright/creative-commons/ |
| 15 | page | liberty-investigates-terms | https://libertyinvestigates.org.uk/about-us/use-our-work/ |
| 16 | page | gov-uk-terms | https://www.gov.uk/help/reuse-govuk-content |
| 17 | page | ons-terms | https://www.ons.gov.uk/news/statementsandletters |
| 18 | page | nasa-terms | https://www.nasa.gov/nasa-brand-center/images-and-media/ |
| 19 | robots |  | https://www.nationalarchives.gov.uk/robots.txt |
| 20 | page | national-archives-ogl-v3 | https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/ |
| 21 | page | mod-copyright-licensing-info | https://www.gov.uk/government/publications/ministry-of-defence-copyright-and-merchandising-information-and-documents/ministry-of-defence-copyright-licensing-information |
| 22 | page | mod-news-editorial-licence | https://www.gov.uk/government/publications/crown-copyright-mod-news-licence/mod-crown-copyright-news-editorial-licence |
| 23 | page | gov-uk-terms-conditions | https://www.gov.uk/help/terms-conditions |

**Plan hash (SHA-256):** `3b798a60a4d1522cb3920e42e35b94e54e31c33ecd043683748edea4b5c303ab`

The hash covers the tool's policy, the ordered requests, each feed source's owner group and fetch-right state, and each page's id, source and marker phrases. `test/verify-feeds.test.mjs` (V25) pins it: any change to this list, the register facts it depends on, or a marker phrase fails the test until the list **and this document** are updated together and re-reviewed.

## Notes on specific pages

- **National Archives OGL v3** returned **403** when Dream opened it by hand, and its accessibility is unverified. Under the tool's rules a 403 on its robots.txt (or the page) is reported `blocked` and not retried. It is on the list so the outcome is recorded, not assumed.
- The three **MOD / GOV.UK pages** have no archived copy, so they get a hash-only check with no comparison. They are evidence for the GOV.UK and MOD decision (see `MOD-LICENCE-ANALYSIS.md`); a hash is not a permission.
- Every page has marker phrases (listed in the allow-list). They were chosen from URLs and titles, not text, so a first run may report `content-not-as-expected` for a page. That is a safe outcome: it asks a person to look.

## What a run does and does not do

- Keeps status, item counts, the newest dated item's calendar day, hashes, sizes and marker counts. No title, link or text leaves the response.
- Writes one new file, named by the tool, into a dedicated directory (`verification-runs/` or outside the repository). Never edits the register or any config. The output is proposed `operational` records and hash-only checks.
- A hash-only check is **not licensing evidence** and changes no permission.
- A failed or incomplete check is never reported as inactivity.

## To approve (all by Dream, in order)

1. This exact list (or edits to it, which change the hash).
2. Merging PR #19 first, after review of the implementation. Merging does not authorise a run.
3. Recording an approval in `config/verification-approval.json` in a reviewed pull request, with a window of at most 7 days:

```json
{
  "version": 1,
  "approval": {
    "id": "first-run-<date>",
    "by": "Dream",
    "at": "<YYYY-MM-DD>",
    "validFrom": "<YYYY-MM-DD>",
    "validUntil": "<within 7 days of validFrom>",
    "planHash": "3b798a60a4d1522cb3920e42e35b94e54e31c33ecd043683748edea4b5c303ab",
    "sourceIds": ["global-voices", "mongabay", "liberty-investigates", "gov-uk", "ons", "nasa"],
    "pageIds": ["(the 10 page ids above, in order)"],
    "feedUrls": ["(the 6 feed urls above, in order)"],
    "pageUrls": ["(the 10 page urls above, in order)"],
    "robotsUrls": ["(the 7 robots.txt urls above, in order)"]
  }
}
```

   The tool recomputes the plan and refuses unless every list and the hash match exactly; `node scripts/verify-feeds.mjs` (no flags) prints whether a run would be allowed and why not.
4. Running it once, by hand. After the run, retire the approval in a reviewed pull request (see "Limits of the single-use rule" in `FEED-VERIFICATION.md`).

Not authorised by this document: tier 3, any schedule, any credential, any change to a right or to the register.
