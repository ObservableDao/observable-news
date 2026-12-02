# Evidence and attribution-compliance audit: Global Voices and NASA (2 December 2026)

**Status: proposal for review. Documentation only.** Nothing here edits `config/sources.json`, any code or any permission, and no permission is renewed, upgraded or withdrawn by merging it. It answers Dream's 1 December questions and proposes changes for a separate reviewed pull request. It does not supersede `docs/sources/TERMS-REVIEW-2026-12-01.md` or the register proposal (PR #33); where it corrects them it says so.

**How it was read, and the limits.** Desk research on 1 December 2026 with a web-fetch tool that returns a *summary* of a page and with web-search excerpts. A summary can omit a sentence, so "not on the page" means "not found in that reading". The terms pages are not archived as text (the archive holds hashes only), so none of this is licence evidence in the register's sense, and it is not legal advice. Quotations are short phrases. No request was made by any Observable tool.

**Until the open questions below are settled, new live content from either source must not rely on the uncertain permission.** Nothing is live: no deployment exists and the demonstration uses fictional content only. This is a standing hold on enabling real collection of these two sources for display, not a change to the register.

## 1. Global Voices (`global-voices`)

### 1.1 What the headline and excerpt rights rest on

| Question | Finding | Source |
|---|---|---|
| What licence applies? | "Creative Commons Attribution-Only", which the site footer names as Creative Commons Attribution 3.0 (CC BY 3.0). It applies to all content created by Global Voices "unless otherwise stated". Sharing and adapting, including commercially, are permitted subject to attribution | Republishing Guidelines page (`/about/global-voices-attribution-policy/`, which the register already cites as `termsUrl`; shows "Updated 9 April 2025") |
| Does the page say anything about headlines, excerpts, summaries or RSS? | **No.** No rule for headlines, excerpts, summaries, feeds or embedding. The RSS Feeds link appears only in site navigation | Same page |
| So what is the basis of the `headline` and `excerpt` rights? | **The CC BY 3.0 licence, with its conditions.** Not a statement about feeds. The register's `headline.clause` ("also invites sites to embed its live headlines using its RSS feeds") has **no support on the cited page** | Same page |
| Where did the RSS sentence come from? | Similar wording exists on a Global Voices RSS feeds page (undated) and on the Traditional Chinese site's copy of an older policy (dated 29 May 2018). Neither is the cited page, and neither is a licence term as read | `TERMS-REVIEW-2026-12-01.md` section 2a |

**Conclusion.** The reference to RSS embedding is misleading as a basis and must be corrected: the right rests on CC BY 3.0 alone, on the conditions in 1.2. This agrees with the PR #33 proposal, which kept `confirmed` and `open-licence` and re-sourced the sentence; this audit goes further and says the sentence should not be presented as a basis at all (proposal 1.5).

### 1.2 Conditions that apply

From the Republishing Guidelines page (2025) and the CC BY 3.0 legal code (section 4(b) and 3(b), read in an unofficial copy of the Unported text; the 3.0 deed on creativecommons.org carries the same summary):

| # | Condition | Where it comes from | Applies to a headline-and-excerpt service? |
|---|---|---|---|
| C1 | Include a **link to the original Global Voices story** | Page: "when you share, republish or translate our stories", at the top of the republished post | Yes as a standing condition for anything taken from a story; the link is the one thing Observable already does |
| C2 | Include **the author's name** at the top | Page, same sentence | **Not established.** Written for republished stories. The licence itself requires the original author's name "if supplied" |
| C3 | Credit **Global Voices** | Page and licence | Yes. Not an exact wording: the page's example wording is not mandatory |
| C4 | Provide the **licence reference** (link to CC BY 3.0) | Licence 4(b) (URI of the licence) | Yes |
| C5 | Give the **title** of the work if supplied, and the **URI** to the extent reasonably practicable | Licence 4(b) | Yes. The headline is the title; the link is the URI |
| C6 | **Indicate if changes were made**, with reasonable steps to label an adaptation | Page summary and licence 3(b) | **Not established for an excerpt.** The licence does not address extracts. If a shortened excerpt is "recognisably derived", it is an adaptation and must be identified |
| C7 | **No implied endorsement** by Global Voices or the author | Page and licence | Yes |
| C8 | **Third-party photos, video and audio** may be on different terms: seek permission from the creators | Page | Yes; already enforced (`images` and `embed` are `not-permitted`) |
| — | Republishers are **asked to tell Global Voices** | Page | A request, not a condition as read. Not recorded as a condition. Doing it is a contact, which is not authorised |

**Headline link versus republication.** The author-at-the-top sentence is written for republished posts, and a headline with a link and a short excerpt is not a republished post. That distinction is real, and **nothing found establishes that it removes any licence obligation**: the licence's credit duties attach to distributing or displaying the work or an adaptation of it, and a short excerpt is, at least arguably, either. The conservative reading, and the one this audit uses, is that C1 to C7 all apply to what Observable displays unless a person with authority decides otherwise on evidence.

### 1.3 Does the existing implementation satisfy them?

Inspected in the repository at `c4dcf4db`. Fictional demonstration pages carry no Global Voices content, so this concerns the code and templates that a real run would use.

| Condition | What the code does | Verdict |
|---|---|---|
| C1 link to original | Every item links to the publisher's story; the story page repeats the link | **Met** |
| C2 author name | The feed parser reads an author (`src/ingest/feed.mjs`: `creator` or `author`), but `compact()` in `src/ingest/collect.mjs` **does not store it**, and no template shows one. The state record keeps id, source, URL, time, group, title and excerpt only | **Not met.** The author is discarded at ingest |
| C3 credit Global Voices | The source name is shown ("First reported by Global Voices") | **Met** |
| C4 licence reference | The footer says headlines and excerpts are shown "with their permission or licence". The licence is **not named or linked** per item, on the story page or in the footer | **Not met** |
| C5 title and URI | Headline shown as the title, link as URI | **Met** |
| C6 changes indicated | Excerpts are cut to the register's `maxChars` (280) and given an ellipsis (`truncateExcerpt`), and are labelled as the publisher's own. There is no statement that the excerpt is shortened | **Not met** if an excerpt is an adaptation; **not established** whether it is |
| C7 no endorsement | Neutral list; no suggestion of endorsement; the register carries "Do not imply endorsement" | **Met**, as a standing condition |
| C8 third-party media | `images` and `embed` not permitted | **Met** |

### 1.4 Conservative handling where attribution metadata is unavailable

* **Author missing from an item.** The feed may carry no author for an item. Conservative handling: do not show the excerpt, show the headline with the source credit, link and licence reference only, and count the item as conditionally displayable; if Dream decides C2 applies to headlines, exclude items with no author (the same fail-closed approach A4 uses for unknown organisations).
* **Licence reference.** It is fixed text for this source, so it is always available once the register carries it.
* **Shortened excerpt.** Always known (the pipeline cut it), so a label is always available.
* **`images`** stay absent and third-party material is never displayed.

### 1.5 What I propose (not applied)

1. **Register correction** (reviewed change to `config/sources.json`): reword `headline.clause` to say the right rests on CC BY 3.0 as stated on the Republishing Guidelines page (updated 9 April 2025), and that the RSS wording is not on that page. Keep `basis: open-licence`. Add the conditions C2, C4 and C6 and "third-party photos, video and audio may be on different terms" to `conditions`. Add the request to notify as a note, not a condition.
2. **Attribution implementation** (one small reviewed pull request, after Dream approves it): keep the author name for sources whose register entry says an author credit is required; show a per-item credit line (author, Global Voices, the licence named and linked, and "shortened" on excerpts); and make a source with a required credit that the item cannot meet show the headline only or none, by the register's rule.
3. **Hold.** Until 2 is merged and Dream has decided whether C2 and C6 apply, real collection of Global Voices for display stays off. Today that costs nothing, because nothing is live.
4. **Consequence if the hold were treated as a downgrade.** If Dream prefers to record the uncertainty in the register, `excerpt` (not `headline`) would move to `pending`. That would not change the independent display-eligible count (3 of 5), because the headline right is unaffected; it would change grouping and excerpt eligibility reports. I recommend the hold rather than a register downgrade, since the licence itself is clear and the gap is in Observable's display.

## 2. NASA (`nasa`)

### 2.1 Do the cited guidelines support news-release text?

The register's `termsUrl` is the NASA Brand Center "Images and Media" page. Read on 1 December 2026:

| Question | Finding |
|---|---|
| What is the page's scope? | It is about "images, audio, video, and media files". **It does not mention text, news releases, press releases or written content** |
| What does "NASA content" mean on it? | The page defines the material it speaks about as images, audio, video and related media files (including files used in 3-D models) which "generally are not subject to copyright in the United States" |
| Who may use it without explicit permission? | News outlets, schools and textbook authors, "subject to compliance with these guidelines" and with credit to NASA |
| Source acknowledgement | NASA should be acknowledged as the source |
| Non-endorsement | Use in a factual manner that does not imply endorsement needs no explicit permission; commercial use must not convey NASA's endorsement of goods or services |
| Third-party material | Sometimes used by permission, marked with the copyright holder's name; NASA's permission does not extend to others |
| Logos | The NASA insignia, logotype and identifiers are not in the public domain |

**Conclusion.** The cited page **does not support the proposed use of news-release text**: it was written for media files, and its definition of "NASA content" is about media. The headline and excerpt rights recorded as `confirmed`, with `basis: public-licence-terms` and the clause "As above", rest on a page that does not address them. The PR #33 proposal and the 1 December terms review treated this as an open limit; the audit establishes that the page itself is silent on text, so the rights as recorded are **unsupported by the cited evidence**.

### 2.2 Other evidence, and what it does and does not show

* NASA's own web pages elsewhere describe NASA material as generally not subject to copyright (for example a data-use page for Earth science data, and archived older notices that said written materials on some NASA sites were presented without copyright). These are on other pages, for other content, some archived and old, so none is the registered page and none is a current licence for news-release text.
* A general legal background exists: works of the United States Government are generally not protected by copyright in the United States (17 U.S.C. 105). It is background, not a licence, and it does not cover text written by contractors, grantees or third parties, and it says nothing about use outside the United States. This is not legal advice.
* NASA says it **sometimes uses third-party copyrighted material**, and that contractors and grantees generally hold copyright in works they produce for the Government. NASA-authored text and third-party or contractor text cannot be told apart from the feed alone.

### 2.3 NASA-authored versus third-party material

A news release or feed item can carry a quotation from a partner, a contractor's text, or an image caption of a third party. The feed does not mark which parts are NASA's. So even if NASA-authored text were confirmed, **the excerpt can include third-party text that NASA's permission would not cover**, and no automatic check can exclude it. A headline (a short title written by NASA) is the lowest-risk text; an excerpt up to 400 characters is the highest.

### 2.4 Which conditions apply, and whether they are met

| Condition | Applies to headline and excerpt use? | Met today? |
|---|---|---|
| Acknowledge NASA as the source | Yes, if the page applies at all | Source name and link are shown: met |
| Non-endorsement (factual use) | Yes, as a standing condition | Neutral presentation: met |
| Third-party material not covered | Yes | Cannot be checked automatically for text: **not met for excerpts** |
| Logos not public domain | Yes | No logo used: met |
| Commercial endorsement wording (other NASA pages) | Not confirmed to apply | Not applicable until confirmed |

### 2.5 Media and imagery

`images` stays `pending` and `embed` stays `not-permitted`. **No media or imagery permission is extended to text, and no text permission is inferred from the media guidelines.**

### 2.6 What I propose (not applied)

1. **Do not rely on NASA for new live content** until evidence for text exists. NASA is a government, not an independent, source, so this does not change the independent count.
2. **Register change for review:** move NASA `headline` and `excerpt` to `pending`, with a clause that says the cited page is limited to media files and does not mention text. Keep `fetch`, `analyse` and `group` as recorded only if a reviewer is content that metadata handling is permitted; otherwise move them too. Readiness consequences, from the 1 December readiness report: display-eligible and active sources fall by one (NASA), and the Science & Space section loses one of its display-eligible sources.
3. **Evidence to look for, by desk research only:** a NASA page that states reuse terms for web text and news releases (for example a copyright or reuse notice for nasa.gov text), archived with a hash and the relevant sentence. If found, the clause and basis can then be rewritten against that page.
4. **Not recommended:** relying on 17 U.S.C. 105 as the basis. It is a legal background fact, not a permission the register can cite, and it does not cover third-party text.

## 3. What this does not do

No permission, right, evidence record, condition, review date or archive entry changes. No readiness figure changes. No publisher is contacted. Nothing is deployed. No tool was run against any network.

Sources: Global Voices Republishing Guidelines (globalvoices.org/about/global-voices-attribution-policy/); Creative Commons Attribution 3.0 Unported legal code and deed (creativecommons.org/licenses/by/3.0/); NASA Brand Center Images and Media (nasa.gov/nasa-brand-center/images-and-media/); NASA STI disclaimers and Earthdata data-use policy (cited only as other pages, as above); desk reading of 1 December 2026.
