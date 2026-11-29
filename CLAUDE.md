# Agentic Setup — Claude Code Instructions

<!-- AGENTIC:BEGIN CLAUDE-SYNC -->
@AGENTS.md

## Claude Code Quick Reference
- Canonical rules, stack packs, and PR-gated learned rules live in `AGENTS.md` (imported above) and `.agentic/memory/rules.json`.
- Skills are available in `.claude/skills/` (`setup-project`, `agent-driven-dev`, `task-to-pr`, `pre-commit-review`, `pr-review-learn`, `security-audit`, `memory-curator`).
- When addressing PR review feedback, commit both code fixes and `.agentic/memory/` updates (after running `agentic sync`) on the same PR branch.

## Learned Rules (From Past PR Reviews)

_Auto-generated from `.agentic/memory/rules.json` and global memory. Cite rule IDs (e.g., `LR-001`, `GR-001`) in PR descriptions when applied._

### GIT-PR
- **GR-001 — Always ship work on a feature branch via Pull Request**: Never commit directly to main/master; create an `agent/<slug>` branch, verify tests/linters pass, and open a GitHub PR with `gh pr create`. Why: Every change must go through human PR review so quality stays high and feedback feeds the learning loop. _(source: starter)_
- **GR-002 — Include PR-gated memory updates when fixing review comments**: When fixing PR review comments that reflect a reusable preference, convention, or bug pattern, add the distilled rule to `.agentic/memory/rules.json`, run `agentic sync`, and commit it on the same PR branch. Why: Keeping memory updates inside the PR lets the reviewer approve or refine what the agent remembers before merging. _(source: starter)_
- **GR-004 — Run pre-commit code review for standards and findings before committing or creating a PR**: Before committing code or opening a PR, run `agentic review` and audit the full `git diff` (via `pr-reviewer-learner`) against coding standards, security checks, edge cases, and all applicable Learned Rules; fix every blocker and valid finding and re-run tests before committing. Why: Catches standards violations, security leaks, and logic bugs before human review so PRs arrive clean and review cycles stay focused on high-level design. _(source: starter)_

### TESTING
- **GR-003 — Add regression tests for every bugfix**: Whenever fixing a bug or addressing a review comment about an edge case, add or update an automated test that fails before the fix and passes after. Why: Prevents resolved bugs and review findings from reappearing in future PRs. _(source: starter)_
<!-- AGENTIC:END CLAUDE-SYNC -->
