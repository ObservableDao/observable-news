# P4: Personal personalisation, implementation scope (prepared 6 December 2026)

**Status: implemented in one PR for review (6 December 2026); corrected after Dream's review of 6 December (18:32); not merged.** It follows the agreed architecture (P1 context and isolation, P2 nine-purpose permissions, P3 local application) and adds no infrastructure, account, credential, paid service or runtime dependency. The original scope below is kept; this section records what was built and the decisions taken while building it.

## What was built, and the decisions that were taken

* **Rules in two pure modules.** `src/personal/preferences.mjs` (topics, levels, validation) and `src/personal/briefing.mjs` (selection and explanations). The shared edition scoring was split into `editionCandidates` so Public and Personal score the same way; Public still calls `buildEdition` unchanged (the Public site tests and the pinned reference are unaffected).
* **Topics** are the six launch sections plus the nuclear-energy subject (a reviewed taxonomy tag flagged `topic`). Levels: more, normal (absent), less. Stored in the user file as `preferences.topics` (ids and levels only), cleaned on read, validated strictly on write. A change makes the running generation stale (the preferences are part of the decision digest only when set) and the site is rebuilt, exactly as a subscription change is.
* **Nuclear energy is a topic and a briefing component, not a new Public section.** It is a taxonomy tag with phrase rules (including a `not` list so "nuclear powers" does not match) and a title rule that places such stories in Science. A separate section page would add a page and a navigation entry to the Public site; that is left for a decision of its own.
* **The briefing** follows the explicit precedence in the next section: hard limits first, then the top-story floor, the section guarantees, the general-news share and only then the preferences. Same inputs, same briefing.
* **Explanations** are four rule texts built by one function from the rule data stored with the item ("Top story: Reports from N publishers", "In a topic you marked more: X", "Shown so the briefing stays balanced: UK", "Included on coverage and recency", with a "although X is marked less" variant). The wording uses the existing publisher-count label and never says a story is confirmed or independently corroborated.
* **Personal briefing window.** The Public briefing covers the overnight window ending 05:45. A briefing built from a refresh at any other time of day would be empty, so Personal builds a rolling 24-hour briefing up to the moment of the build (`liveEdition`, Personal only).
* **Permissions.** Topic tags now need the source's own `categorise` purpose as well as `analyse` in the Personal build (before this, tags needed `analyse` alone). A source without categorisation takes part by its reviewed source-level section only; without grouping its stories stand alone.
* **Fictional preview.** Three paired fictional stories (nuclear energy, AI rules, a space mission) were added to the preview feeds so the briefing, the top-story rule and the nuclear topic can be seen.
* **Mobile web app preparation (both products, shared layout).** A web app manifest, icons (180, 192, 512 and a maskable 512), the iPhone home-screen meta tags and theme colours, and the existing safe-area handling. Personal names itself "Observable Personal" through its patches. **No service worker, no Cache Storage, no offline content cache**, and the build check fails if one appears. The phone navigation (tab bar and Menu) is unchanged; Personal gains a Your topics entry in the bar and the Menu.
* **Not done, by design:** remote access of any kind (see `P4-MOBILE-ACCESS-PROPOSAL.md`), watchlists, notes, notifications, learning from history, any model.



## Precedence of the briefing rules (added after the corrective review)

Dream's review of PR #46 named seven potential defects in `src/personal/briefing.mjs`, and a second targeted review added two more (rows 8 and 9). Five of the first seven were reproduced against the first implementation before any change was made (the sixth and seventh were confirmed by reading the code and the interface text), then fixed and covered by tests that fail when the fix is removed:

| # | Defect | Reproduced as | Now |
|---|---|---|---|
| 1 | `generalStillReachable` counted remaining general stories without the publisher limit or the quotas | six general stories from one organisation held three slots back for stories that could never be shown: 8 items from 13 eligible | the reserve counts only general stories that can still be added under the publisher limit |
| 2 | the section guarantees were taken one at a time and could fail at a publisher's limit | the greedy choice for one section could take an organisation's last slot that another section needed | the three guarantees are met together by an exact search over the best candidates from distinct organisations; an unmeetable one is reported |
| 3 | the floors, guarantees, share and limit had no stated precedence | quotas capped general news at 3 with 8 UK stories available | the precedence below, enforced and tested |
| 4 | the final sort undid the normal-before-less ranking | 24 of 108 story pairs showed a topic marked less before a normal story | the display order is top, more, normal, less; each in the shared order |
| 5 | the limit counted source ids (feeds) | five feeds of one organisation placed five items against a limit of three | the limit counts the lead source's `ownerGroup`, the same unit the interface calls "publishers" |
| 6 | a broader section marked less could not be overridden by a narrower topic marked more, and the reverse was wrong | Science & Space more with nuclear energy less treated nuclear stories as more | the narrower marked topic decides over the broader one, in either direction |
| 7 | the topics page and the briefing text said general news and top stories are "always" included | text | the wording says "where eligible stories exist" and the briefing reports when they do not |
| 8 | (second review) `canTake()` judged the general share only after taking a story, with `min(need, obtainable)`, so a specialist story could use an organisation's remaining room and be accepted because fewer general stories than needed were left afterwards | one organisation led a science story (marked more) and three general stories: general news ended at 5 of 12 when 6 was reachable; the 120-day sweep also hit it (day 101) once the oracle checked the reachable maximum | a story is taken only if it does not lower the reachable general share below the floor, compared with what was reachable before it (`reach(c) >= min(GENERAL_FLOOR, reach(null))`) |
| 9 | (second review) could the guarantee search choose between equally valid combinations so that less general news is reachable? | **not reproducible.** The reachable general total is, per organisation, the smaller of its eligible general stories and its limit; which of an organisation's stories is shown first does not change it. R16 runs a day with two valid combinations in both tie-break orders and gets the same amount; a 2,500-day search with the independent oracle found no case | unchanged. The search still maximises sections met, then shared rank; it does not need a general-news tie-break |

**Precedence.** Each rule yields only to the rules above it. A rule that cannot be met is reported on the briefing (`shortfalls`), never hidden and never met by breaking a rule above it.

0. **Hard limits.** Only stories whose lead source permits the headline to be displayed, inside the window, are considered at all (so no guarantee is "met" by a story that would then be dropped). At most 12 items; one item per story group; at most 3 items led by one publishing organisation.
1. **Top-story floor.** The first three stories reported by two or more publishers, by the shared score, come first and in that order, whatever the preferences. Fewer qualify on some days; the briefing says how many.
2. **Section guarantee.** UK, World and Business each keep one item where an eligible story exists. A section with no eligible story, or whose eligible stories all come from organisations already at their limit, is reported with that reason.
3. **General-news share.** At least half the briefing: six of twelve, or every eligible general story if fewer, or as many as the publisher limit allows. The usual section quotas (UK 3, World 3, Business 1) are lifted for the general sections only as far as this needs. If general news is still below half of what is shown, the briefing says so and why.
4. **Preferences.** Topics marked more (up to five items), then the rest by the shared score, topics marked less last, in what is selected and in what is shown. A narrower topic that is marked decides over its broader section; within one level of breadth, more wins over less. A topic left at normal is not a mark and leaves the broader section in charge. Preferences never change rules 0 to 3.
5. **Shared score and quotas** for everything else.

**The publisher unit is the publishing organisation** (`ownerGroup`), not the feed. The interface counts "publishers" as distinct organisations (`src/site/attribution.mjs`), the top-story rule counts them that way, and the per-publisher limit now does too. A publisher count is a count of organisations that reported a story; it is not evidence that the story is independently confirmed, and no text says so.

**Public is unchanged.** The Public `buildEdition` still counts the lead source id against its limit. Today no two Public register sources share an `ownerGroup`, so the two units give the same Public output; if a register ever lists two feeds from one organisation they will differ. Aligning Public is a one-line change that would alter Public behaviour, so it is left as a decision for Dream.

**What the interface may and may not say.** It may say that the briefing keeps up to three top stories and a minimum share of general news as far as eligible stories exist that day, and it shows the shortfall notice when they do not. It does not say general news or top stories are "always" included, does not say a story is confirmed, verified or corroborated, and gives no reassurance that the briefing is balanced beyond what the shortfall notice can show.

**Tests.** `test/p4-briefing-rules.test.mjs` checks every edition against an oracle written independently of the implementation: sparse coverage, a single-publisher day, several feeds of one organisation, missing general sections, exhausted publisher limits, conflicting quotas, no multi-publisher story, a blocked headline, ordering, overlapping preferences, a shared-organisation capacity case (R15), equally valid guarantee combinations (R16), and a sweep of 120 uneven days over a spread of preference combinations (more than 5,000 editions). The oracle also checks that general news reaches the most the hard limits and the top stories allow, up to six of twelve. A one-off sweep of 2,500 further days found no violation. The existing exhaustive test (all 2,187 combinations on four well-populated days) is retained and passes unchanged in what it asserts.

## Defects found at the first Windows acceptance (6 December 2026) and what changed

Found by hand on the Windows laptop (Node v24.13.1). They are manual observations; the reproduction and the fixes are checked by the automated real-Chrome tests, which are reported separately and do not replace a second manual session.

| # | Defect (manual) | Cause (reproduced in real Chrome on the preview) | Now |
|---|---|---|---|
| A | Subscribing to a source left the Subscriptions page as plain, unstyled browser HTML | the page script reloaded straight after the API call, while the generation was being retired; the dynamic pages and the Updating page took their layout from the generation, so with none present they were bare, and stayed bare after the rebuild | a persistent, content-free application shell (`build/shell`: the page frame and the layout files only, no story, source or preference text) is kept outside the generation; dynamic pages and the Updating page are drawn in it; the script shows a note, waits until the rebuild has finished and then reloads |
| B | Your topics did the same after More or Less | the same, and a preference change retired the generation although it changes only order and prominence | the digest is split: a preferences-only difference rebuilds in the background while the still-permitted generation keeps being served; subscription, permission, deletion and epoch changes still retire it at once. Preferences persist, and the briefing changes after the rebuild |
| C | on the fictional destination page the Reading history button was blue underlined text on a near-black background, and Saved stories and Front page were inconsistent | the site rule for links in prose overrode the button colours | one button style, readable in both themes; a computed-contrast check (4.5:1) runs on every Personal page |
| D | console error: unrecognised feature `interest-cohort` in Permissions-Policy | an obsolete directive | removed; every other policy is unchanged (`camera`, `microphone`, `geolocation`, `payment`, `usb` stay denied) |

What did not change: a permission, subscription or deletion change retires the generation at once and nothing from before it is shown; restricted publisher content is never served from the shell (it holds no content); the CSP, the isolation rules and the no-store headers are as before; `/api/*` answers 503 JSON while the configuration is unusable. If the shell cannot be captured the app falls back to a minimal first-run page. Rebuild failure is reported on the page, with automatic recovery when a build succeeds.

## What P4 delivers (five items, no more)

1. **Bounded topic preferences.** The person can mark topics from the existing taxonomy (the five topic areas, nuclear energy and the other launch sections) as *more*, *normal* or *less*. A fixed, small number of levels; no free-text interests, no learned profile, no weights the person cannot see. Stored on this computer in the user file as topic ids and levels only. A topic can be changed or cleared at any time; "reset preferences" removes them all.
2. **Balanced general-news coverage.** A floor that personalisation cannot lower: the front page and the briefing carry the top stories by independent coverage regardless of preferences, and a minimum share of each general section is kept even for topics marked *less*, in both cases where eligible stories exist (see "Precedence of the briefing rules": a floor that cannot be met is reported, not hidden). The floor is a tested rule (a fixed minimum of general-news items and of distinct sources), not a preference. "Less" reduces prominence; it never hides a top story.
3. **A rule-based personalised briefing.** A daily briefing made by fixed rules from items already permitted for it: top stories first (the floor), then items in topics marked *more*, ordered by existing group ranking and recency, a fixed length, no more than a stated number from one source, no duplicates within a group. Deterministic for the same inputs. No language model, no external service, no hidden scoring.
4. **Nuclear-energy taxonomy coverage.** The taxonomy gains a reviewed nuclear-energy subject with phrase rules and tests, so it can be a topic, a section and a briefing component, on the same terms as the other subjects. Fictional fixtures only for tests; phrase rules reviewed against the existing false-positive tests.
5. **A useful explanation of why a story appears.** Each story in a personalised view shows one short, honest line from the actual rule that placed it: "Top story: reported by 4 outlets", "In a topic you marked more: Space", "Shown so the briefing stays balanced: General news". The explanation is generated from the same rule data that did the placement, so it cannot say something the rule did not do.

## Permission rules (unchanged and enforced at the operation)

* Personalisation uses a source's text only where the matching purpose is effective *now*: topic matching needs `categorise`, grouping needs `group`, other analysis needs `analyse`. A source without categorisation keeps its reviewed source-level section and takes part in the briefing by that section, never by inferred topics.
* Preferences and explanations contain no publisher wording; they are ids, levels and rule names. Withdrawal or expiry of a purpose removes the affected items from the briefing at once, through the existing decision digest and rebuild, and the explanation updates with it.
* No personalisation data enters the Public build, the Public state or any Public path; the product boundary and tests already refuse this.

## Explicitly out of scope

Watchlists, research notes, notifications, OPML, scheduling or background operation, extra settings pages or toggles beyond the topic levels and reset, learning from reading history, any recommendation model, remote access, desktop packaging. History stays a plain record of what was opened.

## Acceptance (what the PR must show)

* Rule tests: the balance floor holds for every preference combination (property-style over all levels); the briefing is deterministic, bounded in length and per-organisation count; preferences change order and prominence, never the set of top stories.
* Permission tests: a source lacking `categorise` is never placed by inferred topic; withdrawing a purpose removes its items from briefing and explanation in the same request cycle; a failed rebuild leaves nothing.
* Taxonomy tests for nuclear energy: positives, negatives and the existing false-positive checks.
* Explanation tests: every displayed explanation is generated from the placement rule data; a test fails if the text names a rule the placement did not use.
* Browser interaction tests: set and clear a topic level, see the briefing and the explanations change, reset, light and dark, phone and desktop, zero axe violations.
* Budgets: Public budgets and the pinned reference unchanged; Personal page budgets reported with compressed sizes; no new runtime dependency.

## Size and order

Roughly three steps inside one PR: taxonomy and rules with tests, then preferences and briefing in the server and pages, then explanations and the browser tests. It follows the P3 Windows review; it does not begin before it.
