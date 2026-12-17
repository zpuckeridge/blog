---
name: rc
description: >-
  Kick off Bugbot and security review (Grok 4.7 High Fast), a ui-smells review (when UI changed) and project checks together, split check parts and run them concurrently, start fixes as findings arrive (mechanical fixes in the parent; up to 8 disjoint-file Composer 2.5 Fast subagents for the rest), reuse a cached baseline, then one verification pass (skipped when the tree is unchanged, otherwise scoped to the fix diff), pre-commit safety checks, then commit and push. Installs missing gate tools. Always fix, commit and push; the user never needs to ask. Use for /rc or pre-merge cleanup. /review-and-check is an alias for this skill.
disable-model-invocation: true
---

# rc (review + check)

**Default behaviour: always fix all issues, then commit and push. The user never needs to ask for this.**

Do not stop after listing issues. Do not ask for confirmation before fixing, committing or pushing. Fix every finding; skip one only when you state a reason (for example a proven false positive). Then verify, commit and push the current branch.

Run on the **active workspace repo root**. Do not delay launching Bugbot or security review while you inspect the repo.

**Diff default:** `branch changes` (merge-base with the repo default branch: committed, staged and unstaged). Use `uncommitted changes` only when the user asks to review dirty/local work only. `full` reviews the whole repo (see Arguments).

**Hard gate:** never finish, commit or push until **all** of these hold on the current tree:

1. `bun run check` exits **0** (or every part of that script, run concurrently, exits 0 — same work, no extra serial rerun).
2. **React Doctor** score is **100%** (React repos only; see §0).
3. **Ultracite** reports **zero errors and zero warnings**. Warnings are failures.
4. No open Bugbot, security or UI Smells finding remains (fixed, or shown to be a false positive with evidence).
5. The §4 pre-commit safety checks pass.

The gate covers the **whole tree**, including issues that already existed at the merge-base. Anything less is failure. Do not accept "mostly green". Passing the gate and then stopping before commit and push is also failure, unless `$ARGUMENTS` says `no commit`.

Go fast without weakening the gate: run independent work in parallel, start fixing as soon as a finding arrives, apply mechanical fixes in the parent, reuse a cached baseline, skip a second review when the tree is unchanged, scope verification to the fix diff when it has changed, do not repeat a check that already passed unless a later fix could have broken it, and do not wait on remote CI.

**Timings.** Note the wall-clock time (`date +%s`) when the run starts, and when each of these starts and ends: prepare/baseline, each review stream, checks, each fix wave, verification, and pre-commit safety. §5 reports the elapsed seconds. Measure them. Do not estimate, and do not write the timings into the repo.

## Models (always)

- **Bugbot and security review** (§1 and the §3 verification pass): **Grok 4.7 High Fast**.
- **Fix subagents** (§2, and any fixes after §3): **Composer 2.5 Fast**, up to 8 at once, each on its own files. Mechanical fixes stay in the parent (§2) and have no model.
- **UI Smells review:** unchanged (no model set here).

Pass the model in each subagent's `model` field, using the exact id that the subagent tool's model list shows for that name. If that model isn't offered in this session, say so in the §5 recap and use the closest available model. Never silently swap models.

## Arguments

Read `$ARGUMENTS` before §0. Combine freely.

| Option                         | Effect                                                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no commit` (or `skip commit`) | Fix and verify, but do not commit or push.                                                                                                                                                                                              |
| `no push`                      | Commit as normal, but do not push.                                                                                                                                                                                                      |
| `only:<stream>`                | Run just that stream plus the gate parts it implies, and still fix. Streams: `bugbot`, `security`, `ui`, `checks`. `only:ui` implies Ultracite and React Doctor; `only:checks` runs the project check parts only. §4 safety still runs. |
| `full`                         | Review the whole repo, not the branch diff: reviewers get the full repository, checks run full scope from the first pass, and there is no baseline split.                                                                               |

Anything else in `$ARGUMENTS` is extra instructions (scope, areas to skip).

## 0. Prepare in the parent (same turn as §1)

Do this in the parent, in parallel with launching §1 — never as a serial prelude that blocks reviews.

- Read `package.json` scripts. If `scripts.check` is a chain of lint, typecheck, test, build, React Doctor, Ultracite or similar, treat each leaf as its own part. If `check` is a single opaque command, run that command as one part.
- List changed files vs the merge-base (or vs `HEAD` for uncommitted-only). Use this for scoped lint/tests on the _initial_ pass, and to decide whether the UI Smells stream runs.
- Skip `bun install` (or npm/pnpm/yarn) when `node_modules` exists and the lockfile (`bun.lock`, `bun.lockb`, `package-lock.json`, `pnpm-lock.yaml`, or `yarn.lock`) is unchanged vs `HEAD` and not dirty. Install once only when the lockfile changed or `node_modules` is missing.
- **Install missing gate tools instead of skipping them.**
  - **Ultracite** (any JS/TS repo): if it is not set up, run `bunx ultracite init` with the repo's package manager and accept its Biome config.
  - **React Doctor** (only when `react` is a dependency): if it is not present, add `react-doctor` as a dev dependency. In a repo without React, React Doctor is not part of the gate; say so in the recap.
  - Add or extend `scripts.check` so it runs Ultracite and, in React repos, React Doctor. If there is no `check` script, create one from the repo's existing lint, typecheck, test and build scripts plus these tools.
  - Start the C parts for these tools once the install finishes. The install changes get their own commit in §4 (e.g. `build(rc): add ultracite and react doctor`).
- **`.rc-ignore`:** if the repo root has one, read it. Each entry is one known false positive: source, location or pattern, and reason. Pass it to every reviewer and use it in triage, so listed findings are dropped without re-investigating.
- **Baseline.** Unless `full`, keep the introduced / pre-existing split for the origin column and the §5 recap. The split does not decide what gets fixed, and it does not block §1 or §2.

  Cache the result and reuse it when the key matches. Write the cache to the path printed by `git rev-parse --git-path rc-baseline-cache.json` (inside the git directory, so it is never committed). Do not put the cache in the worktree.

  Key the cache by the merge-base commit and everything else that changes the result:
  - the lockfile blob the baseline run uses (`git rev-parse <merge-base>:<lockfile>` when that commit has one; record which lockfile)
  - `bun --version` and the versions of Ultracite, Biome, TypeScript and React Doctor that the baseline actually runs (omit React Doctor when it is not part of the gate)
  - the exact check-part commands run for the baseline

  Store the list of baseline errors and warnings (file, rule and message), including an empty list. Look up the cache before creating a worktree. When the current lockfile blob equals the merge-base lockfile blob, read the tool versions from the current install and compare the full key. When the blobs differ, reuse a stored entry whose merge-base, lockfile blob, bun version and check commands match; those stored tool versions are the ones that lockfile installed. If an install then reports different tool versions, the key missed: run the checks and replace the cache.

  On a key match, reuse that list and do not create a worktree. On a miss, create a detached worktree of the merge-base (`git worktree add --detach <tmp> <merge-base>`) and run the check parts there cheaply (reuse `node_modules` by symlink when the lockfile matches, otherwise install in the background). Run this alongside §1, never blocking it. Write the cache, then remove the worktree. If the baseline cannot run and the cache misses, say so and treat every issue as introduced.

## 1. Kick off everything at once

In the **same turn**, start all of the following together (or only the stream named by `only:`):

| #   | Work                | How                                                                                                                                                                           |
| --- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | Bugbot              | Subagent `bugbot`, `description: Bugbot`, model Grok 4.7 High Fast                                                                                                            |
| B   | Security review     | Subagent `security-review`, `description: Security Review`, model Grok 4.7 High Fast                                                                                          |
| C   | Project check parts | Run **in the parent** as parallel Shell commands. Do **not** wrap them in a subagent, and do **not** also run `bun run check` if you are already running its parts.           |
| D   | UI Smells review    | Only when the diff touches `.tsx`, `.jsx`, `.vue`, `.svelte`, CSS (`.css`, `.scss`, Tailwind config) or user-facing copy. Subagent `generalPurpose`, `description: UI Smells` |

Add `Known false positives: <.rc-ignore entries>` to each reviewer prompt's custom instructions when `.rc-ignore` exists.

**Tree fingerprint.** When the §1 reviewers launch, record the tree they are reviewing so §3 can compare it. Record `git rev-parse HEAD`, the output of `git stash create` (empty means no staged or unstaged tracked edits; the command does not change the worktree and does not include untracked files), and `git hash-object` of each untracked file from `git ls-files --others --exclude-standard`. Do not stage, stash or commit to compute this.

**A. Bugbot prompt:**

```
Full Repository Path: <absolute workspace path>
Diff: branch changes | uncommitted changes
Base Branch: <optional>
Change Description: <optional>
Custom Instructions: <optional>
```

**B. Security review prompt:**

```
Full Repository Path: <absolute workspace path>
Diff: branch changes | uncommitted changes
Custom Instructions: <optional>
```

**C. Project checks** — run each identified part concurrently:

- **Lint / Ultracite:** on the initial pass, pass the changed-file list when the tool supports it. Otherwise run the full lint.
- **Typecheck:** prefer incremental mode (`tsc --incremental`, existing `tsbuildinfo`, or the repo's typecheck script as written if it is already incremental). Do not replace a project typecheck with ad-hoc per-file `tsc`.
- **Tests:** on the initial pass, use the runner's changed-only / impacted mode, or the changed test files, when the tool supports it.
- **Build / React Doctor / anything else in `check`:** run as their own parallel commands.
- Capture full stdout/stderr, exit codes, React Doctor score, and every Ultracite error/warning as `path:line — rule — message`.

**D. UI Smells prompt:**

```
Full Repository Path: <absolute workspace path>
Diff: branch changes | uncommitted changes
Task: Review the changed UI files and user-facing copy with the ui-smells skill
(skills/ui-smells/SKILL.md, or ~/.cursor/skills/ui-smells/SKILL.md). Read the
repo's design system first; it overrides the smells. Report findings in that
skill's review format (location, smell, why, fix; must fix then should fix).
Do not change code.
```

If `bun` is missing, say so and the workflow stops at the gate (do not invent a substitute unless the user names one). If Bugbot, security review or UI Smells fails, retry it **once**; if it still fails, say so and do not claim a clean pass.

## 2. Fix as findings arrive

Do **not** wait for all reviews and checks to finish before fixing. Do **not** wait for the baseline, and do **not** hold a finding because its origin is `pre-existing` or still `?`.

**Mechanical fixes stay in the parent.** Apply a fix yourself when it is safe and mechanical: it cannot change behaviour, and it needs no judgement. Prefer one Ultracite or Biome autofix invocation per wave when that tool already formats and drops unused imports (a single invocation, not a loop). Run the repo's formatter, or remove an unused import that has no side effect, only when that autofix does not cover it. Run the autofix before launching a subagent, and skip any file a subagent is already editing. If a mechanical edit would change behaviour, revert it and treat the finding as a judgement fix. Mechanical fixes still go through §3 and the hard gate.

**Judgement fixes go to fix subagents.** Logic, security, UI, copy, tests, signature changes, refactors, and any edit with more than one reasonable fix are judgement. Leave those to the subagents below.

Keep a running, deduplicated issue list (table below). Append rows as each stream returns. The table is a progress report, not a stopping point.

| #   | Severity | Source | Origin | Location `file:line` | Issue |
| --- | -------- | ------ | ------ | -------------------- | ----- |

- **Source:** `Bugbot`, `Security`, `UI Smells`, `React Doctor` or `Ultracite` (combine sources when the same issue is reported twice).
- **Origin:** `introduced` or `pre-existing`, by matching against the baseline (same file, rule and message; line numbers may shift). Review findings outside the diff are `pre-existing`. Until the baseline lands, mark `?`, then fill the label in. Origin is for the recap. It does not set fix order.
- Every Ultracite warning and every failing React Doctor check is its own row.
- Drop findings that match `.rc-ignore`.

As soon as a stream reports issues:

- Dispatch fixes immediately for issues whose files are not already in flight. Introduced and pre-existing issues are both fixed; the gate needs a clean whole tree. Apply mechanical fixes in the parent. Send judgement fixes to subagents.
- The parent must not edit a file a fix subagent is already editing. If a file needs both a mechanical fix and a judgement fix, give that file to the subagent so there is one writer.
- Batch judgement fixes by file or subsystem. **Two writers at once must never touch the same file** (the parent counts as a writer). Queue a finding if its file is already being edited; start it when that file is free.
- Launch judgement fixes with `subagent_type: "generalPurpose"`, model **Composer 2.5 Fast**, **up to 8 in parallel**, all ready batches in a single message so they run together. If there are more disjoint batches, wait for a slot, then launch the next.
- Prompt shape:

  ```
  Full Repository Path: <absolute path>
  Task: Fix the following issues. Match repo conventions. Do not commit or push.
  Scope: larger refactors are fine, including outside the original diff, as long
  as the app's function and behaviour do not change. If a fix would change
  user-visible behaviour, an API contract or a data shape, do not apply it;
  report it instead.
  Tests: for each confirmed Bugbot bug, add one small test that would have
  caught it, using the repo's existing test runner. If the repo has no test
  setup, say so and skip.
  Gate: the result must keep React Doctor at 100% and Ultracite at zero errors and zero warnings.

  Issues:
  - [#] [Severity] [Source] [Origin] path:line: description

  When done: list what you changed (file + one line each) and any tests added.
  If an issue is a false positive, say why and what you verified instead of
  changing code. If a fix was withheld for changing behaviour, say what it
  would change.
  ```

- Parent skims every diff, including its own mechanical edits, and marks each row fixed, false positive or withheld (behaviour change, reported in §5).
- Fix every listed issue. Skip one only with a stated reason (a proven false positive with evidence, a withheld behaviour change, or a one-line why it is out of scope).
- **Proven false positive:** append it to `.rc-ignore` (create the file if needed) as `<source> | <location or pattern> | <reason and evidence>`. It is committed with the fixes.

## 3. One final verification pass

When the current fix wave is done **and** every stream has reported in, compare the tree with the §1 fingerprint (`HEAD`, `git stash create`, and the untracked-file hashes).

**Unchanged tree.** When `HEAD` is the same commit and the fingerprint matches, no fix and no other edit has landed since the first review. Reuse the first Bugbot and security results, and the UI Smells result when that stream ran. Do not launch those reviewers again. Re-run a project check part only when the §1 pass limited it to changed files, this time at full scope, so the gate still covers the whole tree. Leave a part that already passed at full scope. If everything is green, go straight to §4. If a full-scope part fails, follow the failure rule at the end of this section.

**Tree changed.** Scope Bugbot, security review and UI Smells to the files that differ from the first-review tree and the diff of those files. Pass that diff only. This replaces the §1 `Diff: branch changes` prompt, including under `full`, where §1 reviewed the whole repo. Give each reviewer enough context to judge those changes: the file list, the diff, the findings the fixes addressed, and the behaviour that must stay the same. When the edits are a gate-tool install or `.rc-ignore`, say that. UI Smells runs in this pass only when that diff touches `.tsx`, `.jsx`, `.vue`, `.svelte`, CSS or user-facing copy.

On a changed tree, run that scoped review in parallel with **full-scope** project checks (the same work as `bun run check`). Incremental typecheck caches are fine. Do not run `bun run check` as a serial extra if the parts already cover it.

Prompt shape for a scoped Bugbot or security review:

```
Full Repository Path: <absolute workspace path>
Diff: files changed since the first review
Changed files: <paths>
Fix diff: <diff of those files only>
Context: <findings these changes addressed, and the behaviour that must stay the same>
Custom Instructions: <optional, including .rc-ignore>
```

Scoped UI Smells uses the §1 UI Smells task, limited to the UI files in that same diff. Do not change code.

- If everything is green, go straight to §4.
- If anything fails, fix it under the §2 rules (mechanical fixes in the parent, up to 8 Composer 2.5 Fast fix subagents for the rest), then **re-run only the checks that failed**, plus any other check whose scope includes a file just edited. Scope any further review to the files just edited, with the same context. Do not re-run an already-green Bugbot, security or UI Smells review unless a just-applied fix could reasonably have introduced a new issue there (for example a behaviour or auth change). Do not repeat a long serial loop of every check.
- If the **same** errors remain after **two** fix-and-verify passes, stop: report them verbatim and state that `/rc` did **not** pass. Do **not** commit or push in that case.

## 4. Commit and push

This step is the default. Do not ask whether to commit or push. Only skip it when the hard gate failed, or when `$ARGUMENTS` says `no commit`. With `no push`, commit but do not push.

Only after the hard gate passes:

1. Review `git status` and `git diff`, then stage.
2. **Pre-commit safety** on the staged diff. Run these in parallel; any failure is a gate failure (fix it, then re-run only the failed check):
   - **Secrets:** `gitleaks protect --staged` (or `gitleaks git --staged` on v8.19+). If gitleaks is missing, install it; if that fails, fall back to a pattern scan of the staged diff for keys, tokens, private keys and connection strings. Never print a matched secret; report file and line only.
   - **Blocked files:** unstage and refuse `.env*` (except `.env.example`), `OAK-*.md` report files in the repo root, and binaries over 5 MB.
   - **Dependencies:** if the lockfile changed, run `bun audit` (or `npm audit`, `pnpm audit`, `yarn npm audit`). Fix every high or critical vulnerability, then re-run the affected checks.
3. Commit in **sensible grouped conventional commits** of the form `type(scope): description` (e.g. `fix(auth): …`, `fix(ui): …`). Group by concern rather than one commit per file or one giant commit. Gate tool installs from §0 go in their own `build(rc): …` commit. Regression tests go with the fix they cover. `.rc-ignore` changes go with the fixes. Never use a blanket `chore` message that hides the real change. Never commit secrets or unrelated files.
4. Push the current branch (`git push`, or `git push -u origin HEAD` if it has no upstream). **Never force-push.** Never push straight to `main` or `master` if the repo protects that branch; in that case push a new branch and report the branch name. If the current branch is already a non-protected branch, push it.
5. **Do not wait for remote CI.** Push and go to §5. Report the branch; do not poll checks, Actions or a PR status.

## 5. Close

One short recap:

- **Issues:** total found, fixed, false positives and withheld, by source (`Bugbot`, `Security`, `UI Smells`, `React Doctor`, `Ultracite`), split into **introduced** and **pre-existing** counts. List any withheld behaviour-changing fixes in one line each. Say whether the baseline was a cache hit, rebuilt, skipped (`full`) or unavailable.
- **Gate:** React Doctor % (or "not a React repo"), Ultracite errors/warnings, `bun run check` (or its parallel parts) exit code, and any gate tools installed. **Pass** only if all hold.
- **Pre-commit safety:** secrets scan (tool used, result), blocked files, dependency audit (run or skipped, vulnerabilities fixed).
- **Regression tests:** tests added, one line each, or "no test setup in this repo".
- **`.rc-ignore`:** entries added.
- **Fix subagents:** how many ran, and any model substitution (see Models). Count parent mechanical fixes separately.
- **Timings (seconds):** prepare/baseline, each review stream, checks (initial, and verification when they ran again), each fix wave, verification (reviews reused or scoped), pre-commit safety, and the total from the start of §0.
- **Commits:** list of commit subjects and the pushed branch (or "not pushed: `no push`").
