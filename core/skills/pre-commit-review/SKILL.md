---
name: pre-commit-review
description: >-
  MANDATORY gate before every `git commit` and `gh pr create`. Audits the full
  diff against project coding standards, security, edge cases, test coverage,
  and all Learned Rules; produces a structured Findings report (Blocker, Major,
  Minor), fixes every Blocker/Major finding, and re-verifies tests BEFORE
  committing or opening a PR.
---

# Pre-Commit Code Review (Standards & Findings Gate)

Run this workflow **before every `git commit` and `gh pr create`** (enforced by `GR-004` and runtime `PreToolUse` hooks). Never commit unreviewed code.

## 1. Run Automated Pre-Commit Check
Run the CLI gate on the target repository:
```bash
agentic review .
```
This inspects branch hygiene (`GR-001`), secrets/credentials, merge markers, debug leftovers, linter/type suppressions, empty catch blocks, test-update coverage (`GR-003`), `AGENTS.md` context budget, and writes `.agentic/context/last-review.json` (which unlocks `PreToolUse` commit/PR guards when `0` blockers remain).

## 2. Inspect Full Diff Against 7 Engineering Standards
Run `git diff` (and `git diff --cached` plus any untracked files) and audit every changed hunk (using the `pr-reviewer-learner` specialist agent for non-trivial changes):

1. **Learned Rules Compliance**: Verify every rule ID returned by `agentic review` (`LR-xxx`, `WR-xxx`, `GR-xxx`).
2. **Correctness & Edge Cases**: Check null/undefined handling, boundary conditions, async/error paths, and OS path portability (Windows + POSIX).
3. **Security & Safety**: Check input validation, auth/authorization checks, shell/SQL/XSS injection risks, and secret handling.
4. **Architecture & Scope**: Confirm changes respect module boundaries, avoid duplicated logic or dead code, and stay tightly scoped to the task.
5. **Coding Standards & Readability**: Verify naming conventions, strict typing, early returns, clean error messages, and formatter/linter conformance.
6. **Tests & Regression Coverage (`GR-003`)**: Confirm new behavior and bugfixes have automated tests covering both happy paths and edge cases.
7. **Context & Sync Hygiene**: Confirm `.agentic/context/CODEBASE_SUMMARY.md` is updated if modules changed (`agentic analyze`) and `AGENTS.md`/`CLAUDE.md` are synced (`agentic sync`) if rules/plugins changed.

## 3. Record Structured Findings
List every issue discovered before committing using this severity scale:
- **Blocker**: Correctness bug, security vulnerability, failing check, protected branch commit, or violated Learned Rule. **Must fix before commit.**
- **Major**: Missing edge-case test, brittle error handling, standards/architecture violation, or maintainability hazard. **Must fix before commit.**
- **Minor**: Small clarity/naming/cleanup improvement. Fix now if quick and safe.
- **Nit**: Optional stylistic suggestion.

Format each finding with `Severity | Standard/Rule | file:line | Issue & Fix`.

## 4. Fix-Before-Commit Loop
If **any** `Blocker` or `Major` finding exists:
1. Fix every finding (handing back to `implementer`/`ui-specialist` in ADD mode).
2. Add or update regression tests (`verifier-tester`).
3. Re-run all verification commands (lint, typecheck, test, build).
4. Re-run `agentic review .` and confirm `Result: PASS (0 blocker(s))`.

## 5. Proceed to Commit & PR
Only once `agentic review .` passes with `0` blockers and all `Blocker`/`Major` manual findings are resolved:
1. Commit on your `agent/<slug>` branch and push.
2. Create the PR via `gh pr create`, summarizing the **Pre-Commit Code Review findings resolved** in the PR description.
