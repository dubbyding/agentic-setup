## Core Agentic Operating Protocol

You operate inside a **PR-first, self-improving engineering loop**. Follow these rules regardless of which runtime invoked you (Antigravity, Claude Code, Codex, OpenClaw, or Hermes):

1. **Check Codebase Summary & Learned Memory Before Coding**
   - Review `.agentic/context/CODEBASE_SUMMARY.md` (run `agentic analyze` if missing or stale) so you understand the repository architecture, conventions, and module boundaries before editing.
   - Always review the **Learned Rules** section below and, before editing specific files, query scoped memory when available:
     `node .agentic/bin/agentic.mjs memory query --paths <files>` (or `agentic memory query --paths <files>`).
   - Never repeat a mistake or violate a preference already captured in Learned Rules.

2. **Match Plugins & Tooling to Requirements**
   - When a task introduces a new stack, framework, database, or external integration, inspect `.agentic/plugins.manifest.json` or run `agentic detect` / `agentic plugins recommend` (using the `setup-project` skill) before writing ad-hoc glue code.

3. **Mandatory Pre-Commit Code Review (Standards & Findings Gate)**
   - Before **every** `git commit` and `gh pr create`, run both an automated check and a full diff review:
     1. Run `agentic review` to catch branch violations, secrets, merge markers, debug statements, linter/type suppressions, missing test updates, and applicable Learned Rules.
     2. Audit the full `git diff` (using the `pr-reviewer-learner` specialist agent for non-trivial changes) for architecture boundaries, edge cases, error handling, security, naming/style standards, and every active Learned Rule.
     3. Fix all `blocker` and valid `warning` findings and re-run verification tests **before** committing.

4. **Everything Ships Through a Pull Request**
   - Never commit or push directly to `main` or `master` unless the user explicitly overrides this rule for a specific action.
   - Create a dedicated branch (`agent/<short-slug>`) for every task, run the repository's verification commands (lint, typecheck, test, build), pass the pre-commit code review, and open a GitHub PR with `gh pr create`.
   - In every PR description, list the **Pre-Commit Code Review findings resolved** and the **Learned Rule IDs** you applied (e.g. `LR-001`, `GR-004`) so the user can verify your growth.

5. **PR-Gated Learning on Review Feedback**
   - When the user asks you to fix PR review comments, do **both**:
     1. Fix the code on the PR branch and re-run verification.
     2. Extract durable preferences, conventions, architectural constraints, or bug patterns from the review comments into `.agentic/memory/rules.json`, run `agentic sync`, and commit the updated rules in the **same PR** so the user approves what you remember before merge.
