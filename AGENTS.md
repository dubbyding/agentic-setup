# Agentic Setup — Agent Instructions

Project-specific notes can be added outside the `AGENTIC:BEGIN` / `AGENTIC:END` markers; they will never be overwritten by `agentic sync`.

<!-- AGENTIC:BEGIN CORE-AND-MEMORY -->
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

## PR-Gated Learning Loop Standards

### What Counts as a Durable Learned Rule?
Extract a rule into `.agentic/memory/rules.json` when a PR review comment reveals:
- **Code style / naming preference** (e.g., early returns, naming conventions, file layout)
- **Architectural boundary** (e.g., validation belongs at API edges, avoid circular imports)
- **Testing expectation** (e.g., every bugfix requires a regression test, mock boundaries)
- **Security / safety constraint** (e.g., parameterized queries, secret handling, migration rollback notes)
- **Domain or business logic invariant** (e.g., currency stored in integer cents, UTC timestamps)

### What NOT to Save as a Permanent Rule
- One-off typos, temporary TODOs, or instructions that only apply to a single deleted line.
- Rules that duplicate an existing rule — instead reinforce or refine the existing rule.

### Rule Quality Checklist
Every rule added via `agentic memory add` should be:
- **Actionable & imperative** (1-2 clear sentences stating what to do or avoid)
- **Scoped accurately** (`--scope "src/api/**"` for local concerns, `**/*` for repo-wide concerns)
- **Traceable** (`--source-pr "#123"` and `--source-url` pointing to the review comment)
- **Concise** so `AGENTS.md` / `CLAUDE.md` stay well within context budgets (under 24 KB total)

### Promoting Universal Preferences to Global Memory
If a learned rule applies to **all** of the user's projects (not just this repo), suggest promoting it after PR merge:
`agentic memory promote <LR-ID>`

## Project Stack & Active Capability Packs

- **Detected Stacks**: javascript, typescript
- **Frameworks**: none detected
- **Enabled Packs**: `core-github-loop`, `superpowers`, `typescript-node`
- **Verification Commands** (run before opening/updating PRs):
  - `npm run typecheck`
  - `npm test`
  - `npm run build`

### Active Stack Rules
- _(superpowers)_ For non-trivial tasks, plan before editing, prefer TDD (write failing test first), and systematically verify root causes when debugging.
- _(typescript-node)_ Run the project's lint, typecheck, and test scripts before opening or updating any PR.
- _(typescript-node)_ Avoid introducing `any` types or disabling linter rules without an explicit rationale in the PR description.

## Agent-Driven Development (Specialist Roster)

_Each role owns a dedicated phase and routes to the model tier connected in your active harness. Customize models via `agentic agents set-model <agent-id> --harness <name> --model <model>`._

| Agent | Task Scope | Write | Antigravity | Claude | Codex | OpenClaw / Hermes |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `codebase-scout` | Codebase Scout & Memory Lookup | No | `flash` | `haiku` | `inherit (low)` | `fast-default` / `fast` |
| `architect-planner` | Architect & Implementation Planner | No | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |
| `implementer` | Core Software Implementer | Yes | `inherit` | `sonnet` | `inherit (medium)` | `primary-coding` / `coding` |
| `ui-specialist` | Frontend & UI/UX Specialist | Yes | `inherit` | `sonnet` | `inherit (medium)` | `primary-coding` / `coding` |
| `verifier-tester` | Verification, QA & Regression Tester | Yes | `flash` | `sonnet` | `inherit (low)` | `fast-default` / `fast` |
| `pr-reviewer-learner` | Pre-PR Reviewer & Learning Loop Curator | Yes | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |
| `security-auditor` | Security Auditor & Vulnerability Reviewer | No | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |

## Codebase Map & Summary

_Full file-by-file inventory: `.agentic/context/CODEBASE_SUMMARY.md` (39 files, 7330 lines, 1 test files)._
- **Languages**: typescript (17), json (10), javascript (5), yaml (4), toml (1), powershell (1)
- **Conventions**: TypeScript compiler config present; Module style: ES Modules (`import`/`export`); Test layout: *.test.* (1 test file(s))
- **Key Directories**:
  - `src/lib/`: 14 files (typescript)
  - `core/hooks/`: 4 files (javascript)
  - `/`: 4 files (json, powershell, shell)
  - `adapters/claude/`: 2 files (json)
  - `adapters/hermes/`: 2 files (yaml)
  - `bin/`: 2 files (javascript, typescript)
  - `core/agents/`: 2 files (json)
  - `.github/workflows/`: 1 files (yaml)
  - `adapters/antigravity/`: 1 files (json)
  - `adapters/codex/`: 1 files (toml)

## Learned Rules (From Past PR Reviews)

_Auto-generated from `.agentic/memory/rules.json` and global memory. Cite rule IDs (e.g., `LR-001`, `GR-001`) in PR descriptions when applied._

### GIT-PR
- **GR-001 — Always ship work on a feature branch via Pull Request**: Never commit directly to main/master; create an `agent/<slug>` branch, verify tests/linters pass, and open a GitHub PR with `gh pr create`. Why: Every change must go through human PR review so quality stays high and feedback feeds the learning loop. _(source: starter)_
- **GR-002 — Include PR-gated memory updates when fixing review comments**: When fixing PR review comments that reflect a reusable preference, convention, or bug pattern, add the distilled rule to `.agentic/memory/rules.json`, run `agentic sync`, and commit it on the same PR branch. Why: Keeping memory updates inside the PR lets the reviewer approve or refine what the agent remembers before merging. _(source: starter)_
- **GR-004 — Run pre-commit code review for standards and findings before committing or creating a PR**: Before committing code or opening a PR, run `agentic review` and audit the full `git diff` (via `pr-reviewer-learner`) against coding standards, security checks, edge cases, and all applicable Learned Rules; fix every blocker and valid finding and re-run tests before committing. Why: Catches standards violations, security leaks, and logic bugs before human review so PRs arrive clean and review cycles stay focused on high-level design. _(source: starter)_

### TESTING
- **GR-003 — Add regression tests for every bugfix**: Whenever fixing a bug or addressing a review comment about an edge case, add or update an automated test that fails before the fix and passes after. Why: Prevents resolved bugs and review findings from reappearing in future PRs. _(source: starter)_
<!-- AGENTIC:END CORE-AND-MEMORY -->
