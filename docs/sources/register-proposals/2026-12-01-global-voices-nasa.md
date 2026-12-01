# Register proposal: Global Voices and NASA evidence and conditions (1 December 2026)

**For review. Not applied.** This is a document only: `config/sources.json` is not edited, nothing here is read by any code, and merging this document changes no right, no evidence status, no condition and no permission. It proposes exact wording for a later, separately reviewed register change. It renews and upgrades nothing. Reasoning and its limits are in `docs/sources/TERMS-REVIEW-2026-12-01.md`.

## 1. Global Voices (`global-voices`)

### 1a. Correct the source of the `headline` clause

| | Text |
|---|---|
| Now | CC BY 3.0 applies to all Global Voices content; Global Voices also invites sites to embed its live headlines using its RSS feeds. |
| Proposed | CC BY 3.0 applies to Global Voices content (attribution policy page). Separately, Global Voices' RSS feeds page, which shows no date, welcomes sites embedding its feeds; the Traditional Chinese site's copy of the policy, dated 29 May 2018, mentions embedding live headlines. Neither is the cited page, and the licence is the basis. |

* Status stays `confirmed`, basis stays `open-licence`. The proposed text is 331 characters (limit 400).
* Why: the sentence was not found on the English page the register cites, and was found on two other pages (one undated, one old). The correction records where it is, and does not rely on it.
* **Not done:** no new `evidence` field and no `termsArchive` change. The archive stays the 28 November hash entry; the 1 December hashes differ in text and are not recorded as a refresh (the reason for the difference is not established).

### 1b. Carry the attribution conditions the page states

Add to `conditions` (each under 300 characters):

* "Note any changes made to the work."
* "For a republished story, put the author's name and a link to the original story at the top."
* "Third-party photos, video and audio may not be on the same terms: do not reuse them without checking."

Not added: the request that republishers tell Global Voices (a request, not a condition as read).

### 1c. Effect on Observable's display

None today: Observable shows headlines and excerpts, never stories, so the author's name, a link to the original, the licence link and "note changes" are met by the existing attribution line only if that line carries the author's name where the feed gives one. **This is a gap to check in the A2 attribution display before relying on the condition;** it is recorded here, not fixed.

## 2. NASA (`nasa`)

### 2a. Conditions confirmed on the registered page

Add to `conditions`:

* "Acknowledge NASA as the source of the material."
* "Use content in a factual manner that does not state or imply NASA's endorsement."
* "NASA sometimes uses third-party copyright material, marked with the holder's name; NASA's permission does not cover it."

Basis: these appear on the registered guidelines page itself (from a search excerpt of that page, so a person should read the page to confirm before the change is made).

### 2b. Conditions not added

The "may not state or imply endorsement of a commercial product, service or activity, or be used in a misleading way" wording found on a NASA jobs disclaimer and an Earthdata page is on other pages for other content. It is **not** added as a condition of the news-release feed unless a person confirms it applies. The factual-use condition in 2a already covers implied endorsement.

### 2c. Open limit (not resolved by this proposal)

Whether the "Images and Media" guidelines were written to cover the text of news releases (headline, excerpt) is a reading a person should confirm. Until then the existing `headline` and `excerpt` rights are not changed, strengthened or relied on any further.

## 3. What this proposal does not do

No permission is renewed, upgraded, narrowed or withdrawn. No `reviewedAt`, `nextReviewAt` or `termsArchive` field changes. No readiness or coverage figure changes (the independent display-right count stays 3 of 5). No publisher is contacted.
