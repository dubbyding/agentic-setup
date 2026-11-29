---
name: task-to-pr
description: >-
  Use this skill whenever implementing a feature, bugfix, refactor, or setup task.
  Executes the full PR-first workflow: loads learned rules, checks stack/plugin
  requirements, branches cleanly, implements and verifies changes, and opens a
  GitHub PR citing applied learned rules.
---

# Task-to-PR Workflow

Follow these steps for every coding or configuration task:

## 1. Load Codebase Summary & Relevant Learned Memory
Before planning edits:
1. Check `.agentic/context/CODEBASE_SUMMARY.md` (if missing, run `agentic analyze .` first) to orient yourself on the repo's modules, exports, and conventions.
2. Read the active **Learned Rules** in `AGENTS.md` / `CLAUDE.md`.
3. Query file-scoped or tag-scoped memory for the areas you will touch:
   ```bash
   agentic memory query --paths "src/path/to/file.ts" --tags "typescript"
   ```
   (If `agentic` is not installed globally, invoke `node <path-to-agentic-setup>/bin/agentic.mjs ...`.)
4. Keep a list of every applicable rule ID (`LR-xxx`, `GR-xxx`) so you apply them during implementation and cite them in the PR body.

## 2. Verify Stack & Plugin Readiness
If the task introduces a new library, runtime, database, or external tool:
1. Run `agentic detect` and `agentic plugins recommend`.
2. If a relevant plugin or MCP pack is missing, follow the `setup-project` skill to enable it cleanly in `.agentic/plugins.manifest.json` and run `agentic sync`.

## 3. Create an Isolated Feature Branch
Never commit directly to `main` or `master`:
```bash
git status
git checkout -b agent/<short-kebab-slug>
```

## 4. Implement & Verify
1. Make focused, minimal, well-tested changes that honor all applicable learned rules.
2. If you added, removed, or significantly restructured source files, refresh the codebase summary (`agentic analyze . && agentic sync .`).
3. Run every configured verification command from `.agentic/plugins.manifest.json` (lint, typecheck, unit tests, build).
4. If a test or check fails, fix it before opening the PR.

## 5. Mandatory Pre-Commit Code Review (Standards & Findings Gate)
Before running `git commit` or `gh pr create`, execute the **`pre-commit-review`** skill:
1. Run `agentic review .` (writes `.agentic/context/last-review.json` required by PreToolUse commit/PR hooks).
2. Audit the full `git diff` (via `pr-reviewer-learner` on non-trivial tasks) across all 7 standards (Learned Rules, correctness/edge cases, security, architecture, style, tests, context sync) and list findings (`Blocker` / `Major` / `Minor`).
3. Fix every `Blocker` and `Major` finding, re-run verification commands, and re-run `agentic review .` until it passes with `0` blockers.

## 6. Commit, Push & Open GitHub PR
1. Review `git diff --stat` to confirm no stray files, secrets, or unintended edits exist.
2. Commit with a clear message and push the branch:
   ```bash
   git push -u origin HEAD
   ```
3. Open the PR using `gh pr create` following `.github/pull_request_template.md`, explicitly listing:
   - Summary of changes
   - Verification commands run and results
   - **Pre-Commit Code Review** status & findings resolved
   - **Learned Rules Applied** (e.g., `GR-001`, `GR-004`, `LR-004`)
   - **Memory / Setup Changes** (if any plugins/rules were added)

## Verification Before Finishing
- Confirm the branch is pushed and `gh pr view --json url,state` returns an open PR URL.
- Share the PR link and concise summary with the user so they can review it.
