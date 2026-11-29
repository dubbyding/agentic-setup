---
name: agent-driven-dev
description: >-
  Use this skill for Agent-Driven Development (ADD) on non-trivial coding tasks,
  multi-file features, bugfixes, refactors, or multi-repo changes. Delegates
  each phase to a dedicated specialist agent backed by the right model tier
  connected in your active harness (Antigravity, Claude Code, Codex, OpenClaw,
  or Hermes).
---

# Agent-Driven Development (ADD) Orchestration

Instead of having a single monolithic agent do research, architecture, coding, UI, testing, and PR review in one crowded context, delegate each stage to its specialist agent from `.agents/agents/roster.json` (Antigravity), `.claude/agents/*.md` (Claude Code), `.codex/config.toml` profiles (Codex), `.agentic/agents/openclaw-agents.json` (OpenClaw), or `.agentic/agents/hermes-agents.yaml` (Hermes).

## Standard Specialist Pipeline

| Stage | Specialist Agent | Default Tier | Responsibility |
| :---: | :--- | :--- | :--- |
| 1 | `codebase-scout` | `fast-research` | Read `.agentic/context/CODEBASE_SUMMARY.md`, query `.agentic/memory/rules.json`, map impacted files & tests (read-only). |
| 2 | `architect-planner` | `reasoning-heavy` | Turn scout brief + Learned Rules into a concrete file-by-file plan & TDD checklist (read-only). |
| 3a | `implementer` | `coding-primary` | Implement backend/API/CLI/library changes on `agent/<slug>` branch. |
| 3b | `ui-specialist` | `coding-primary` | Implement frontend/UI/design-system work (with `ui-ux-pro-max` when enabled). Run in parallel with `implementer` when interfaces are agreed! |
| 4 | `verifier-tester` | `fast-worker` | Run lint, typecheck, tests, build; add regression tests (`GR-003`) for bugfixes/edge cases. |
| 5 (on-demand) | `security-auditor` | `reasoning-heavy` | **Security Audit** (read-only): invoke when asked for a security audit or on auth/payments/API/release changes (`security-audit` skill + OpenAudit/Semgrep/Trivy/Trail of Bits). |
| 6 | `pr-reviewer-learner` | `reasoning-heavy` | **Pre-Commit Gate**: run `agentic review` and audit full `git diff` for standards, security, edge cases & Learned Rules before committing; loop findings back to `implementer`/`verifier-tester` until clean. On human PR reviews, run `pr-review-learn`. |

*(For trivial 1–2 line edits, you may skip formal subagent fan-out and run `task-to-pr` directly.)*

## How Each Harness Executes Specialist Agents

### Antigravity
1. Inspect `.agents/agents/roster.json` for exact `model` (`pro`, `inherit`, `flash`, `flash_lite`), `enableWriteTools`, and `systemPrompt`.
2. Call `define_subagent` once per needed role, then `invoke_subagent` passing the role's configured `Model` (and `Workspace: "share"` if two write agents run in parallel!).
3. For browser/UI checks, pair `ui-specialist` with Antigravity's built-in `browser` subagent (`Model: "flash"`).

### Claude Code
- Subagents are pre-generated in `.claude/agents/<agent-id>.md` with their resolved `model` (`opus`, `sonnet`, `haiku`) and restricted `tools`.
- Delegate directly via Claude Code's subagent/Agent tool by agent name (e.g., `codebase-scout`, `architect-planner`, `implementer`, `verifier-tester`, `pr-reviewer-learner`).

### OpenAI Codex CLI
- Profiles are pre-generated in `.codex/config.toml` under `[profiles.<agent-id>]` with tailored `model_reasoning_effort` and `sandbox_mode` (`read-only` vs `workspace-write`).
- Run a specialist phase via:
  ```bash
  codex --profile architect-planner "<prompt>"
  codex --profile implementer "<prompt>"
  codex --profile verifier-tester "<prompt>"
  ```

### OpenClaw & Hermes Agent
- Use `.agentic/agents/openclaw-agents.json` or `.agentic/agents/hermes-agents.yaml` to route each stage to the connected provider/model alias configured for that tier.

## Customizing Connected Harness Models
Inspect or pin any role to any model connected in your active harness:
```bash
agentic agents list
agentic agents set-model architect-planner --harness claude --model opus
agentic agents set-model implementer --harness codex --model gpt-5.3-codex --reasoning-effort medium
agentic agents set-model codebase-scout --harness antigravity --model flash
agentic agents set-model pr-reviewer-learner --harness openclaw --model your-connected-model-id
```
`set-model` automatically re-syncs all harness configs and updates the roster table in `AGENTS.md`.
