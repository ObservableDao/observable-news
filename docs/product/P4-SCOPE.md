# P4: Personal personalisation, implementation scope (prepared 6 December 2026)

**Status: implemented in one PR for review (6 December 2026); not merged.** It follows the agreed architecture (P1 context and isolation, P2 nine-purpose permissions, P3 local application) and adds no infrastructure, account, credential, paid service or runtime dependency. The original scope below is kept; this section records what was built and the decisions taken while building it.

## What was built, and the decisions that were taken

* **Rules in two pure modules.** `src/personal/preferences.mjs` (topics, levels, validation) and `src/personal/briefing.mjs` (selection and explanations). The shared edition scoring was split into `editionCandidates` so Public and Personal score the same way; Public still calls `buildEdition` unchanged (the Public site tests and the pinned reference are unaffected).
* **Topics** are the six launch sections plus the nuclear-energy subject (a reviewed taxonomy tag flagged `topic`). Levels: more, normal (absent), less. Stored in the user file as `preferences.topics` (ids and levels only), cleaned on read, validated strictly on write. A change makes the running generation stale (the preferences are part of the decision digest only when set) and the site is rebuilt, exactly as a subscription change is.
* **Nuclear energy is a topic and a briefing component, not a new Public section.** It is a taxonomy tag with phrase rules (including a `not` list so "nuclear powers" does not match) and a title rule that places such stories in Science. A separate section page would add a page and a navigation entry to the Public site; that is left for a decision of its own.
* **The briefing** takes the three top stories by the shared score (two or more publishers) whatever the preferences; guarantees one item for each of UK, World and Business and at least half the briefing as general news; then up to five items from topics marked more, then the rest by the shared score with topics marked less last; at most three items led by one source; no duplicate group; twelve items at most. Same inputs, same briefing.
* **Explanations** are four rule texts built by one function from the rule data stored with the item ("Top story: Reports from N publishers", "In a topic you marked more: X", "Shown so the briefing stays balanced: UK", "Included on coverage and recency", with a "although X is marked less" variant). The wording uses the existing publisher-count label and never says a story is confirmed or independently corroborated.
* **Personal briefing window.** The Public briefing covers the overnight window ending 05:45. A briefing built from a refresh at any other time of day would be empty, so Personal builds a rolling 24-hour briefing up to the moment of the build (`liveEdition`, Personal only).
* **Permissions.** Topic tags now need the source's own `categorise` purpose as well as `analyse` in the Personal build (before this, tags needed `analyse` alone). A source without categorisation takes part by its reviewed source-level section only; without grouping its stories stand alone.
* **Fictional preview.** Three paired fictional stories (nuclear energy, AI rules, a space mission) were added to the preview feeds so the briefing, the top-story rule and the nuclear topic can be seen.
* **Mobile web app preparation (both products, shared layout).** A web app manifest, icons (180, 192, 512 and a maskable 512), the iPhone home-screen meta tags and theme colours, and the existing safe-area handling. Personal names itself "Observable Personal" through its patches. **No service worker, no Cache Storage, no offline content cache**, and the build check fails if one appears. The phone navigation (tab bar and Menu) is unchanged; Personal gains a Your topics entry in the bar and the Menu.
* **Not done, by design:** remote access of any kind (see `P4-MOBILE-ACCESS-PROPOSAL.md`), watchlists, notes, notifications, learning from history, any model.



## What P4 delivers (five items, no more)

1. **Bounded topic preferences.** The person can mark topics from the existing taxonomy (the five topic areas, nuclear energy and the other launch sections) as *more*, *normal* or *less*. A fixed, small number of levels; no free-text interests, no learned profile, no weights the person cannot see. Stored on this computer in the user file as topic ids and levels only. A topic can be changed or cleared at any time; "reset preferences" removes them all.
2. **Balanced general-news coverage.** A floor that personalisation cannot lower: the front page and the briefing always carry the top stories by independent coverage regardless of preferences, and a minimum share of each general section is kept even for topics marked *less*. The floor is a tested rule (a fixed minimum of general-news items and of distinct sources), not a preference. "Less" reduces prominence; it never hides a top story.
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

* Rule tests: the balance floor holds for every preference combination (property-style over all levels); the briefing is deterministic, bounded in length and per-source count; preferences change order and prominence, never the set of top stories.
* Permission tests: a source lacking `categorise` is never placed by inferred topic; withdrawing a purpose removes its items from briefing and explanation in the same request cycle; a failed rebuild leaves nothing.
* Taxonomy tests for nuclear energy: positives, negatives and the existing false-positive checks.
* Explanation tests: every displayed explanation is generated from the placement rule data; a test fails if the text names a rule the placement did not use.
* Browser interaction tests: set and clear a topic level, see the briefing and the explanations change, reset, light and dark, phone and desktop, zero axe violations.
* Budgets: Public budgets and the pinned reference unchanged; Personal page budgets reported with compressed sizes; no new runtime dependency.

## Size and order

Roughly three steps inside one PR: taxonomy and rules with tests, then preferences and briefing in the server and pages, then explanations and the browser tests. It follows the P3 Windows review; it does not begin before it.
