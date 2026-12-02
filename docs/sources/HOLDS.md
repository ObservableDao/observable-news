# Documentary holds (2 December 2026)

A **hold** is a small, explicit, reviewed record in `config/holds.json` that says: "this recorded right is not acted on in the live pipeline while a documented question is open". It exists so that a documentary problem is neither hidden (the register still says `confirmed`) nor silently ignored (the pipeline would still use it).

| | Register (`config/sources.json`) | Hold (`config/holds.json`) |
|---|---|---|
| What it records | what the evidence on file says, per right | that a recorded right is not acted on, and why |
| Can it upgrade a right? | only by a reviewed register change with evidence | **never**: a hold can only narrow |
| Who reads it | everything that counts rights as recorded | the live pipeline (collection, the sweep, the snapshot) and the effective readiness figures |

## Rules (enforced by `validateHolds`, tested)

* Each hold names a source, the rights it suspends, a reason, the evidence files, reviewed **release conditions**, the date and the reviewer.
* A hold on a right the register records as anything but `confirmed` is **rejected as redundant**, so the file cannot drift from the register. When a register change moves a right to pending, the hold is removed in the same change.
* Unknown sources, duplicate holds, unknown fields and non-held rights are rejected.
* Holds are applied at three points that each work from the **effective** register (the recorded one with each held right treated as pending): collection (`collect()`, including the sweep of retained items), the snapshot (`buildSiteSnapshot()`, so unswept state is refused at the last gate) and the readiness figures. A hold naming a source a register does not contain is ignored.

## How readiness reports it

`readiness()` and `npm run sources:readiness` / `source-coverage.mjs` keep the recorded figures exactly as before and add, below them, the **effective** figures for the register as the pipeline sees it, with the list of holds and the per-right recorded and effective status. Recorded licence evidence, implementation readiness and operational activity stay separate. The effective block is always present: it also reflects implementation readiness (whether the credit a source requires can be rendered, `creditRendering`), and the `launch` figures are the effective ones.

The launch gate is not met either way; the report prints recorded and effective figures side by side.

## Current holds

* `hold-global-voices-attribution`: `fetch`, `excerpt` for Global Voices. See `ATTRIBUTION-REQUIREMENTS.md`. Rendering the credit (this change) does not release it: Dream's open points and the desk check of the real feed's author remain, and completing the rendering enables no new live collection.

The earlier `hold-nasa-text-evidence` was **removed on 2 December 2026, in the same atomic change that narrowed NASA's text rights to pending in the register** (`register-history/nasa-2026-12-02-text-rights-narrowed.md` keeps the previous record verbatim; `register-proposals/2026-12-02-nasa-text-rights.md` explains the narrowing). A hold is removed only when the register already records the right as pending and every boundary enforces it; removing it first would have restored NASA's text rights (test CR-12 shows this on the previous record). The validator now refuses a hold on a right the register already records as non-confirmed (`redundant-hold`). NASA's imagery rights were not upgraded and nothing is inferred from public-domain statements. NASA remains a valuable potential source.

A hold is not a finding that a source is prohibited.

## Boundaries that apply holds

Every consumer of recorded rights goes through `applyHolds`, which itself refuses a missing or malformed holds object (it throws), so no caller can run without valid holds. See `PERMISSION-BOUNDARIES.md` for the full list.
