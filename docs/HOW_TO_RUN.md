# How to Run Agentic Setup — Complete Day-1 to Day-N Playbook

This guide explains **exactly what commands and prompts to run** across **Antigravity**, **Claude Code**, **OpenAI Codex CLI**, **OpenClaw**, and **Hermes Agent**.

---

## Understanding the Two Halves: CLI vs. AI Harness

1. **The `agentic` CLI (No AI / No Extra API Key)** handles fast, deterministic local work:
   - Scanning every code file (`agentic analyze`)
   - Fetching past GitHub PR review comments (`agentic pr harvest` / `agentic pr fetch`)
   - Detecting stacks & generating plugin discovery plans (`agentic detect` / `agentic plugins discover`)
   - Running automated pre-commit standards/security checks (`agentic review`)
   - Compiling rules, skills, hooks, and specialist agents for all 5 harnesses (`agentic sync`)
2. **Your AI Harness (Antigravity, Claude Code, Codex, OpenClaw, or Hermes)** handles the intelligence:
   - Reading the codebase summary & writing architecture notes
   - Turning raw PR review comments into sharp, durable learned rules
   - Planning, coding, testing, auditing diffs, and fixing PR feedback

Because all 5 harnesses share the exact same `.agentic/memory/rules.json`, `AGENTS.md`, and `CLAUDE.md`, anything one harness learns is automatically remembered by all the others.

---

## One-Time Machine Setup

### 1. Install `agentic` Globally
**macOS / Linux / WSL / Git Bash:**
```bash
curl -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.sh | bash
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.ps1 | iex
```

### 2. Authenticate GitHub CLI (`gh`)
Required so agents can create PRs, fetch PR review comments, and harvest past PR history:
```bash
gh auth login
agentic doctor
```

---

## Day 1: Onboarding a New Project (Single Repo OR Multi-Repo Workspace)

### Option A — Interactive (Recommended: Antigravity, Claude Code, or Codex)
Open your project folder (or a parent folder containing multiple repos like `frontend/`, `backend/`, `infra/`) in **Antigravity**, **Claude Code**, or **Codex**, and send this prompt:

> **Prompt:**
> `Use the setup-project skill to onboard this project: run agentic init, inspect the full codebase summary and key files, learn durable rules from past PRs in PR_HISTORY_REVIEW.md, search for ideal extra plugins/MCPs for this stack, sync everything, pass pre-commit-review, and open an initial setup PR.`

What happens step by step:
1. Agent runs `agentic init . --pr-limit 30` (auto-detects single-folder vs. multi-repo, builds `.agentic/context/CODEBASE_SUMMARY.md`, pulls past PR comments into `.agentic/memory/PR_HISTORY_REVIEW.md`, and writes `.agentic/context/plugin-discovery.json`).
2. Agent reads `CODEBASE_SUMMARY.md` and key modules, then adds concise architectural notes to `AGENTS.md` (outside the managed `AGENTIC:BEGIN/END` markers).
3. Agent reviews every past PR comment in `PR_HISTORY_REVIEW.md` and distills durable preferences via `agentic memory add --source-pr "#<N>"` (or `--workspace` for cross-repo rules).
4. Agent searches for extra ideal plugins/MCPs (using `search_marketplace` in Antigravity or marketplace/MCP search in Claude/Codex) and installs enabled external packs (`superpowers`, `ui-ux-pro-max` for UI repos, `caveman` for large/multi-repo workspaces).
5. Agent runs `agentic sync .` -> `agentic review .` -> opens the Initial Setup PR (`agent/init-agentic-setup`) for your approval.

### Option B — CLI First, Then AI
If you want to inspect the mechanical scan before calling any AI:
```bash
agentic init /path/to/your-project --pr-limit 30
agentic plugins discover /path/to/your-project
agentic plugins install --enabled /path/to/your-project --dry-run
```
Then open the repo in your harness and say:
> `Read .agentic/context/CODEBASE_SUMMARY.md and .agentic/memory/PR_HISTORY_REVIEW.md, distill durable rules into memory, sync, and open the setup PR.`

### Option C — Headless CLI One-Liner (No Chat Window)
Using your existing Claude Code, Codex, or Antigravity CLI:
```bash
# Claude Code
claude -p "Use the setup-project skill to onboard this repo, learn from past PRs, and open the initial setup PR."

# OpenAI Codex CLI
codex exec "Use the setup-project skill to onboard this repo, learn from past PRs, and open the initial setup PR."

# Antigravity CLI
agy -p "Use the setup-project skill to onboard this repo, learn from past PRs, and open the initial setup PR."
```

---

## Day 2+: Doing Coding Tasks (Agent-Driven Development -> Pre-Commit Review -> PR)

Open your repo in **Antigravity**, **Claude Code**, or **Codex** and prompt naturally, referencing `agent-driven-dev` (for non-trivial tasks) or `task-to-pr` (for small tasks):

> **Prompt (Feature / Refactor / Multi-File Task):**
> `Use agent-driven-dev and task-to-pr to implement <your task>. Make sure pre-commit-review passes before committing and opening the PR.`

What happens automatically:
1. **`codebase-scout`** (fast model) reads `CODEBASE_SUMMARY.md`, queries scoped learned rules (`agentic memory query --paths ...`), and maps impacted files.
2. **`architect-planner`** (reasoning model) writes a file-by-file plan & TDD checklist honoring all learned rules.
3. **`implementer`** / **`ui-specialist`** (coding model) implements on branch `agent/<short-slug>`.
4. **`verifier-tester`** (fast model) runs lint, typecheck, build, and writes/runs tests (`GR-003`).
5. **`pr-reviewer-learner`** (reasoning model) runs **`pre-commit-review`**: executes `agentic review .`, audits the full diff across 7 standards (Blocker/Major/Minor), fixes every Blocker/Major finding, and re-runs tests.
   - *Enforcement*: Antigravity and Claude Code `PreToolUse` hooks **block** `git commit` and `gh pr create` until `.agentic/context/last-review.json` is fresh and passes with `0` blockers.
6. Agent pushes the branch and opens a GitHub PR citing the applied Learned Rule IDs (`GR-001`, `GR-004`, `LR-xxx`) and resolved pre-commit findings.

### Running Individual Specialist Profiles in Codex CLI
```bash
codex --profile codebase-scout "Map all auth middleware files and applicable learned rules."
codex --profile architect-planner "Design the OAuth refresh token rotation plan."
codex --profile implementer "Implement the approved plan on branch agent/oauth-refresh."
codex --profile verifier-tester "Run all tests and add regression tests for expired refresh tokens."
codex --profile security-auditor "Run an OWASP and secrets security audit on the auth module."
codex --profile pr-reviewer-learner "Run pre-commit-review on the current diff."
```

---

## Running an On-Demand Security Audit (Open-Source MCPs + `security-auditor`)

Whenever you want a deep security audit on any project initialized with `agentic` (especially auth, payments, APIs, or pre-release):

> **Prompt:**
> `Use the security-audit skill and security-auditor agent to run a full OWASP, secrets, dependency CVE, and IaC security audit on this repository.`

To wire open-source security scanners/MCPs into that project:
```bash
agentic plugins enable openaudit-security-mcp    # Semgrep + Trivy + Gitleaks MCP
agentic plugins enable semgrep-security-mcp      # Official Semgrep SAST MCP
agentic plugins enable trailofbits-security      # Trail of Bits audit skills
agentic plugins install trailofbits-security
```
*(Set `"enableOptionalMcp": true` in `.agentic/plugins.manifest.json` and run `agentic sync` to emit the MCP configs for Antigravity & Claude Code.)*

---

## Handling Your PR Review Comments (The Learning Loop)

After you review the PR on GitHub and leave inline comments or click **Request Changes**:

### Interactive Trigger (Antigravity / Claude Code / Codex)
> **Prompt:**
> `Use pr-review-learn to fix PR #12 and propose learned rules from my review comments.`

What happens automatically:
1. Agent checks out PR #12 and runs `agentic pr fetch 12` to read every inline comment, diff hunk, and review summary.
2. Fixes all requested code changes and adds regression tests (`GR-003`).
3. Distills every durable preference/pattern into `.agentic/memory/rules.json` via `agentic memory add --source-pr "#12"`.
4. Runs `agentic sync .` so `AGENTS.md` and `CLAUDE.md` include the new rules.
5. Runs `agentic review .` (`pre-commit-review`), commits **both the code fixes and the proposed memory updates** on PR #12, pushes, and comments a summary (`agentic pr record-fix 12`) listing the proposed learned rules.
6. You review both the code fix and the proposed rules right inside the PR diff—edit or remove any rule you don't want, then merge!

### Promoting a Rule Globally Across All Projects
If a rule you approved in one project (`LR-004`) should apply to **every** repo you work on:
```bash
agentic memory promote LR-004
agentic install-global
```

---

## Autonomous Mode (OpenClaw, Hermes & GitHub Actions)

To have PR review fixes & learning happen **automatically** whenever you Request Changes or comment `/agent fix` on GitHub:

1. **GitHub Actions Webhook**: Every initialized repo includes `.github/workflows/agentic-pr-loop.yml` (restricted to `OWNER`, `MEMBER`, and `COLLABORATOR` reviewers). Add two GitHub repository secrets:
   - `AGENTIC_RUNNER_WEBHOOK_URL` — your OpenClaw or Hermes webhook endpoint
   - `AGENTIC_RUNNER_WEBHOOK_TOKEN` — bearer token for your runner
2. **OpenClaw Autonomous Watcher**: See [adapters/openclaw/README.md](../adapters/openclaw/README.md) and `adapters/openclaw/pr-watcher.prompt.md` (heartbeat every 15 minutes or webhook-driven).
3. **Hermes Agent Autonomous Cron**: See [adapters/hermes/README.md](../adapters/hermes/README.md) and `adapters/hermes/cron-jobs.yaml` (PR review watcher + weekly `memory-curator` housekeeping PR).

---

## Periodic Maintenance (Memory Curation & Model Pinning)

- **Curate memory** when `agentic doctor` warns `AGENTS.md` is nearing 20 KB:
  > `Use the memory-curator skill to audit, deduplicate, and consolidate learned rules, then open a housekeeping PR.`
- **Customize specialist models** for any connected model in your active harness:
  ```bash
  agentic agents list
  agentic agents set-model architect-planner --harness claude --model opus
  agentic agents set-model implementer --harness codex --model gpt-5.3-codex --reasoning-effort medium
  ```
- **Keep your global installation up to date**: Re-run the one-line `curl` / `irm` installer anytime (`git pull --ff-only` + `install-global`).
