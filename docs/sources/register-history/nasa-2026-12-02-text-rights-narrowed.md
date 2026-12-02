# NASA: text rights narrowed to pending (register history, 2 December 2026)

**What changed.** In the same change that removed the documentary hold `hold-nasa-text-evidence`, `config/sources.json` now records NASA's
`fetch`, `analyse`, `group`, `headline` and `excerpt` rights as **pending** (basis none). Dream approved the narrowing on 2 December 2026
after reviewing the proposal (`docs/sources/register-proposals/2026-12-02-nasa-text-rights.md` and its `.patch.json`). `images` (pending) and
`embed` (not-permitted) are unchanged, no imagery right was upgraded, and no text right is inferred from a general public-domain statement.

**Why the previously recorded rights were narrowed.** They were recorded as `confirmed` (basis `public-licence-terms`) on one clause, "News
outlets may use NASA content without explicit permission", cited to the NASA Brand Center *Images and Media* page. The audit of 2 December 2026
(`docs/sources/EVIDENCE-AUDIT-GV-NASA-2026-12-02.md`, section 2) read that page: it concerns images, audio, video and media files and does not
mention text, news releases, written content or feeds. The clause therefore did not establish the text uses the register claimed, and the feed does
not separate NASA-authored text from third-party or contractor text. The narrowing is a correction of what the evidence supports. It is **not** a
finding that NASA text is prohibited, and **not** a finding that it is public domain or free to use.

**What stays.** NASA remains registered as a valuable potential institutional source. Its feed record (`operational`, checked 1 December 2026) is
operational activity only and is unchanged. The archived terms page and its hashes are unchanged. Narrow desk research for official NASA evidence on
reuse of NASA-authored news-release text continues; if found, each right is re-assessed against that page alone by a reviewed register change.

**Why the hold went in the same change.** `validateHolds` rejects a hold on a right the register already records as non-confirmed (it would be redundant),
and the hold must never be removed first. It was removed only after the register change was in place and every boundary was shown to enforce the
pending status (collection, the retained-state sweep, the snapshot from unswept state, the M0 renderer, readiness and the A5 analysis path): see
`test/attribution-compliance.test.mjs` (NASA tests).

## The record as it stood before the change (preserved verbatim)

```json
{
  "rights": {
    "fetch": {
      "status": "confirmed",
      "basis": "public-licence-terms",
      "clause": "News outlets may use NASA content without explicit permission."
    },
    "analyse": {
      "status": "confirmed",
      "basis": "public-licence-terms",
      "clause": "As above."
    },
    "group": {
      "status": "confirmed",
      "basis": "public-licence-terms",
      "clause": "As above."
    },
    "headline": {
      "status": "confirmed",
      "basis": "public-licence-terms",
      "clause": "As above."
    },
    "excerpt": {
      "status": "confirmed",
      "basis": "public-licence-terms",
      "clause": "As above.",
      "maxChars": 400
    },
    "images": {
      "status": "pending",
      "basis": "none",
      "clause": "NASA-made images only; logos and third-party images excluded."
    },
    "embed": {
      "status": "not-permitted",
      "basis": "none",
      "clause": "Not assessed; embeds stay off."
    }
  },
  "conditions": [
    "Logos are not public domain."
  ],
  "summary": "Guidelines confirmed in the architecture review.",
  "reviewedBy": "claude-m0-audit",
  "reviewedAt": "2026-11-28",
  "nextReviewAt": "2027-05-28",
  "evidence": {
    "termsArchive": {
      "status": "archived",
      "sha256": "b2e4c55aa1bd6e5ffd7c07104a06f2d84606b616489244295f5aa89931c7133f",
      "retrievedAt": "2026-11-28T00:56:15Z",
      "url": "https://www.nasa.gov/nasa-brand-center/images-and-media/",
      "textSha256": "ef88aaa6a0db33cefdf6f81cf34beef5cfa40723b8c3d6d4db011839288b3b9c"
    },
    "writtenPermission": {
      "status": "not-requested"
    }
  },
  "licence": {
    "id": "NASA-media-guidelines",
    "url": "https://www.nasa.gov/nasa-brand-center/images-and-media/"
  },
  "termsUrl": "https://www.nasa.gov/nasa-brand-center/images-and-media/"
}
```
