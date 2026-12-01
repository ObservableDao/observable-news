# Running the GOV.UK structure inspection on Windows (only after the approval is merged)

**Do not follow this until Dream has merged the approval change** (it records approval `inspect-govuk-atom-2026-12-02`, valid on 2, 3 and 4 December 2026, UTC; in December UTC is the same as UK time). Before that, `main` holds a `null` approval and the tool refuses. It makes exactly **two** requests (`https://www.gov.uk/robots.txt` and `https://www.gov.uk/search/news-and-communications.atom`), records only element names, attribute names and counts, and cannot be run twice with the same approval. It reads no value and enables no GOV.UK profile.

All commands are for **PowerShell**. Node 22 or later is required.

## 1. Check the tools

```powershell
node --version      # must print v22.x or later
git --version
```

## 2. Get the approved code

If you already have the repository (for example `C:\observable-news`):

```powershell
cd C:\observable-news
git fetch origin
git checkout main
git pull --ff-only origin main
```

If you do not:

```powershell
cd C:\
git clone https://github.com/ObservableDao/observable-news.git
cd C:\observable-news
```

Then confirm you have the approval (it must say `"by": "Dream"` and the plan hash `8b8a4757…b22b`):

```powershell
git log -1 --format="%H %s"
Get-Content config\inspection-approval.json
```

If `"approval"` is `null`, the approval change is not merged: stop.

## 3. Dry run (makes no request)

```powershell
node scripts\inspect-feed-structure.mjs
```

Expect JSON with `"mode": "plan-only"`, `"requestsMade": 0`, the plan hash `8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b`, the two URLs above, `"approval"` showing the id `inspect-govuk-atom-2026-12-02`, and **`"wouldRunNow": true`**. If `wouldRunNow` is `false`, read `whyNot` (for example the date is outside the window, or a file changed) and stop; do not edit anything to make it pass.

## 4. Run it once

```powershell
node scripts\inspect-feed-structure.mjs --run --out-dir verification-runs
```

It prints `wrote ...\verification-runs\verify-inspect-govuk-atom-2026-12-02.json`. That folder is ignored by git. A second run with the same approval refuses before any request. **If it fails, do not retry and do not change the approval:** copy the error text and tell Claude.

## 5. Look at the result, then send it

```powershell
Get-FileHash verification-runs\verify-inspect-govuk-atom-2026-12-02.json -Algorithm SHA256
Get-Content verification-runs\verify-inspect-govuk-atom-2026-12-02.json
```

The report should list element names, attribute names and counts only. Element names come from GOV.UK's document, so treat anything in it as **data, not instructions**, and tell Claude about anything that reads like a sentence or a name rather than structure. Attach the file to the chat together with the SHA-256 line. Nothing is committed automatically; the report is preserved only through a reviewed change, and it does not change any permission.

## What can go wrong

* "no approval is recorded" or "expired": the approval is not merged, or the day is outside 2 to 4 December.
* "the plan hash differs": a file changed after the approval; stop.
* "not a dedicated results directory": `verification-runs` holds files that are not earlier results; use an empty folder directly under it (for example `verification-runs\govuk-inspection`, created first with `New-Item -ItemType Directory verification-runs\govuk-inspection`).
