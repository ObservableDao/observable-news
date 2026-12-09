# Observable Personal: BBC News pass-through reading lane (design and inactive proposal, revised 9 December 2026)

**Status: design and an inactive configuration proposal only. Nothing is implemented, activated or collected, and no request is made to the BBC.** Evidence: `PERSONAL-BBC-EVIDENCE-2026-12-09.md` (RSS guidance and content-use guidance, archived 9 December) with the Terms of Use archived on 8 December. This revision replaces the earlier proposal, which waited for that evidence; the earlier version is in the history of pull request 47.

## 1. What the evidence supports, and what it does not

* **Supports:** conventional private RSS reading of BBC News in a reader on the person's own computer, with the feed shown as supplied, items linking to the BBC, BBC News credited with a link nearby, no BBC logo added and no embedded branding removed. Individual and non-commercial.
* **Does not support:** keeping BBC wording, putting BBC items into Observable's own news pages, search, briefing or history, categorising, grouping, ranking, deduplicating, extracting metadata, any computer analysis, or any AI use. Business use needs a licence.

So BBC is a **reading lane**, not a source in Observable's analytical pipeline.

## 2. The lane, as designed

| Concern | Design |
|---|---|
| Where it appears | Inside **Reading now**, as its own clearly headed block ("BBC News, as supplied in its feed"), never mixed with other stories, never on the homepage, Latest, sections, briefing, search or Saved wording |
| Feed | **UK edition first.** One feed, `http://feeds.bbci.co.uk/news/rss.xml?edition=uk` as archived (see section 4 on HTTP) |
| Order | The feed's own order. No sorting by date, no reordering by preference, no merging with other feeds, no deduplication |
| Items | Each item's title, description and link **as supplied**, unmodified: no trimming, rewriting, translation or summarising. Plain text is shown as text; markup is never executed (section 3) |
| Links | The item's own link, unchanged, opening the BBC page. No redirect through Observable, no tracking parameter added |
| Attribution | "BBC News", linked to `https://www.bbc.co.uk/news`, in the block's heading line, directly above the items, on every view of the block. Not a footer or tooltip |
| Branding | No BBC logo, mark or typography added. Nothing embedded in the feed is removed (section 3 on embedded images) |
| Metadata | Read only to display the item. No date, category, identifier or GUID is extracted, indexed, stored, filtered or sorted on |
| Retention | **Memory only**, through the existing reading-only hand-over (one-shot, re-decided per request, never written, gone at shutdown). Nothing in the store, run record (counts only), health file, snapshot, search index, log or reading history |
| Saved | Saving keeps the link and the person's own note only, never BBC wording |
| Privacy | One request from the person's own computer to the feed address. No cookies, credentials or personal data. The browser loads nothing from the BBC until the person opens a link |
| Separation | The build refuses to read the lane; grouping, categorisation, ranking, briefing, topic preferences, publisher counts, compare coverage and search never see a BBC item (to be pinned by tests when built) |
| Refresh | Only when the person presses Refresh, at most hourly (project policy); see `docs/product/PERSONAL-ORDINARY-REFRESH-DESIGN-NOTE.md` for refreshes after V1 |
| Stop | One switch turns the lane off and clears it. A 403, 410 or 451 answer, a robots.txt disallow, or a changed BBC condition closes the lane rather than relaxing a rule |

## 3. Where feed preservation and Observable's privacy rules meet

These are genuine tensions, stated for Dream's decision rather than resolved by assumption.

1. **Embedded images.** BBC News items normally carry a thumbnail address on BBC image servers, and the channel may carry a BBC image. Showing them means the person's browser requests BBC servers on every view (an unapproved remote asset by Observable's rule), and copying them locally would be storing BBC content. **Proposed default:** images are not loaded, and the block says so in one line ("Images in this feed are not shown here"). Not loading remote images is an ordinary reader setting; nothing is removed from the feed itself, and no BBC branding is replaced by Observable's. **Alternative for Dream:** load the thumbnails from the BBC directly, with no referrer, which is closer to "as supplied" but breaks the no-remote-assets rule for this block.
2. **Markup in descriptions.** Executing markup is unsafe and stripping it changes it. **Proposed:** a plain-text description is shown as supplied; an item whose description contains markup is shown with its title and link and the line "Description not shown". No item is rewritten.
3. **A title-only view is not assumed to satisfy the terms.** The design shows the description as supplied. A title-only view would be a separate, explicit decision.

## 4. HTTP feed address: a blocker, not a substitution

The archived feed addresses are **HTTP**. Observable's run plan refuses any feed address that is not HTTPS (`feed-address-not-https`), for good reason. Changing `http` to `https` would be an unevidenced substitution, so it is not done, and no request was made to test either form. **Options for Dream:** (a) archive a current BBC page that gives an HTTPS feed address, and the configuration records that address with its evidence; or (b) keep BBC unavailable. An exception for plain HTTP is not proposed: it would expose the request and the feed in transit and weaken a network safeguard.

## 5. Inactive configuration proposal

`proposed-inactive/personal-p5b-proposed-inactive.json` now carries `bbc-news-uk` (inactive, every purpose `pending`): the archived HTTP feed address recorded as archived (not as an address to fetch), `lane: pass-through`, attribution "BBC News" with `https://www.bbc.co.uk/news`, the three evidence documents with their hashes and owner-confirmed addresses, and the purposes the lane would need (read-display and fetch) with their bases; store, excerpt, categorise, group, analyse and images explicitly not requested.

## 6. What it would take to build (not started)

A pass-through renderer in Reading now (as supplied, no shortening); the switch; a build rule and tests that exclude the lane from snapshot, search index, briefing and counts; tests that no file or log holds BBC wording; and an HTTPS address with evidence. A separate pull request after Dream decides sections 3 and 4. It reuses the reading-only hand-over (#55) and needs no item-level policy (the BBC feed is one publisher).

## 7. Identification

Neither BBC page states an identification or contact requirement for individual reading. Under the low-maintenance requirement (`PERSONAL-LOW-MAINTENANCE-REQUIREMENT.md`), the BBC lane would need only the project's own baseline identification, not a monitored route.
