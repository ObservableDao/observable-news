# Source attribution requirements (2 December 2026)

**Status: implementation for review. Not merged. Nothing is deployed and no live collection is enabled.** Global Voices stays on hold for new live content, and no permission is upgraded. This is not legal advice.

## What this adds

A reusable, source-configured model of "what must be shown with this source's material", and enforcement that fails closed. Nothing in the code knows any publisher by name: a source's register entry (`config/sources.json`) may carry an `attribution` block, validated by `src/sources/attribution.mjs`, and the same code serves any source whose block validates.

| Requirement | Block field | Where it is enforced |
|---|---|---|
| Original author, or a designated attribution party | `author` (`party: item-author` or `designated`) | `creditFor`; the snapshot leaves out an item with no author; the validator refuses one |
| Publisher credit | `publisherCredit` | carried in `snapshot.attribution` |
| Link to the original article | `originalLink: true` | `creditFor` refuses an item with no https link; validator checks |
| Licence name and link | `licence` (must equal the source's recorded licence link) | `attributionProblems` |
| Copyright and attribution notices | `notices` | carried in `snapshot.attribution` |
| Accurate identification of shortened or modified excerpts | `modification.excerpt` | every excerpt carries `credit.modified`; the validator refuses an excerpt without it |
| No implied endorsement | `noEndorsement` | carried in `snapshot.attribution` |

A block states what must be shown. It **grants nothing**: rights stay in `rights`, evidence in `evidence`.

## What is retained, and what is not

* Only the author's **name** is kept, as `by` on the item record, and only for a source whose block asks for the item's own author, only under the item's effective **headline** right (a grouping-only item carries none), and only from the item's own byline fields. The record is narrowed by the sweep when the right or the requirement goes. No address, link, identifier or markup is kept.
* The byline is a **separate field from `author`**. `author` is what the item policy reads as an organisation selector for some government feeds; a byline is a person's name. They are never conflated, and a byline is never recorded as an organisation.
* **Absent versus discarded.** For each item the parser records which of three things is true: `present` (a usable name), `absent` (the feed has no author element, or one with no text) or `discarded` (an element with text, none of it a usable name: an address only, a link, or too long). Collection counts them apart (`bylinePresent`, `bylineAbsent`, `bylineDiscarded`). RSS `<author>` is defined as an e-mail address, so `address (Name)` and `Name <address>` yield the name and an address alone is `discarded`.
* **What is known about the real Global Voices feed.** The code reads `dc:creator` and `author` (RSS) and `author/name` (Atom). Before this change the parser read the author but `compact()` dropped it, so Observable discarded it. Whether the real feed carries a usable author for each item **is not recorded anywhere**: the 1 December verification recorded item counts and dates only, and no live check is authorised. It is established by a reviewed desk check before any release of the hold, not assumed.

## Fail closed

An item that cannot be credited as required is **not displayed** (`onMissing: omit-item` is the only value). The snapshot also **does not display any attributed source at all** unless the build passes `creditRendering: true`, and production does not: the site does not yet render the credit on every surface that shows an item (cards, lists, editions, the briefing feed, story pages). Rendering and verifying every surface is separate work (below). Until then an attributed source cannot appear, whatever its rights say.

## Global Voices: what was checked, and what changed

Checked on 2 December 2026 against the official CC BY 3.0 Unported legal code (creativecommons.org/licenses/by/3.0/legalcode), read through a page-reading tool, plus the Republishing Guidelines page already cited in the register.

| Point | What the legal code says (paraphrase) |
|---|---|
| Changes | Section 3(b): an adaptation may be made but the changes must be clearly identified. Whether an excerpt is an adaptation is not settled by the text, so the block labels every excerpt |
| Licence notice | **Section 4(a)** (not 4(b)): a copy of the licence or its URI is required |
| Author | Section 4(b): the Original Author's name (or pseudonym) is required **"if supplied"**, and so is any party the licensor designates; "Original Author" is the creator or, if none can be identified, the publisher |
| Title and URI | 4(b): the title if supplied; the Work's URI "to the extent reasonably practicable", where the licensor specifies one pointing to copyright or licensing information |
| Form | 4(b): the credit may be given in any reasonable manner, reasonable to the medium or means used; for adaptations and collections it must be at least as prominent as other contributors' credits |
| Endorsement | 4(b) (the summary read placed it there): no implied connection, sponsorship or endorsement without written permission |
| Termination | Section 7: breach ends the licence automatically |

**Two corrections to the 2 December audit (`EVIDENCE-AUDIT-GV-NASA-2026-12-02.md`, section 1.2), which read an unofficial copy:** the licence-URI duty is in 4(a), not 4(b); and the Work-URI duty applies only where the licensor specifies one. Neither changes a conclusion.

**The Republishing Guidelines page asks for the author's name at the top of republished stories; the licence itself requires it only "if supplied".** Whether that asks for it on a headline with a link is undecided. The block applies it (conservative reading), so an item with no author is not shown. That is Dream's call to relax, and nothing is lost by waiting.

Register changes in this pull request (no status changes): the headline clause no longer cites RSS embedding (the cited page says nothing about headlines, excerpts, feeds or embedding), the excerpt clause says the licence does not address excerpts and that use is held, the conditions add the licence name and link, change identification, third-party media and the undecided author point, and the `attribution` block is added.

## Holds (see HOLDS.md)

`hold-global-voices-attribution` suspends `fetch` and `excerpt` for Global Voices in the live pipeline: no new live content and no excerpt until the release conditions are met. It is recorded apart from the rights, which still read `confirmed` in the register.

## What remains before the hold can be released (not done here)

1. The site renders the credit on every surface that shows an item (the shared headline component, story page, lead and card surfaces, editions, the briefing feed), and the site checks fail if any surface shows an attributed item without it. Needs a build and a fictional fixture source with a block; the Astro build is not available in this workspace, so it was not attempted unverified.
2. Dream decides whether the author credit applies to a headline with a link, and whether an excerpt may be used.
3. A reviewed desk check establishes whether the real feed carries a usable author.

## Not done

No permission upgraded or enabled; no live collection; no publisher contacted; no deployment; no new tool, credential or service.
