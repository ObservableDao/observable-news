# Access isolation for the sealed evaluation set

Revised 30 November 2026 after review.

**Conclusion first.** A repository this session can reach cannot technically seal anything from this session. A documented instruction not to read a folder is a procedural safeguard, not isolation. The preferred design is **offline scoring on Dream's own computer, with no additional connected repository**. A separate private repository remains a documented second option, with its limits stated. **Two GitHub Actions jobs in one repository do not by themselves establish isolation**, and this document does not claim they do.

## What was checked (30 November 2026, repository metadata only)

No sealed content exists, and none was read. These are facts about the session's own access:

| Finding | Evidence | Consequence |
| --- | --- | --- |
| The session's GitHub credential has **admin** permission on `observable-news` and `observable-news-desk`, and push access to two other repositories | `GET /repos/{owner}/{repo}` returns `permissions.admin: true` | Admin can change rulesets, branch rules, secrets, collaborators and workflows. No rule, protected branch, code-owner file or environment gate **inside** a repository the credential can administer can bind it |
| Branch protection is **not available** on the private desk repository on the current plan | `GET .../branches/main/protection` returns "Upgrade to GitHub Pro or make this repository public" | Even the procedural controls GitHub offers for a private repository are limited |
| Organisation-level endpoints are refused: "sessions are bound to their configured repositories" | `GET /orgs/ObservableDao` returns 403 | A repository that is not attached to a session is not reachable from it. This is the one technical lever found |
| Whether a *new* private repository would be reachable depends on how the GitHub app is installed | Not visible from the session | **Unverified.** It decides the separate-repository option entirely |

## Threats the design must answer

| Threat | Why it matters |
| --- | --- |
| Candidate code (the grouper under test) reads the labels | It would score itself |
| Candidate code reads credentials, other files or the rest of the machine | The grouper is code from a public repository, written by the same party that wants it to pass |
| Candidate code uses the network | It could send item text or anything it can see to anywhere |
| The scorer executes candidate code | The candidate would then run next to the labels |
| Repeated scoring turns the totals into a guide for tuning | See "Preventing adaptive tuning" |
| A person relays case-level results | The set is burned |

## Preferred design: offline scoring on Dream's computer

No additional repository is connected to anything. The sealed items, their labels and the scorer's run records live on Dream's computer.

**Stage 1: candidate run, in a sandbox that has no labels and no network.**

1. Dream runs the frozen grouper (identified by its content tree hash) inside a throwaway environment: a container started with networking off (`--network none`) or a virtual machine with networking disabled. If neither is available, a separate operating-system account with no network and no access to the labels folder is a **weaker** fallback and the result is described as such.
2. The environment receives only the **unlabelled** items, mounted read-only, and one empty output folder. It receives no environment variables, no credentials, no home directory and no repository other than the grouper's own checked-out code.
3. It writes one file, `predictions.json`: item id to group id. Nothing else leaves.
4. The environment is destroyed. It never saw the labels, and the labels were never on the same machine image while it ran.

**Stage 2: trusted scorer, which never runs candidate code.**

1. The scorer is a short, public, reviewed program, pinned by its hash. It is a different program from the grouper and shares no code path with it.
2. It reads `predictions.json` as **data**: a schema check first (only item ids and group labels; fixed size limit; every id known; no other fields), then it loads the labels and computes the approved metrics.
3. It performs no network access and imports nothing from the grouper's code.
4. It prints **totals only**, in a fixed, allow-listed schema (the approved metrics and bounds; strata with fewer than 5 events suppressed; no item ids, no case lists), and appends one line to the local run record.
5. Dream enters the totals in the public score ledger by an ordinary pull request. No label, item or per-case result is entered anywhere.

**At rest.** The labels file is encrypted with a key held only by Dream and is decrypted only for Stage 2. It is never placed in a folder that Stage 1 can see.

**What this achieves.** The candidate never has the labels, a credential, an unrelated file or the network, and the scorer never runs candidate code, so neither of the two direct attacks has a route. It depends on Dream setting up the sandbox correctly; there is no way for anyone else to verify it, so it is **Dream's attestation**.

## Second option, with its boundaries stated: a separate private repository

Kept for the case where Dream wants a record held in GitHub. It is weaker than the preferred design, and the following limits apply. It must not be called "sealed" or "technically isolated" without the negative access test below **and** the boundaries below.

| Boundary | What must be true | What cannot be guaranteed |
| --- | --- | --- |
| **Repository access** | The repository is not attached to any Claude session or app installation, and the app is installed for selected repositories only | Whether the app scope is as stated is Dream's attestation; this session cannot see it |
| **Checkout** | The candidate job checks out the **public** repository at a pinned commit, with `persist-credentials: false`, and never checks out the evaluation repository | Anyone with write access to the evaluation repository can edit the workflow, so a workflow that is correct today may not be tomorrow, and branch protection is unavailable on this plan |
| **Token** | The candidate job has `permissions: {}` (none), no secrets and no environment that exposes secrets | Secrets are repository-wide on the free plan; scoping a secret to one job needs environments, which as far as I know are not available for private repositories on the free plan (not verified here). A secret reachable by one job is reachable by an edit that adds another |
| **Artifact** | The candidate job uploads one file, `predictions.json`, and nothing else. The scorer job downloads it as **data**, validates the schema and size, and does not unpack or execute anything | Artifacts are stored by GitHub and visible to anyone with read access to the repository |
| **Filesystem** | Each job runs on its own fresh hosted runner. The scorer's runner never checks out or runs candidate code | Runner isolation is GitHub's, not verifiable here, and a job that has the labels and a job that runs candidate code in the **same workflow file** share an author's trust |
| **Network** | The scorer job makes no network call after setup | Hosted runners have outbound network by default and it cannot be restricted on this plan, so the candidate job **can** send out the unlabelled item text. The text is rights-limited content, not secret labels, and that exposure is accepted or the option is dropped |

Two jobs in one workflow therefore reduce, and do not remove, the exposure. The option is acceptable only if Dream accepts the rows in the right-hand column.

### Negative test, once Dream has set it up

From a Claude session: ask to attach the repository and call its metadata endpoint. **A refusal is the pass condition.** If either succeeds the repository is reachable, the set is not isolated, and it is described as procedural. Dream should also check in GitHub, under the app's settings, that repository access is "Only select repositories" and that this repository is not selected. Record the date and the result. The check proves reachability at that moment only.

## What may and may not be claimed

| Situation | Permitted wording |
| --- | --- |
| Preferred design, set up and attested by Dream | "Held outside any system Claude can reach; scored offline in a sandbox with no labels and no network. Dream's attestation." |
| Preferred design with the weaker fallback (separate account, no sandbox) | "Held outside any system Claude can reach. Candidate code ran under a restricted account; isolation from the candidate is weaker than a sandbox." |
| Separate private repository, negative test passes, boundaries above accepted | "Technically isolated from Claude sessions as of [date], per Dream's attestation and a negative access test. The candidate job had network access." |
| Anything stored in a repository this session administers | "Procedurally protected only. A documented instruction not to read it." Never "sealed" |
| Unverified app scope | "Isolation not established." |

## Preventing adaptive tuning

Isolation protects the labels. It does not stop someone from learning the labels through the scores. If scoring can be repeated, then changing the code a little and scoring again turns the totals into a guide. **Renaming or renumbering a grouper must never reset that.**

1. **The budget belongs to the sealed set, not to a grouper version.** Each sealed dataset version has a fixed number of acceptance scorings, written into its ledger entry before it is created. The proposed default is **one**. Whatever the grouper is called, every scoring against that sealed version draws on the same budget.
2. **Identity is content, not a number.** A grouper is identified by the hash of the whole tree of grouping code and frozen parameters. A change of version label with the same content is the same grouper. A change of content does **not** earn a new budget, because the budget is per sealed set.
3. **Pass or fail, the scoring is spent.** A failed grouper may not be adjusted and rescored on the same sealed set. The next attempt needs a **fresh sealed version** (new days, new items, new labelling), or it is described as development.
4. **If more than one scoring is wanted,** the number is set in advance, the acceptance bounds are computed with the multiplicity correction (the confidence level is raised to 1 - 0.05/k for k scorings), and the extra scorings are not allowed to inform each other.
5. **Coarse output.** Totals carry the approved metrics and their bounds only. No per-stratum figures for a failing run, no examples, no item ids, no case counts finer than the approved metrics.
6. **Case-level relay burns the set.** If any case-level fact about a sealed version is shown or discussed, the version becomes development data and is marked so in the ledger (`DATASET-POLICY.md`).
7. **The scorer enforces the budget.** It reads the ledger, refuses a run when the budget is used, and records every run, including refusals and aborted runs.
8. **Testing a frozen candidate is not tuning.** No sealed acceptance material (items, labels, per-case or per-stratum results, aggregate scores, error counts, anything discussed from a run) may be used to change code, parameters, thresholds or the choice among candidates. Tuning uses development data only. Choosing among candidates by their sealed scores is tuning unless their number was fixed in advance and the multiplicity correction in item 4 applies. See `EVALUATE-RIGHT-PROPOSAL.md`.

## Residual risks (not removable by any option)

- **A person who wants the labels** can get them: the owner of the computer or repository can always read them. This protects against the grouper's author and tooling, not against the person who holds the set.
- **Case-level relay.** If Dream tells the grouper's author which cases failed, the set is compromised. Rule: relay aggregates only.
- **Contamination before the set exists.** Labellers primed by grouper output, items seen by developers during live collection, or a developer who knows which days are in the set all compromise it (`REVIEW-WORKFLOW.md`). These rest on the people involved.
- **I cannot verify the isolation myself.** Everything above that depends on Dream's computer, the app's scope or the sandbox rests on Dream's attestation.

## What was deliberately not done

- No sealed repository, labels or items were created, and none exist.
- No evaluation repository was created or proposed for creation beyond describing the option.
- No ruleset, secret, collaborator or app setting was changed or tested for bypass.
- No contents of any private repository were read for this investigation.
