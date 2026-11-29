---
name: pr-review-learn
description: >-
  Use this skill whenever the user asks to fix PR review comments, address
  requested changes on a PR, or learn from review feedback. Fetches GitHub PR
  comments, implements fixes on the PR branch, extracts durable lessons into
  PR-gated memory, syncs cross-agent rule files, and posts a structured update.
---

# PR Review Fix & Learning Loop

Use this runbook whenever the user says "fix PR #<N>", "address my review comments", or an autonomous runner (OpenClaw/Hermes/GitHub Actions) triggers on PR review feedback.

## 1. Fetch All PR Review Comments
Checkout the PR branch and fetch a structured digest of inline comments, review summaries, and conversation comments:
```bash
gh pr checkout <PR_NUMBER>
agentic pr fetch <PR_NUMBER>
```
If `gh` is unavailable, ask the user to paste the review comments or authenticate with `gh auth login`.

## 2. Triage Every Review Comment
For each comment, classify it into two buckets:
- **Code/Config Fix Needed**: Exact change required on the PR branch.
- **Durable Lesson? (`yes` / `no`)**: Does this feedback express a repeatable coding convention, architectural preference, testing expectation, or pitfall to avoid next time?
  - `yes`: Draft a concise imperative rule (1-2 sentences), scope globs, category, and rationale.
  - `no`: Skip memory creation (e.g., typo, one-off rename, temporary clarification).

## 3. Implement Code Fixes & Verify
1. Apply all requested code changes cleanly on the PR branch.
2. Run all repository verification commands (lint, typecheck, tests, build).

## 4. Record PR-Gated Learned Rules
For each durable lesson (skip duplicates — `agentic memory add` checks similarity automatically):
```bash
agentic memory add \
  --title "Short descriptive title" \
  --category "style|architecture|testing|security|git-pr|performance|domain" \
  --scope "src/**/*" \
  --tags "typescript,api" \
  --rule "Clear imperative rule stating what to do or avoid." \
  --rationale "Brief reason from the reviewer." \
  --source-pr "#<PR_NUMBER>" \
  --source-url "<COMMENT_URL>"
```
If a review comment corrects or supersedes an existing rule, update or deprecate the old rule instead of creating a conflicting one:
```bash
agentic memory deprecate <RULE_ID> --reason "Superseded by PR #<PR_NUMBER>"
```

## 5. Sync Across All Agent Runtimes
Recompile `.agentic/memory/LEARNED_RULES.md` and update managed blocks in `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, `.codex/`, and OpenClaw/Hermes files:
```bash
agentic sync
```

## 6. Commit, Push & Post PR-Gated Summary
1. Commit both the **code fixes** and the **proposed memory/rule updates** onto the same PR branch so the user can inspect and approve exactly what you learned in the PR diff.
2. Push to the PR branch:
   ```bash
   git push
   ```
3. Generate and post a clear summary comment on the PR:
   ```bash
   agentic pr record-fix <PR_NUMBER> --fixed "Fixed item 1" --fixed "Fixed item 2" --verify "npm test"
   ```
   Post the generated markdown to the PR via `gh pr comment <PR_NUMBER> --body-file ...` (or return it to the user if operating offline).

## 7. Optional Global Promotion Prompt
If any newly learned rule is a universal personal preference across all repositories, ask the user (or note in the PR comment):
> Want me to promote `LR-xxx` to your global memory (`agentic memory promote LR-xxx`) once merged?
