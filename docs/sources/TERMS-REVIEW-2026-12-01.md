# Terms review, 1 December 2026 (desk research; not a licence archive; no permission changed)

**Scope.** Reconciles a desk reading of two licence pages (Global Voices, NASA) with the genuine first verification record. It does not confirm, renew, narrow or withdraw any permission, changes no register entry, and is not licence evidence. It does **not** establish why any hash changed (section 3). Corrections to the register are proposed separately (`docs/sources/register-proposals/2026-12-01-global-voices-nasa.md`) and are not applied by this document.

**What was read, and how reliable that is.** The desk reading used a web-fetch tool that returns a *summary* of a page, and web-search excerpts, on 1 December 2026. A summary can omit a sentence, so "not found" below always means "not found in that reading", not "proved absent". Quotations are limited to short phrases.

## 1. What the genuine verification record says (`ed0cbca3…6af396`, preserved in PR #30)

The first run recorded each registered terms page against the copy archived on 28 November (method `htmlToText-v1`). Every result is "hash-only check: no permission effect".

| Page | Result | Meaning |
|---|---|---|
| Global Voices attribution policy | **text changed** (raw and text hashes both differ) | the extracted text is not the same as the archived text |
| NASA images and media guidelines | **text changed** (both differ) | as above |
| Mongabay, Liberty Investigates, GOV.UK content reuse, ONS | markup changed, **text the same** | the text hash matches; only markup differs |
| National Archives OGL v3, MOD copyright licensing information, MOD News and Editorial Licence, GOV.UK terms and conditions | **incompatible** (the archived copy came from a different URL) | no comparison is possible; each page answered HTTP 200 |

The record contains hashes and sizes, not text. The 28 November archive is also hashes only, so **neither side of any comparison can be read back**.

## 2. Desk reading of the licensing provisions

### Global Voices (`global-voices`)

| Register records | Found in the reading | Reading |
|---|---|---|
| Licence CC BY 3.0 | Content is under an Attribution-only licence linking CC BY 3.0; sharing and adaptation allowed, commercial use included | Consistent |
| Conditions: credit Global Voices and the author; link original and licence; no implied endorsement | Also: note any changes; for republished stories, the author's name goes at the top with a link to the original; third-party photos, video and audio may not be on the same terms | Consistent. Two details are not recorded in the register (note changes; author name first). Not a permission change |
| `images`: not permitted | Third-party media may differ | Consistent |
| (none) | Republishers are asked to notify Global Voices | A request, not a licence condition as read; not recorded |
| `headline` clause: Global Voices "invites sites to embed its live headlines using its RSS feeds" | **Not found in the reading of the English attribution policy page.** Similar wording **was** found on two other Global Voices pages: its RSS feeds page and the Traditional Chinese site's copy of the policy (section 2a) | The statement has a source, but not on the page the register cites, and the page it appears on is undated |

**No obvious substantive change in the licensing provisions was found in the parts read.** That is the limit of the finding.

#### 2a. The unsupported RSS-embedding statement: what was found

* The Global Voices **RSS feeds page** (`globalvoices.org/feeds/`) says Global Voices provides RSS feeds of its content by country, region, topic and author, and that it welcomes sites embedding them. It refers to the attribution policy for republishing. It shows **no date**, and does not say whether feed items are headlines, excerpts or full text.
* The **Traditional Chinese site's copy** of the attribution policy (`zht.globalvoices.org/about/attribution-policy/`, body in English, page dated 29 May 2018) says readers can look at the RSS feeds for instructions on embedding live headlines. Whether this is the same text as the current English page is **not established**: it may be an older version.
* The English page the register cites as `termsUrl` shows an update date of 9 April 2025 in the reading. A date shown on a page does not prove what changed or when.

**Reading.** The register's sentence is a fair paraphrase of statements Global Voices makes on other pages, but it is attributed to a page in which the reading did not find it. The `headline` permission rests on CC BY 3.0, not on that sentence, and is not weakened or strengthened by it. The fix is to cite the pages that carry the statement, record that one is undated and one is old, and keep the licence as the basis. See the register proposal.

### NASA (`nasa`)

| Register records | Found in the reading | Reading |
|---|---|---|
| Basis: news outlets may use NASA content without explicit permission | The same, "subject to compliance with these guidelines" | Consistent |
| Conditions: logos are not public domain | The insignia, logotype and identifiers are not public domain and are protected | Consistent |
| `images`: pending | Content is generally not subject to US copyright; third-party material is marked as copyright protected | Consistent |
| (none) | **On this page:** NASA should be acknowledged as the source; factual use that does not imply endorsement needs no explicit permission; NASA sometimes uses third-party copyright material, marked with the holder's name, and its own use gives others no rights in it | These three conditions are **on the registered page itself** (from a search excerpt of that page), so they are not "other pages" as an earlier draft of this review said |
| (none) | **Other NASA pages** (jobs disclaimer, an Earthdata data-use page): material may not be used to state or imply endorsement of a commercial product, service or activity, or in a misleading way | On other pages and written for other content; **not confirmed to apply to the news-release feed** |

**Do the conditions apply to the proposed feed uses?** The feed uses are: showing NASA's own headline, an excerpt of up to 400 characters, a link, and the source name. Reading each condition against that:

1. *Acknowledge NASA as the source.* Applies, and is met by the source name and link already shown on every item.
2. *Factual use that does not imply endorsement.* Applies to the way Observable presents items (a neutral list, no commercial context). Nothing in the demonstration or planned site suggests NASA endorses Observable; this stays a standing condition.
3. *Third-party material is marked and not covered.* Applies to any image or quoted material inside a feed item. Observable shows no NASA images (`images` is pending) and shows only text from the feed, so third-party media is out of scope at present. Third-party text quoted in an excerpt would not be covered by NASA's permission, and a person cannot tell this from the feed alone.
4. *Logos.* No logo is used.

**Open limit.** The guidelines page is titled "Images and Media". It speaks of "NASA content" generally and names news outlets, but whether it was written to cover the *text* of news releases is a reading a person should confirm. Text from the NASA site can include third-party or contractor material. This review does not decide it, and the register's `headline` and `excerpt` rights for NASA stay as they are.

## 3. Why the hashes changed: not established

The record shows text changed for Global Voices and NASA. This review **does not know why**. What can and cannot be said:

* A text change need not be a licensing change, but it can be one. The desk reading found no obvious substantive change in the licensing provisions it read, which does not exclude a change in a provision, an added or removed sentence, or a change in text the reading did not cover.
* The two pages are large (about 162 kB and 317 kB), and both may contain content that varies from day to day, such as lists of latest posts or navigation. That is a possibility, not a finding.
* The page-shown dates (Global Voices: 9 April 2025; NASA: a search listing "35 days") are consistent with an unchanged licence text but prove nothing.
* The way to settle it would be a comparison of retained text, which does not exist: both the archive and the record hold hashes only.

**Status: unresolved.** The Global Voices and NASA `termsArchive` entries stay as archived on 28 November, are not treated as refreshed, and the 1 December hashes are recorded only as an observation. Mongabay, Liberty Investigates, GOV.UK content reuse and ONS show unchanged text (markup only), which is also not a confirmation or a renewal.

## 4. Evidence for the four pages without a compatible baseline: minimum sufficient evidence

**This is a proposal. No tool is run, no request is made, nothing is scheduled.** It supersedes an earlier draft that proposed keeping full text copies in the private desk repository.

**Whether to keep full copies.** A private repository is a place to store a file; it is not permission to copy the page. Retaining a whole page of a publisher's terms is a copy of their work whether or not anyone else can see it. Observable is not a lawyer and this is not legal advice: the safer design is to keep the least that does the job. A full copy is considered only where the page itself states that it may be copied (for example a visible Open Government Licence statement covering the page), a person has confirmed that statement on the page, and the copy keeps the attribution and licence notice. For none of the four pages has that been confirmed.

**What the evidence is for.** To show, later, what a publisher's terms said when Observable relied on them, and to notice when the page changes. That does not require the text.

**Minimum sufficient evidence, in order of preference:**

1. **Baseline hashes: already held.** The first run recorded a size, a raw hash and a text hash for each of the four pages on 1 December (method `htmlToText-v1`, preserved in PR #30). These are the baseline for any later comparison; **no new request is needed to obtain a baseline.** What they cannot show is whether the text of a page is stable from day to day, which needs a second observation under a new approval, and a result like the Global Voices one shows a text hash can change for reasons that are not licensing.
2. **A dated reading note, written by a person.** For each page: the URL, the date read, who read it, the page's own date or version marker if it has one, the headings of the provisions relied on, one line saying what each provision permits for Observable's use, and whether the page itself says it may be copied. A person reads the page in an ordinary browser; no tool fetches it. No page text is stored beyond a short phrase.
3. **Section hashes (a possible later tool improvement, not proposed for approval now).** A hash for each heading-delimited section would show which provision changed without keeping any text. It needs a reviewed tool change and its own approval.
4. **A full copy: not proposed.** Only if Dream decides it is needed, and only for a page whose own statement permits copying.

**Per page.**

| Page | Held now | Proposed evidence | Notes |
|---|---|---|---|
| National Archives OGL v3 | hashes, 10,450 bytes, HTTP 200 | reading note | The licence text itself; whether a copy is permitted is for the page to say |
| MOD copyright licensing information | hashes, 144,187 bytes | reading note | Crown copyright; the exclusion of MOD material stays in force; timing relative to the MOD correspondence decision is Dream's |
| MOD News and Editorial Licence | hashes, 88,889 bytes | reading note | As above |
| GOV.UK terms and conditions | hashes, 80,624 bytes | reading note | Part of the GOV.UK content-reuse question, where the production profile stays unresolved and excluded |

**Decisions for Dream.** (1) Accept hashes plus a dated reading note as the register's evidence form for these pages, with no full copies. (2) Who writes and signs each reading note. (3) Whether any later second observation is wanted (a new, separate approval). (4) Whether the MOD notes wait for the MOD correspondence decision.

## What this does not do

It does not upgrade, renew, narrow or withdraw any permission, change the register, run any tool, contact any publisher, or count as licence evidence. The independent display-right count is unchanged. The Global Voices review remains open until the proposed register correction is reviewed.
