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
git fetch origin
git switch main
git pull --ff-only
git log -1 --oneline
```

The last line should show the merge commit you expect (the report names it). If `git pull --ff-only` fails, stop and run `git status` to see why. Do not assume the cause: it may be local changes, but it may also be a diverged branch, a different branch checked out, or a network problem. Nothing should be mixed into a trial, so continue only once the checkout is a clean copy of `main` at the expected commit.

### 1a. Once: refresh the working tree so the protected records are checked out as committed

The repository's `.gitattributes` keeps hash-pinned records (benchmark results, verification and inspection records) byte for byte, while ordinary text may be checked out with Windows line endings. A checkout made before that file existed still holds converted copies, which `git pull` does not rewrite. With `git status` reporting a clean tree:

```powershell
git status
git rm -r --cached -q .
git reset --hard HEAD
git status
git ls-files --eol docs/grouping/baseline.json
```

Both `git status` lines should report nothing to commit, and the last line should show `w/lf` and `attr/-text`. Do not run the middle two lines if the first `git status` shows any change: `git reset --hard` discards uncommitted changes.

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
npm run personal:real -- start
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
