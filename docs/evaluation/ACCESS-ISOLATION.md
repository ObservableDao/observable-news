# Access isolation for the sealed evaluation set

**Conclusion first.** A repository this session can reach cannot technically seal
anything from this session. A documented instruction not to read a folder is a
useful procedural safeguard and is **not** isolation. Genuine isolation is
possible, but only through a place Claude's credentials do not reach, and only
Dream can set that up and confirm it. Until then, any evaluation must be
described as **procedurally protected**, not sealed.

## What was checked (30 November 2026, repository metadata only)

No sealed content exists, and none was read. These are facts about the session's
own access:

| Finding | Evidence | Consequence |
| --- | --- | --- |
| The session's GitHub credential has **admin** permission on `observable-news` and `observable-news-desk`, and push access to `observable-dao` and `daymark` | `GET /repos/{owner}/{repo}` returns `permissions.admin: true`; repository list shows `can_push: true` for all four | Admin can change rulesets, branch rules, secrets, collaborators and workflows. No rule, protected branch, code-owner file or environment gate **inside** a repository the credential can administer can bind it |
| Branch protection is **not available** on the private desk repository on the current plan | `GET .../branches/main/protection` returns "Upgrade to GitHub Pro or make this repository public" | Even the procedural controls GitHub offers for a private repo are limited |
| The public repository has an active ruleset `protect-main` | `GET .../rulesets` | Useful for the public repo's change control. Whether admin can bypass it was not tested and should not be |
| Organisation-level endpoints are refused: "sessions are bound to their configured repositories" | `GET /orgs/ObservableDao` returns 403 with that message | The session can only reach repositories attached to it. A repository that is **not** attached is not reachable from this session. This is the one technical lever found |
| Whether a *new* private repository would be reachable depends on how the GitHub app is installed (all repositories, or selected ones) | Not visible from the session; the four visible repositories are consistent with either | **Unverified.** Dream can check it (below). It decides everything |

## Options

| Option | Isolated from Claude? | Cost and effort | Verdict |
| --- | --- | --- | --- |
| 0. Instruction not to read, in a folder of the desk repo | **No.** The credential can read and write it | None | Procedural only. Do not call the set sealed |
| 1. Encrypted labels file in the desk repo, key as an Actions secret | **No.** Admin can add a workflow that exposes the secret, or edit the existing one; branch protection is unavailable on a private repo on this plan | Small | Procedural only |
| 2. **Separate private repository outside Claude's reach**, scoring run by Dream | **Yes, if** the GitHub app is installed on selected repositories only, the new repository is not among them, and no session attaches it | £0. A private repository and a small manual workflow. Some setup by Dream | **Recommended** |
| 3. Dream scores on her own computer; labels never leave it | **Yes**, trivially | £0. Manual, and Dream runs a script | Strongest and simplest. Good for the pilot-to-acceptance path while option 2 is built |
| 4. A trusted third person holds the labels and runs the scorer | **Yes** | £0, depends on a person | Useful if a second independent labeller exists anyway |

## Recommended design (option 2, with option 3 as the fallback)

1. **Dream creates** a private repository (suggested name `observable-news-eval`) and **does not add it** to the Claude GitHub app, to any Claude session, or to this project's tooling. I will not create it, and I should not be given access.
2. **Contents:** the sealed items and labels (DATASET-POLICY.md), a pinned, reviewed scorer, and an append-only record of scoring runs.
3. **Scoring is manual.** Dream starts a workflow in that repository with the grouper's public commit SHA. Two separate jobs:
   - *Job A (candidate):* fetches the public repository at that SHA and runs the grouper on the **unlabelled items only**. It never sees labels. It outputs a predictions file (item id to group id).
   - *Job B (trusted scorer):* has the labels, reads only the predictions, never executes candidate code. It writes **totals only**, in a fixed, allow-listed schema (the approved metrics and stratum totals with minimum cell size of 5 events), to the run summary, which only Dream sees.
4. **The scorer** is authored once, published in the public repository as a reviewable template, and installed by Dream. It never needs to be written inside the private repository by Claude.
5. **Nothing returns to the grouper's author** except those totals, and the totals are entered into the public score ledger by Dream. No per-item result, no case identifiers and no failure examples are relayed (see "Residual risks").

## Negative test, once Dream has set it up

After setup, from a Claude session: ask to attach the repository and call its metadata endpoint. **A refusal is the pass condition.** If either succeeds the repository is reachable, the set is not isolated, and it is described as procedural. Dream should also check, in GitHub under the app's settings, that repository access is "Only select repositories" and that the eval repository is not selected. Record the date and the result in the manifest. The check proves reachability at that moment only.

## What may and may not be claimed

| Situation | Permitted wording |
| --- | --- |
| Dream confirms selected-repositories scope, the negative test passes, scoring is manual | "Technically isolated from Claude sessions as of [date], per Dream's attestation and a negative access test." |
| Option 3 or 4 | "Held outside any system Claude can reach." |
| Anything stored in a repository this session administers | "Procedurally protected only. A documented instruction not to read it." Never "sealed" |
| Unverified app scope | "Isolation not established." |

## Residual risks (not removable by any option)

- **Adaptive leakage through totals.** Repeated scoring of lightly changed groupers lets totals be used as an oracle. Counter: one scoring per grouper version, recorded in the ledger; no per-item or small-cell results; a score never used to pick between variants.
- **Case-level relay.** If Dream tells the grouper's author which cases failed, the set is compromised. Rule: relay aggregates only. A sealed version that has had any case-level discussion is **burned** and becomes development data (DATASET-POLICY.md). The group-2 held-out half is the working example.
- **Candidate code on a runner with labels nearby.** Job separation keeps labels out of the job that runs candidate code. A grouper job still sees the (rights-limited) item text; the runner is ephemeral and the job writes only the predictions file. This reduces, and does not eliminate, the exposure of item content.
- **Humans and platforms.** The organisation's owners and GitHub can read a private repository. The risk is accepted for rights-cleared content; it is not a way to protect anything that must stay secret from them.
- **Contamination before the set exists.** Labellers primed by grouper output, items seen by developers during live collection, or a developer who knows which days are in the set all compromise it (REVIEW-WORKFLOW.md contamination rules). These are procedural and rest on the people involved.
- **I cannot verify the isolation myself.** Everything above that depends on the app's scope or on what Dream's own tooling does rests on Dream's attestation. The negative test is the only check available to me, and it only tests what I can reach.

## What was deliberately not done

- No sealed repository, labels or items were created.
- No ruleset, secret, collaborator or app setting was changed or tested for bypass.
- No contents of any private repository were read for this investigation.
