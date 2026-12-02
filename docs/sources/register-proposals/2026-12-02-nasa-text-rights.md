# NASA: register correction proposal for text-related rights (2 December 2026)

**Status: APPLIED on 2 December 2026 (approved by Dream). The record is `docs/sources/register-history/nasa-2026-12-02-text-rights-narrowed.md`; this file is kept as the proposal that was reviewed.** It was first written as a proposal (`config/sources.json` unchanged) and the text below is that proposal's wording. The machine-readable proposal is `2026-12-02-nasa-text-rights.patch.json`. Until it is reviewed, `config/holds.json` (`hold-nasa-text-evidence`) keeps the same five rights out of the live pipeline, and the readiness report shows the recorded and the effective figures side by side. Nothing is upgraded; NASA stays registered as a valuable potential source; it is not declared prohibited, public domain or free to use. This is not legal advice.

## Why

The register records NASA's `fetch`, `analyse`, `group`, `headline` and `excerpt` as `confirmed`, basis `public-licence-terms`, resting on the clause "News outlets may use NASA content without explicit permission" (and "As above" for the rest). The only evidence archived is the NASA Brand Center *Images and Media* page. The audit of 2 December 2026 (`EVIDENCE-AUDIT-GV-NASA-2026-12-02.md`, section 2) read that page: it concerns "images, audio, video, and media files". It does not mention text, news releases, written content or feeds, and its meaning of "NASA content" is about media. So the recorded clause does not say what the register says it does for text.

## Each right assessed on its own

| Right | What the recorded evidence says about it | Independent support found | Proposed status | Notes |
|---|---|---|---|---|
| `fetch` | The page does not mention feeds or collection of text | None on file | pending | The feed is public, but a public feed is not a recorded permission, and the register never infers one from the other. Lowest copyright risk of the five; a reviewer may weigh that, but the register's standard is evidence, and there is none |
| `analyse` | Not addressed | None | pending | Metadata-only analysis could be argued separately; nothing on file supports it |
| `group` | Not addressed | None | pending | Grouping uses the headline text |
| `headline` | Not addressed for text | None | pending | A short NASA-written title is the lowest-risk text; still unsupported |
| `excerpt` | Not addressed for text | None | pending | The feed does not separate NASA-authored text from third-party or contractor text, so an excerpt can carry text NASA's permission would not cover |

`images` stays `pending` and `embed` stays `not-permitted`. **No text right is inferred from an imagery or media permission, and no media permission is inferred from text.** 17 U.S.C. 105 is background, not a licence the register can cite, and it does not cover third-party text (audit section 2.6).

## Readiness consequence (computed, not asserted)

With the proposal applied, or with the hold in force (the two are checked equal by `test/attribution-compliance.test.mjs`), NASA is no longer display-eligible, grouping-eligible or excerpt-eligible: the Science & Space section loses one display-eligible source. NASA is a government/institution source, so the independent-organisation count does not change. The recorded figures, with the register unchanged, do not move.

## Evidence to look for (desk research only; nothing is requested from NASA)

An official NASA page that states reuse terms for web text and news releases (for example a copyright or reuse notice on nasa.gov, or a NASA policy document), read with its date and wording, with the page archived and hashed through the existing reviewed route. If found, each right is re-assessed against that page alone; the hold and this proposal are then replaced by a reviewed register change. Findings so far are in the audit; no official page for NASA-authored news-release text has been found.

## Decision for Dream

Review the patch. If accepted, merge it as a register change and remove `hold-nasa-text-evidence` in the same pull request. If you prefer to keep the recorded rights until the evidence search ends, leave the hold in place: the pipeline behaves identically either way.
