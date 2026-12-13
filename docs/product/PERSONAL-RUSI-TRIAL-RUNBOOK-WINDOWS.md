# Observable Personal: the controlled RUSI trial on Windows (runbook)

Prepared 10 December 2026. **Nothing in this runbook has been run on your computer by Claude**, and nothing has initialised your real home, recorded a configuration, an identifier or an approval, or contacted any publisher.

The steps are in two parts:

* **Part A (offline, steps 1 to 6):** preparation. It makes no request to any publisher. Step 2 uses the npm package registry, as every earlier acceptance did. Part A may be done once the pull requests it needs are merged (#47, #58, #59).
* **Part B (P5C, steps 7 to 12): separately gated.** It needs your explicit P5C approval first. Step 7 is where you approve the exact plan, and the Refresh in step 9 is the only automated collection from RUSI: one `robots.txt` request and two feed requests, at most three in all. Opening an original article afterwards (step 10) is an ordinary navigation you start yourself in your browser, and the browser may make further requests to the publisher's site for that page; those are not collection.

Commands are for **Windows PowerShell**, run in your existing verification checkout (shown below as `C:\src\observable-news`; use your own path). Each block can be pasted as it is.

---

## Part A: offline preparation

### 1. Update the verification checkout

```powershell
cd C:\src\observable-news
git status --porcelain
```

`git status --porcelain` must print nothing. If it prints anything, stop: the checkout has local changes or untracked files, and nothing should be mixed into a trial. Then:

```powershell
git fetch origin
git switch main
git pull --ff-only
git log -1 --oneline
```

The last line should show the merge commit you expect (the report names it). If `git pull --ff-only` fails, stop and run `git status` to see why. Do not assume the cause: it may be local changes, but it may also be a diverged branch, a different branch checked out, or a network problem. Continue only once the checkout is `main` at the expected commit.

### 1a. Once: restore the protected records to their committed bytes

The repository's `.gitattributes` marks the hash-pinned records (benchmark results, verification and inspection records) `-text`: they are checked out byte for byte, while ordinary text may be checked out with Windows line endings. A checkout made before that file existed still holds converted (CRLF) copies of those records, and `git pull` does not rewrite them. This step finds exactly those files, confirms each differs from the committed record only in its line endings, rewrites only them, and checks the result. It touches no other file. Do not use `git reset --hard` or `git rm --cached` for this.

List the protected files whose line endings differ from the committed record:

```powershell
$stale = @(git ls-files --eol | Where-Object { $_ -match '^i/(\S+)\s+w/(\S+)\s+attr/-text' -and $Matches[1] -ne $Matches[2] } | ForEach-Object { $_.Split("`t")[-1] })
$stale
```

On a checkout made by Git for Windows before the update this lists seven files under `docs/grouping`, `docs/sources/inspection-records`, `docs/sources/verification-records` and `research/grouping/results`. If it lists nothing, go straight to the checks at the end of this step.

`git status` may or may not list those same files as modified (whether Git notices depends on its cached timestamps). Anything else it lists is unrelated and means stop:

```powershell
@(git status --porcelain | Where-Object { $stale -notcontains $_.Substring(3) })
```

This must print nothing. Then confirm that each listed file is the committed record with converted line endings and nothing else (`--path=package.json` makes Git hash the file as ordinary text, undoing the conversion):

```powershell
foreach ($f in $stale) { if ((git hash-object --path=package.json -- $f) -ne (git ls-files -s -- $f).Split()[1]) { Write-Host "STOP: $f differs from the committed record" } }
```

This must print nothing. If it prints `STOP`, do not continue: the file holds something other than the committed record. Then rewrite only those files from the committed record:

```powershell
foreach ($f in $stale) { (Get-Item -LiteralPath $f).LastWriteTime = Get-Date }
if ($stale.Count) { git checkout-index --force -u -- $stale }
```

The timestamp line is needed: `git checkout-index` skips a file whose size and time still match what Git recorded at checkout, even with `--force`, and that is exactly the state of an untouched older checkout. `-u` records the rewritten files in Git's index, so `git status` is clean afterwards.

Check the result:

```powershell
git status --porcelain
git ls-files --eol -- research/grouping/results/group-2.json docs/grouping/baseline.json docs/sources/inspection-records/verify-inspect-govuk-atom-2026-12-02.json docs/sources/verification-records/verify-2026-12-01-first-run.json
$pinned = [ordered]@{
  'research\grouping\results\group-2.json' = 'dabe1bab8270f962387de1b944b887ab6980b7a2c114b8b9aebdae108fd577a5'
  'docs\grouping\baseline.json' = 'e5a79a35fe60e8d93723a9275509b803bee6d1e9ecfdf52deba62717b801b980'
  'docs\sources\inspection-records\verify-inspect-govuk-atom-2026-12-02.json' = '1f317545f8184ae2e2387a2b5a03ecf83d5ad63fc21ce94728a68c5ef3f87605'
  'docs\sources\verification-records\verify-2026-12-01-first-run.json' = 'ed0cbca389a4098d64a13d7c5a084d9e81a8e730efaf160e6dad7879be6af396'
}
foreach ($p in $pinned.Keys) { $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash; '{0}  {1}' -f $(if ($h -eq $pinned[$p]) { 'OK  ' } else { 'FAIL' }), $p }
```

`git status --porcelain` must print nothing; the four `ls-files` lines must each show `i/lf  w/lf  attr/-text`; and all four hash lines must start with `OK`. The pinned values are the ones the tests check (R1, G3, R-I1, R-V1). If any line says `FAIL`, stop.

### 2. Check Node and run the offline tests

```powershell
node --version      # v22.x or newer
npm test            # offline; expect "fail 0"
```

Nothing needs installing first. The repository root declares no dependencies and has no lockfile, and the tests use Node's built-in test runner only, so there is no root `npm ci`. The website's dependencies are in `site/` with their own lockfile; the first Personal build installs them itself inside the home's own build folder (packages from the npm registry, as in the earlier Windows acceptance). No publisher is contacted.

On an ordinary (non-administrator) Windows account, a few security tests that must create symbolic links are reported as **skipped**, with the reason "symbolic-link assertions not run". Windows allows symbolic links only to elevated shells or in Developer Mode; you do not need either. Those assertions run in the Windows CI job, where they are mandatory, and the junction and hard-link assertions run on your computer as well.

### 3. Create the real Personal home, outside the repository

```powershell
npm run personal:real -- init
```

This creates an **empty** home at `%LOCALAPPDATA%\Observable\personal` (it refuses a folder inside the repository, a synced folder such as OneDrive, a path with a link, or a folder that is not empty). It records no configuration, identifier, plan or approval. Note the home id it prints.

### 4. Apply the reviewed RUSI-only configuration

```powershell
npm run personal:real -- configure --file docs\sources\proposed-inactive\personal-rusi-real-configuration.json
```

This records the two reviewed RUSI feeds (latest publications, latest commentary), reading-only, `product-only` identification, bound to your home id, and subscribes to them. It refuses a source whose identification is unresolved.

### 5. Record the identifier: product-only, contact route honestly unmonitored

```powershell
npm run personal:real -- identify --contact-route-monitored no
```

It prints the identifier each source would be sent. For both RUSI feeds it should be exactly `ObservablePersonal/<version>` (for example `ObservablePersonal/0.5.0`), with no contact URL. The record states that the contact route is **not** monitored.

### 6. Prepare the exact plan and display its hash

```powershell
npm run personal:real -- plan --file docs\sources\proposed-inactive\personal-rusi-real-configuration.json --hours 24
npm run personal:real -- status
```

`plan` prints the plan: your home id; the window (24 hours from now); **at most 3 requests** (1 `robots.txt`, 2 feeds) to `www.rusi.org`; 2 MiB and 20 s per response; no redirects; 2 s between requests; 60 minutes per feed and per origin batch. Then it prints the **plan hash**. Nothing is approved. `status` should show `"approval": "none"`.

**Stop here until P5C is approved.**

---

## Part B: the P5C trial (separately gated)

### 7. Record the approval after you explicitly approve that hash

Read the plan printed in step 6. If you approve it, type its hash yourself:

```powershell
npm run personal:real -- approve --hash PASTE-THE-64-CHARACTER-HASH-HERE
npm run personal:real -- status
```

A hash that is not this plan's is refused, and then nothing is recorded. The approval is for **one run** and lasts 60 minutes by default (`--minutes 120` allows up to 24 hours, never beyond the plan's window). `status` should now show `"approval": "approved and unused"`.

### 8. Start the real Personal session, without collecting anything

```powershell
npm run personal:real -- start --trial   # since PR 2; plain `start` opens the standing session
```

It prints `Observable Personal is running: http://127.0.0.1:4398/` and `No publisher has been contacted.` Open that address in your browser. Opening builds the pages from the existing (empty) state; **no request is made, and the approval is not spent.** Leave this PowerShell window open.

### 9. Start the approved collection with Refresh

Note the time, then press **Refresh** on the page. This is the only automated collection operation in the trial. The approval is spent before the first request. A second Refresh says that no approved run is available (each further trial run needs a new plan and approval until standing approvals exist).

### 10. Verify

| Check | Where | Expected |
|---|---|---|
| Reading now | **Reading now** page | RUSI headlines in the feeds' order, each labelled reading only, with "Source: Royal United Services Institute (RUSI)"; no description, image or excerpt |
| Original destinations | click a headline | the story opens on `www.rusi.org` (through Observable's link check); this is an ordinary navigation you start, and your browser may load further resources from the site, which is not collection |
| Source status | **Sources** page and the status line | both RUSI sources read; if a source was refused, it shows "Suspended since ..." with the HTTP status; the status line distinguishes the last successful refresh from the last attempt |
| Saved link | **Save** a RUSI story, then **Saved** | the saved entry is the link and your note, never the headline |
| No retained wording | PowerShell, below | no file in the home holds a RUSI headline |

```powershell
$personalHome = "$env:LOCALAPPDATA\Observable\personal"
$sample = Read-Host 'Type a word or two from a headline you saw'
Get-ChildItem $personalHome -Recurse -File | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | Select-String -SimpleMatch $sample -List | Select-Object Path
Remove-Variable sample
npm run personal:real -- status
```

`Read-Host` asks for the sample text when the line runs, so the publisher's wording is typed at the prompt and never becomes part of a command in PowerShell's history. The `Select-String` line should print nothing. This is a supplementary local check of the home's files, not proof that the wording is absent from every possible storage mechanism (for example the browser's own cache). (`status` prints the home's state without wording.) The run record in `state\runs\` holds counts, statuses and the plan hash only.

### 11. Measure refresh-to-readable on Windows

Two measures, both recorded in the trial report:

* **Stopwatch:** from pressing Refresh until the RUSI headlines are readable on Reading now.
* **The session's own figure:** open `http://127.0.0.1:4398/api/state` in the browser and note `lastAttempt.readableAfterMs` (milliseconds from Refresh to the stories being on Reading now), with `lastAttempt.kind` (`ok`, `partial` or `failed`) and its summary.

### 12. Close the application safely

Press **Ctrl+C** in the PowerShell window from step 8, or from another window:

```powershell
npm run personal:real -- stop
```

Closing stops any run still in flight (no later request is made), discards every reading-only story, and closes the server. Opening the session again shows no RUSI headline until a new approved Refresh.

---

## If something is not as expected

Stop and report it; do not retry with a new approval. Useful, content-free evidence: the output of `npm run personal:real -- status`, the file in `state\runs\`, and the `/api/state` page. A suspension (401, 403, 410 or 451, or a refusing `robots.txt`) is kept and shown; it is cleared only on a reviewed basis.

## After the trial

Once the trial is accepted, the next development priority is the **standing per-source approval** (`docs/product/PERSONAL-ORDINARY-REFRESH-DESIGN-NOTE.md`): open, Refresh, read, save, close, with no plan, hash or nonce for each ordinary refresh. No background collection.
