# P4: Personal personalisation, implementation scope (prepared 6 December 2026)

**Status: scope only. P4 is not started and starts only on Dream's approval after the Windows preview of P3 has been reviewed.** It keeps to the agreed architecture (P1 context and isolation, P2 nine-purpose permissions, P3 local application) and adds no infrastructure, account, credential, paid service or runtime dependency.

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
