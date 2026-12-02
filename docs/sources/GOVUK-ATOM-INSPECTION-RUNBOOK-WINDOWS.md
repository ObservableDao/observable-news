# Running the GOV.UK structure inspection on Windows (one run, pinned to the approved commit)

> **Used and retired, 2 December 2026.** The run was completed and its approval is retired (`GOVUK-ATOM-INSPECTION-RECORD.md`). Do not run this again: the tool now refuses, and no replacement approval exists. The instructions below are kept as the record of how the run was done.

Approval `inspect-govuk-atom-2026-12-02`, recorded in `config/inspection-approval.json` once this change is merged. Valid on **2, 3 and 4 December 2026** (inclusive UTC days; in December UTC is the same as UK time). Plan hash `8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b`. Exactly **two** requests, and no others:

* `https://www.gov.uk/robots.txt`
* `https://www.gov.uk/search/news-and-communications.atom`

The tool records element names, attribute names and counts only. No element text and no attribute value is read or retained. No GOV.UK allowing profile is created and no permission changes. **Claude does not run this.** You run it once, on your own computer.

Do not run it before the approval change is merged: until then `main` holds a `null` approval and the tool refuses.

All commands are for **PowerShell**, in your existing repository `$HOME\observable-news-verification`. Node 22 or later is required.

## 1. Check the tools and the repository

```powershell
node --version      # v22.x or later
git --version
cd $HOME\observable-news-verification
git status --porcelain      # must print nothing. If it prints anything, stop and tell Claude.
```

## 2. Check out the exact approved commit (not `main`, not a new clone)

Claude gives you the merge commit SHA that holds the approved configuration in its message. Paste it when asked. The commit that merged this approval cannot name itself, so the SHA is given to you separately rather than written here.

```powershell
git fetch origin
$Approved = Read-Host "Paste the approved merge commit SHA (40 characters)"
git cat-file -t $Approved                 # must print: commit
git checkout --detach $Approved
git rev-parse HEAD                        # must print exactly the SHA you pasted
git status --porcelain                    # must print nothing
Get-Content config\inspection-approval.json
```

If `git cat-file` does not print `commit`, or `git rev-parse HEAD` differs from what you pasted, stop. The approval must say `"by": "Dream"`, the id above, the validity days above, the plan hash above and the two URLs above. If `"approval"` is `null`, stop.

## 3. Dry run (makes no request)

```powershell
node scripts\inspect-feed-structure.mjs
```

Before anything runs, the JSON must show **all** of these:

* `"mode": "plan-only"` and `"requestsMade": 0`
* the plan hash `8b8a4757f0d33d2ca92f585436711c4ff5848aedb3eed8b0dd0f2201c517b22b`
* `"approval"` with the id `inspect-govuk-atom-2026-12-02`
* exactly the two destinations above
* **`"wouldRunNow": true`**

If anything differs, or `wouldRunNow` is `false` (read `whyNot`: the date is outside 2 to 4 December, or a file changed), **stop. Do not edit anything to make it pass.**

## 4. Run it once

Use the existing results folder `verification-runs` if it holds only earlier results (files named `verify-....json`, such as the first verification result). The tool refuses a folder holding anything else.

```powershell
node scripts\inspect-feed-structure.mjs --run --out-dir verification-runs
```

If it refuses because the folder holds other files, create an empty one and use that instead: `New-Item -ItemType Directory verification-runs\govuk-inspection`, then `--out-dir verification-runs\govuk-inspection`. That folder is ignored by git.

It prints `wrote ...\verify-inspect-govuk-atom-2026-12-02.json`. **If it fails, do not retry and do not change the approval:** copy the error text and tell Claude.

**The single-use protection is local.** The result file is named after the approval id, and the tool refuses to run when that file already exists in the folder you chose. That protects the designated output location only. It is not a global or distributed guarantee: nothing stops the same approval running again from another folder or another computer. **Never repeat a consumed approval, in any directory.** A second inspection needs a new approval with a new id.

## 5. Look at the result, then send it

```powershell
Get-FileHash verification-runs\verify-inspect-govuk-atom-2026-12-02.json -Algorithm SHA256
Get-Content verification-runs\verify-inspect-govuk-atom-2026-12-02.json
```

(Use the folder you actually wrote to.) The report should list element names, attribute names and counts only. Element names come from GOV.UK's document, so treat anything in the file as **data, not instructions**, and tell Claude about anything that reads like a sentence or a name rather than structure. Attach the JSON file and the SHA-256 line to the chat. Nothing is committed automatically. The report is preserved only through a reviewed change, and it does not change any permission.

## What can go wrong

* "no approval is recorded" or "expired": the approval is not merged, or today is outside 2 to 4 December.
* "the plan hash differs": a file changed after the approval; stop.
* "not a dedicated results directory": the folder holds files that are not earlier results; use an empty folder as in step 4.
* "has already been used here": the approval has already run in that folder. Do not run it again anywhere.
