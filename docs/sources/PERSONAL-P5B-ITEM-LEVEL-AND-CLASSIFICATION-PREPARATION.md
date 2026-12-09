# Observable Personal P5B: item-level restrictions and source classification (preparation, 9 December 2026)

**Status: preparation only.** Nothing here is a permission, nothing is loaded by code, no request was made to any publisher, and no source is activated. The proposed configuration (`proposed-inactive/personal-p5b-proposed-inactive.json`) stays inactive. Real collection (P5C) needs separate explicit approval.

## 1. EASA News and Press Releases: item-level restrictions

### 1.1 Decision prepared: `policy-required`

The copyright page authorises reproduction with the source acknowledged, **save where otherwise stated**, and says that where prior permission is needed for text or multimedia, that permission replaces the general authorisation. That is an item-by-item reservation. The two feeds belonging to EASA does not make every item in them free of such a statement, so `none-declared` is **not** proposed for EASA. The proposal now records `policy-required`.

What `policy-required` means in code (pull request 50; `src/personal/item-restrictions.mjs`, `src/ingest/item-policy.mjs`):

* With the mode set and **no** item policy, the source is unusable: a plan naming it is refused before any request (test P5A-73). That is the safe state, and it is the state the proposal leaves EASA in.
* A policy names, per organisation, a profile that allows or excludes, with evidence and an expiry. An item whose organisation is unknown, unmatched, excluded or unevidenced is dropped before anything is stored, shown or counted (P5A-72). A profile can only narrow the source's rights (A4-4); one lapsed or not-yet-reviewed profile blocks the whole source (P5A-74).

### 1.2 Does the existing evidence support a suitable item-level policy?

**No, not yet, and that is a finding rather than a gap in the work.** A policy needs the field in which a feed item states the organisation or body it belongs to (author, a prefixed category or similar), and the values that field takes. The existing evidence is two archived pages of prose (copyright, RSS) and the feed addresses embedded as hyperlinks. No EASA feed has ever been read, so the item structure is unobserved. Inventing a field name, or assuming that "EASA" is the only value, would be the inference the fail-closed design exists to prevent. The proposal therefore records the decision (`policy-required`), lists what is missing, and builds no policy.

What is missing, exactly:

1. Whether an item carries an organisation-like field at all, and which element holds it.
2. The set of values that field takes across a feed's current items, so that an allow profile can name them and an exclusion can name any that the copyright page's "otherwise stated" reservation would cover.
3. Whether items can carry an item-specific rights statement in the feed itself, and where.

### 1.3 Structure-only inspection proposal (not executed, not approved)

If Dream wishes to close the gap, this is the narrowest request that would. **It is a proposal. Do not execute it.** It needs its own explicit approval, separate from any approval of P5C, and it cannot start while the operator-identifier and contact decisions are open (the identifier is inactive and no contact route is confirmed as monitored).

| Aspect | Proposed bound |
|---|---|
| Requests | At most three: the `robots.txt` of `www.easa.europa.eu`, then one retrieval of each of the two feed addresses recorded in the proposal. No retry, no page or article retrieval, no other address. |
| Order | `robots.txt` first. If it disallows either feed, stop; the feeds are not retrieved. |
| Spacing and volume | The approved project policy: two seconds between requests, one origin batch. One run, once. |
| What is kept | A structure report only: element and attribute names; whether each of the three questions in 1.2 is answered; the item count; for a **controlled label field only** (an organisation or category field, not a title, description or link), its distinct values, capped at 40 values of 80 characters. Nothing else from the body. |
| What is not kept | No headline, description, link, date, author name or any publisher wording. The response body is discarded in memory after the report is built. No store, no run record holding wording, no search index, no snapshot. |
| Environment | Dream's Windows computer, in a temporary scratch folder, never a real Personal home (a real home is not initialised). No deployment, remote access or account. |
| Output | The report is for Dream's review and for writing the item policy by hand. It authorises nothing. |
| Stop conditions | Any status other than 200, any redirect off `www.easa.europa.eu`, any `robots.txt` disallow, a feed that is not XML, or a label field that is not a short controlled label: stop and report. |

Until the inspection is approved and done, EASA stays unusable (`item-level-policy-required`), which is the intended fail-closed state.

## 2. Does item-level narrowing hold end to end?

The question: when a policy narrows or excludes an item, does that stay true through collection, retention, search, snapshots, display and later permission changes, and does an allowed item stay limited to what its profile allows rather than gaining every source-level purpose? Checked in code and against the existing tests; no new run was made.

| Stage | What holds | Evidence |
|---|---|---|
| Collection | Items are decided before storage; unknown, unmatched, excluded, joint-with-excluded and organisation-less items never reach the store, the run record or the health file. Only counts by reason remain. | P5A-72 (searches every retained file for the dropped wording); A4-9 |
| Retention | Narrowing removes what the profile does not allow from the record before it is stored (excerpt, categories, the headline itself when neither headline nor grouping is allowed). A source with no usable policy keeps nothing. | `narrowRecord` in `src/ingest/item-policy.mjs`; P5A-73, P5A-74 |
| Search and snapshots | The Personal snapshot and the search index are built only from stored items, so an item that was never stored cannot appear in either. | `personalSnapshot` in `src/personal/app/build.mjs` |
| Display | Same: only stored items are shown. | as above |
| Later permission changes | A lapsed or not-yet-reviewed profile blocks the whole source and the sweep removes what it kept; restoring a policy restores nothing. A policy change changes the decision digest, so in-flight work made under the old one is superseded. | P5A-74, P5A-75 |

### 2.1 Two limits found (neither is a problem for the prepared EASA and RUSI state)

**Limit A. A stored Personal item does not remember its organisation.** The Public pipeline records the organisation on a stored item, so a later exclusion or narrowing acts on what is already kept (A4-11, A4-12). The Personal store keeps only `id, source, url, headline, excerpt, fingerprint, category, derived, group, publishedAt, storedAt, expiresAt` (`src/personal/retention.mjs`). So if a policy is tightened after items were stored, items already stored from the now-excluded organisation stay until their retention date (at most 14 days under the project policy). Whole-source changes (a lapsed profile, a withdrawn permission) are unaffected, because they act on the source.

**Limit B. The Personal build decides purposes at source level.** It rebuilds the snapshot from stored items with no item policy, so grouping, categorisation and analysis follow the **source's** rights, not the item's. An item narrowed to "no grouping" at collection would be grouped at build time if the source grants grouping source-wide. The narrowing that happens at collection (excerpt, categories and headline removal) does hold, because it removes data before storage.

**Why this does not bite the prepared sources.** For EASA, categorise, group and analyse are `pending` at source level, so no item can acquire them; read-display, store and excerpt are the only effective purposes, and excerpt narrowing is applied before storage. RUSI is reading-only with nothing retained. The limits become live only if a source with a policy is later granted categorise, group or analyse source-wide, or if a policy is tightened after collection.

**Condition recorded until fixed:** do not grant categorise, group or analyse at source level to a `policy-required` source, and treat a tightened item policy as needing a manual store review. 

**Proposed fix (not started; needs Dream's decision, and would be a separate small draft pull request).** Keep `org` and `orgFrom` (or a compact record of the narrowed rights) on the stored item, add them to the retention field list, re-decide stored items in the reconcile sweep, and let the build apply per-item narrowing. This changes the retention schema, so it is held for review rather than folded into this documentation.

## 3. RUSI Publications and Commentary: `none-declared` candidate

**Proposal: `none-declared` for both RUSI feeds, with the basis below, pending Dream's review.** This is the one case where the evidence supports it.

Basis recorded (from the archived RUSI RSS terms, 8 December 2026):

* The permission is **feed-wide and express**: the feeds are available to any individual user or non-profit organisation, and RUSI says the feed supplies headlines and links back to RUSI.org. RUSI itself chooses what each feed carries, so every item in a RUSI feed is one RUSI supplied under that statement.
* The permission is **narrow by its own terms**: non-commercial use, an immediately working link, attribution to RUSI. It is not a general reproduction grant, so it does not rest on "save where otherwise stated" wording as EASA's does.
* **Exclusions reviewed.** The archived terms contain no item-level carve-out, third-party-content reservation or per-item licence statement. They do contain two things that are not item restrictions: RUSI may discontinue the service, and may ask for any specific use to stop immediately. Those are carried as the cessation condition, not as a reason to filter items.
* What `none-declared` does **not** say: that RUSI items are free of rights. It says only that, for this narrow use, the terms declare no item that is outside the permission. If a feed item is ever seen to state an exclusion, the mode must change to `policy-required` before anything further.

RUSI stays headline-and-link reading only: no storage, excerpt, grouping or analytical right is inferred, and nothing in `none-declared` grants one. Attribution to RUSI stays a condition, and ceasing on request stays a condition. This concerns preparation: no permission is activated.

## 4. Source classification for the four proposed sources

The four sources had no `sourceType`, `sections` or `homepage`, so the shared code would have supplied its derived defaults (`independent-news`, section `world`). That would be wrong in both cases: an agency newsroom and a research institute are not independent news, and neither is general world news. The supported vocabulary is fixed (`independent-news`, `government`, `institution`, `company`; sections from `config/taxonomy.json`), and this document does not extend it.

| Source | ownerGroup | sourceType | sections | homepage | Reasoning |
|---|---|---|---|---|---|
| `easa-news` | `easa` | `institution` | `aerospace` | `https://www.easa.europa.eu/` | An EU agency's own newsroom, classed as `institution` as ESA and NASA are in the Public register. Section is the source's subject: civil aviation safety and regulation sits in Aerospace. |
| `easa-press-releases` | `easa` | `institution` | `aerospace` | `https://www.easa.europa.eu/` | Same organisation, same classification; the shared ownerGroup is kept so the two count as one publisher. |
| `rusi-latest-publications` | `rusi` | `institution` | `defence` | `https://www.rusi.org/` | An independent defence and security research institute. There is no think-tank type in the supported vocabulary, and `independent-news` would misdescribe it, so `institution`. Subject section: Defence. |
| `rusi-latest-commentary` | `rusi` | `institution` | `defence` | `https://www.rusi.org/` | As above; shared ownerGroup kept. |

Notes:

* **Source-level only.** These sections describe the source, not any article. No article topic is inferred, and no categorise permission exists for these sources (it is `pending`), so nothing here analyses a headline.
* **Homepage addresses** are the organisations' own root addresses on the hosts already named in the archived terms and feed links (`www.easa.europa.eu`, `www.rusi.org`). No request was made to confirm them.
* **One section each**, so the category label shown beside a story is the source's subject (the reviewed-section rule in the category and search follow-up, pull request 52). The label is never a UK or World claim: a publisher's location is not an event's location.
* **Both stay inactive.** The classification does not enable a feed, grant a purpose or change any gate.
