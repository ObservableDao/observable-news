# Four-page minimum-evidence proposal (prepared 1 December 2026)

**Status: proposal for review. Nothing is executed.** No request is made, no tool is run, no approval is created or implied, no publisher is contacted, and no permission, register entry or readiness figure changes by merging this. It builds on `TERMS-REVIEW-2026-12-01.md` section 4 and narrows it to a process that can be followed with existing tooling.

## Scope

Only these four pages (ids from `config/verification-allowlist.json`):

| Page | Official URL |
|---|---|
| `national-archives-ogl-v3` | https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/ |
| `mod-copyright-licensing-info` | https://www.gov.uk/government/publications/ministry-of-defence-copyright-and-merchandising-information-and-documents/ministry-of-defence-copyright-licensing-information |
| `mod-news-editorial-licence` | https://www.gov.uk/government/publications/crown-copyright-mod-news-licence/mod-crown-copyright-news-editorial-licence |
| `gov-uk-terms-conditions` | https://www.gov.uk/help/terms-conditions |

## Baseline already held (no new request needed)

From the genuine first run of 1 December 2026 (`docs/sources/verification-records/verify-2026-12-01-first-run.json`, preserved byte for byte). Method `htmlToText-v1`; all four answered HTTP 200. These are hashes and sizes, not text, and they are not licence evidence. **They are historical comparison records only.** They show what one automated retrieval on 1 December returned. They do **not** prove that a later reading saw the same content, and a reading note is **not cryptographically or otherwise technically bound** to the retrieved page: nothing links the text a reader saw to these hashes. If a page changed after 1 December, a note may describe different content from the hashed copy.

| Page | Bytes | Raw SHA-256 | Text SHA-256 |
|---|---|---|---|
| `national-archives-ogl-v3` | 10450 | `f5b2b9f2af63647cde889fa6c3508f5705925295b74912c68caa28dd37e64aa5` | `98ae9f8e495b81dd0b16c550dbe7d1584a5427512d34cfa47e3b8136dafecf88` |
| `mod-copyright-licensing-info` | 144187 | `76bdd0875413fcb1a0ffc1e7da2ec113fd4e48a27323d59da2f8ca4344a7de98` | `cc4726700f0ea66cf219f1515825997824fa83221c25873e0b3b05320517e202` |
| `mod-news-editorial-licence` | 88889 | `b113d3fd9d3e3d3598d718a49e4fcf34e2ab58be8f0a0f04c14c7bdbc456335d` | `1bedc2b0e54c34dac68c9cc11c5c935e0fa836d2e2ef48f025dcefce38e547e9` |
| `gov-uk-terms-conditions` | 80624 | `44000058785f285d429e892460838441272c82ea264328c24ec3ce1cbdee9a99` | `dc3026d47ca8abef519e0816de90ce11046bae4c34fd0a6b0cc170b19576568a` |

## Minimum evidence per page

One short **reading note** per page, written by an **AI desk reading** of the official page (Claude, reading the page as published; no acquisition tool is run and no human has signed or legally reviewed the note). The note must say so: it is an AI reading, not a human-signed legal review, and not legal advice. It records only:

1. official URL (above) and the date read;
2. the reader (an AI desk reading, with the method used), and the page's own date or version marker if it shows one;
3. the heading or clause number of each provision relied on, and one line on what that provision permits or excludes for Observable's use (a short phrase may be quoted; no page text is stored);
4. the **precise scope** the provision covers (for example which content, which uses, any exclusion such as logos, third-party material or MOD material);
5. whether the page itself states that the page may be copied;
6. an **evidence reference**: the note's own path and the commit that added it, and the baseline hash pair above **named as a historical comparison record only** (the note states whether the page as read appeared consistent with that record, which it cannot prove).

The notes would live in the existing private desk repository, one file per page, in the register's existing evidence form. No new directory structure, schema, validator or tool is proposed.

## May relevant text or a complete copy be retained?

* **Not assumed.** A private repository is a place to store a file, not permission to copy a page. A whole page of a publisher's terms is a copy of their work whether or not anyone else can see it.
* **Default: no full copy and no extended text.** Hashes plus a reading note with short phrases only.
* **Only for the OGL v3 page** can a copy plausibly be justified, because the licence text is the licence itself and the OGL permits copying and adaptation of information it covers with attribution. That is a reading to confirm, not an assumption, and it would need the licence text to say so on the page, a named person to confirm it, and the attribution and licence notice kept. It is not proposed now.
* **MOD copyright licensing information and MOD News and Editorial Licence:** no copy. The existing exclusion of MOD material stays in force and the MOD licensing question is Dream's decision (`docs/sources/GOVUK-MOD-DECISION.md`).
* **GOV.UK terms and conditions:** no copy. The terms may or may not be within the OGL statement on the site; that is unconfirmed.
* **Section hashes** (a hash per heading-delimited section) would show which provision changed without keeping text, but need a reviewed tool change. Not proposed.

This is not legal advice.

## Process (simple, reviewed, existing tooling)

1. Dream approves this proposal (decision 1 below). Dream does not need to prepare the notes.
2. Claude prepares the four notes by desk research of the official pages and opens one documentation-only pull request.
3. A reviewer checks that each note identifies its reader and method accurately, quotes the historical hash pair as a comparison record only, and keeps no page text beyond short phrases.
4. Merge. Register `termsArchive` entries are **not** changed by the merge; any register change is a separate reviewed proposal.
5. A second observation of any page, to see whether its text is stable, needs a **new approval**. None is requested here.

## Decisions for Dream

1. Accept hashes plus a dated reading note as the evidence form for these four pages, with no full copies.
2. Whether any note should later receive a human reading or sign-off before anything relies on it (an AI desk reading is not that).
3. Whether the OGL v3 page alone may later have a retained copy, once the page's own statement is confirmed.
4. Whether the two MOD notes wait for the MOD correspondence decision.

## What this does not do

It does not execute any acquisition, make any request, create any approval, contact any publisher or MOD, change any permission or register entry, or count as licence evidence.
