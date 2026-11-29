# Agentic Setup — Cross-Agent Coding, Setup & PR-Gated Learning Loop

A zero-dependency, polyglot **central agentic toolkit and bootstrapper CLI** that gives **Antigravity**, **Claude Code**, **OpenAI Codex CLI**, **OpenClaw**, and **Hermes Agent** one unified, self-improving software engineering workflow.

Every task ships through a **GitHub Pull Request** after passing an enforced **Pre-Commit Code Review Gate**. Every review comment you leave teaches the agents durable rules that are **proposed inside the same PR diff (PR-gated memory)** so you approve what they remember—and every future task across every harness automatically applies those lessons.

---

## Table of Contents

1. [How the Full System Works](#how-the-full-system-works)
2. [How to Run It — Day-1 to Day-N Playbook](./docs/HOW_TO_RUN.md)
3. [Prerequisites & Quick Start](#prerequisites--quick-start)
4. [How Project Setup Works (Single-Folder & Multi-Repo)](#how-project-setup-works-single-folder--multi-repo)
5. [How the PR-Gated Learning Loop & 3-Tier Memory Work](#how-the-pr-gated-learning-loop--3-tier-memory-work)
6. [How Agent-Driven Development (ADD) & Harness Model Routing Work](#how-agent-driven-development-add--harness-model-routing-work)
7. [How the Mandatory Pre-Commit Code Review Gate Works](#how-the-mandatory-pre-commit-code-review-gate-works)
8. [Conditional Plugins, External Skills & Code-Graph MCPs](#conditional-plugins-external-skills--code-graph-mcps)
9. [How Each Harness Connects (Antigravity, Claude, Codex, OpenClaw, Hermes)](#how-each-harness-connects-antigravity-claude-codex-openclaw-hermes)
10. [Complete CLI Reference](#complete-cli-reference)
11. [Repository Layout](#repository-layout)

---

## How the Full System Works

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ PHASE 1: INITIAL PROJECT SETUP (`agentic init` + `setup-project` skill)      │
│  1. Auto-detect Single-Folder Repo vs. Multi-Repo Workspace                  │
│  2. Scan EVERY source file -> `.agentic/context/CODEBASE_SUMMARY.md`         │
│  3. Harvest historical GitHub PRs -> `.agentic/memory/PR_HISTORY_REVIEW.md`  │
│  4. Auto-match stack packs & dynamically discover ideal plugins/MCPs         │
│  5. Compile specialist agents, skills, hooks & rules for all 5 harnesses     │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ PHASE 2: AGENT-DRIVEN DEVELOPMENT (`agent-driven-dev` + `task-to-pr`)        │
│  codebase-scout (fast)  ─► reads CODEBASE_SUMMARY.md + queries scoped rules  │
│  architect-planner (pro)─► designs file-by-file plan + TDD checklist         │
│  implementer / ui-spec  ─► codes on `agent/<slug>` branch honoring all rules │
│  verifier-tester (fast) ─► runs lint/typecheck/tests + regression tests      │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ PHASE 3: MANDATORY PRE-COMMIT CODE REVIEW GATE (`pre-commit-review`)         │
│  1. `agentic review .` checks branch, secrets, standards, tests & rules      │
│  2. `pr-reviewer-learner` audits full diff across 7 standards (Blocker/Major)│
│  3. Fixes every finding + re-runs tests until `last-review.json` = PASS      │
│  4. Antigravity & Claude `PreToolUse` hooks BLOCK `git commit` /             │
│     `gh pr create` until a fresh passing review record exists                │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ PHASE 4: HUMAN PR REVIEW & PR-GATED LEARNING (`pr-review-learn`)             │
│  1. You review PR on GitHub (inline comments or Request Changes)             │
│  2. You tell any agent (or OpenClaw/Hermes watches automatically):           │
│     "Fix PR #12"                                                             │
│  3. `agentic pr fetch 12` pulls all comments & diff hunks                    │
│  4. Agent fixes code, distills durable rules via `agentic memory add`,       │
│     runs `agentic sync`, and commits BOTH fixes + proposed rules to PR #12   │
│  5. You approve/edit the learned rules right in the PR diff & merge!         │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## Prerequisites & Quick Start

### Requirements
- **Node.js `>= 22.18`** (written in strict **TypeScript** using erasable syntax so Node runs `src/*.ts` natively with zero runtime dependencies and zero build step; `typescript` is only a devDependency for `npm run typecheck`).
- **Git** (`git`).
- **GitHub CLI (`gh`)** installed from https://cli.github.com/ and authenticated via `gh auth login` (required for `gh pr create`, `agentic pr fetch`, and `agentic pr harvest`).

### One-Line Install (`curl`)

#### macOS / Linux / WSL / Git Bash
```bash
curl -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.sh | bash
```

#### Windows (PowerShell / `curl.exe`)
```powershell
irm https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.ps1 | iex
```
Or using `curl.exe`:
```powershell
curl.exe -fsSL https://raw.githubusercontent.com/dubbyding/agentic-setup/main/install.ps1 | powershell -NoProfile -Command -
```

What the one-line installer does automatically:
1. Verifies `git` and `node >= 22.18` (for native TypeScript execution).
2. Clones (or updates via `git pull --ff-only`) this repository into `~/.agentic-setup`.
3. Installs an `agentic` CLI shim into `~/.local/bin` and **automatically adds it to your `PATH`** (updates `~/.zshrc`, `~/.bashrc`/`~/.bash_profile`, `~/.config/fish/config.fish`, or `~/.profile` on Unix; updates User `PATH` + current session on Windows).
4. Runs `agentic install-global` to wire global skills, specialist agents, hooks, and rules for **Antigravity**, **Claude Code**, **Codex CLI**, **OpenClaw**, and **Hermes**.
5. Runs `agentic doctor` to report environment health.

Optional installer environment variables:
- `AGENTIC_TARGETS="antigravity,claude,codex"` — install only selected harnesses.
- `AGENTIC_HOME=/custom/path` — custom install location (default `~/.agentic-setup`).
- `AGENTIC_SKIP_GLOBAL=1` — install the `agentic` CLI without touching global `~/.claude` / `~/.gemini` / `~/.codex` / `~/.hermes` configs.
- `AGENTIC_NO_MODIFY_PATH=1` — skip automatically modifying shell profile files / User `PATH`.

### Manual / Local Clone Setup

### Step 1: Link the CLI (Optional)
Run from the `Agentic Setup` directory:
```bash
npm link
```
Or invoke directly from anywhere without linking:
```bash
node "d:/personal-projects/Agentic Setup/bin/agentic.mjs" <command>
```

### Step 2: Check Your Machine (`doctor`)
```bash
agentic doctor
```
Verifies `node`, `git`, `gh`, GitHub auth, detected agent CLIs (`claude`, `codex`, `agy`, `openclaw`, `hermes`), `AGENTS.md` byte budget, and memory counts.

### Step 3: Install Global Configs Across All 5 Harnesses
Preview first with `--dry-run`, then install:
```bash
agentic install-global --dry-run
agentic install-global
```
You can also target specific harnesses:
```bash
agentic install-global --targets antigravity,claude,codex,openclaw,hermes
```

### Step 4: Bootstrap & Run Through Your AI Harness

> **Full Step-by-Step Prompts & Playbook:** See **[docs/HOW_TO_RUN.md](./docs/HOW_TO_RUN.md)** for exact copy-paste prompts across Antigravity, Claude Code, Codex, OpenClaw, and Hermes (interactive, headless CLI, and autonomous webhook/cron modes).

Quick cheat sheet once installed:
1. **Onboard a single repo or multi-repo workspace** (open the folder in Antigravity, Claude Code, Codex, OpenClaw, or Hermes):
   > `Use the setup-project skill to onboard this project, learn from past PRs, discover ideal plugins, and open the initial setup PR.`
2. **Implement a task with specialist agents + pre-commit review + PR**:
   > `Use agent-driven-dev and task-to-pr to build <feature/fix>. Pass pre-commit-review before committing and opening the PR.`
3. **Fix your GitHub PR review comments & learn from them**:
   > `Use pr-review-learn to fix PR #12 and propose learned rules from my review comments.`
4. **Or run the mechanical CLI setup step manually first**:
   ```bash
   agentic init /path/to/your-project-or-workspace
   ```

---

## How Project Setup Works (Single-Folder & Multi-Repo)

When you run `agentic init <dir>` (or activate the `setup-project` skill), the toolkit executes a 6-step onboarding pipeline:

### 1. Topology Auto-Detection (`src/lib/workspace.ts`)
- **Single-Folder / Single-Repo Mode**: Used automatically when `<dir>/.git` exists or `<dir>` contains no nested child `.git` repos.
- **Multi-Repo Workspace Mode**: Used automatically when `<dir>` does **not** have `.git` at root and contains 1 or more child repositories (scanned up to 2 levels deep, e.g. `frontend/`, `backend/`, `services/auth/`, `infra/`). You can also force explicit paths with `--multi-repo` or `--repos frontend,backend,infra`.

### 2. Full Codebase Inspection & Summary (`src/lib/analyze.ts`)
Before writing a single line of code, `agentic init` runs `agentic analyze` across **every source and config file** (skipping `node_modules`, `.git`, build outputs, lockfiles, `.venv`, etc.):
- Extracts languages, line counts, test coverage map, leading docstrings/comments, exported functions/classes/types/routes, and repository conventions (ESM vs CJS, test naming, ESLint/Prettier/Biome/Ruff/TSConfig).
- Writes:
  - `.agentic/context/CODEBASE_SUMMARY.md` (human- and agent-readable inventory of every directory and code file).
  - `.agentic/context/codebase-index.json` (machine-readable index).
- Embeds a compact **Codebase Map & Summary** digest inside `AGENTS.md` so every agent starts turn 1 oriented on the architecture.
- **In multi-repo mode**: Generates both **per-repo** `CODEBASE_SUMMARY.md` files AND an aggregated **root workspace** `.agentic/context/CODEBASE_SUMMARY.md` + root `AGENTS.md` workspace map linking every child repo.

### 3. Historical PR Review Harvest (`src/lib/pr.ts`)
So the agent does not repeat mistakes you already corrected in past PRs, `agentic init` automatically runs `agentic pr harvest` (configurable via `--pr-limit 30` or skipped with `--skip-prs`):
- Pulls past GitHub PRs (`--state all`), inline review comments (paginated safely with `--paginate --slurp`), and review summaries.
- Filters out noise (`LGTM`, `+1`, bot-only comments), classifies categories (`testing`, `security`, `architecture`, `style`, `performance`, `git-pr`), derives path globs, and writes:
  - `.agentic/memory/PR_HISTORY_REVIEW.md`
  - `.agentic/memory/pr-history-digest.json`
- During `setup-project`, the agent reads `PR_HISTORY_REVIEW.md`, distills recurring reviewer preferences via `agentic memory add --source-pr "#<N>"`, runs `agentic sync`, and includes those baseline rules in the initial setup PR for your approval.

### 4. Stack Detection & Dynamic Plugin Discovery (`src/lib/detect.ts`, `src/lib/plugins.ts`)
- Inspects `package.json`, `tsconfig.json`, `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml`, `Dockerfile`, `wrangler.toml`, `vercel.json`, `supabase/`, `terraform/`, `k8s/`, Tailwind, Playwright/Cypress, Prisma/Drizzle, Sentry, Stripe, and Auth libraries.
- Automatically enables only the matching capability packs per repo (for example, in a multi-repo workspace, `frontend/` gets `ui-ux-pro-max` + `frontend-browser-qa`, while `backend/` gets `python-engineering` + `containers-infra` — never bloating backend repos with UI packs!).
- Writes `.agentic/context/plugin-discovery.json` with tailored **dynamic marketplace & MCP search queries** so the agent actively searches for extra ideal plugins/MCPs for that exact repo during onboarding.

### 5. Non-Destructive Cross-Agent Sync (`src/lib/sync.ts`)
Writes all managed content inside `<!-- AGENTIC:BEGIN ... -->` / `<!-- AGENTIC:END ... -->` blocks (and `# AGENTIC:BEGIN PROFILES` in `.codex/config.toml`) so **your custom project notes outside the markers are never overwritten**.

### 6. Initial Setup PR
The `setup-project` skill opens a PR (`agent/init-agentic-setup`) containing `.agentic/context/CODEBASE_SUMMARY.md`, baseline `.agentic/memory/rules.json`, `.agentic/plugins.manifest.json`, and synced configs so you approve the summary, rules, and plugins before normal feature work begins.

---

## How the PR-Gated Learning Loop & 3-Tier Memory Work

Memory is stored as structured JSON (`rules.json`) + an append-only audit trail (`review-log.jsonl`) and compiled into Markdown (`LEARNED_RULES.md`, `AGENTS.md`, `CLAUDE.md`) automatically on `agentic sync`.

### 3-Tier Cascading Memory Hierarchy

| Tier | Rule ID Prefix | File Location | Scope |
| :--- | :---: | :--- | :--- |
| **Repo-Local Memory** | `LR-001`, `LR-002`... | `<repo>/.agentic/memory/rules.json` | Applies only to that specific repository |
| **Workspace Shared Memory** | `WR-001`, `WR-002`... | `<workspace>/.agentic/memory/rules.json` | Shared across all child repos in a multi-repo workspace (`--workspace`) |
| **Global Personal Memory** | `GR-001`, `GR-002`... | `<Agentic Setup>/memory/rules.json` | Inherited by **every** project you bootstrap (`--global` or `memory promote`) |

When working inside a child repo of a multi-repo workspace, `agentic sync` and `agentic memory query` automatically merge all three tiers (`Local -> Workspace -> Global`).

### Guardrails Built Into Memory (`src/lib/memory.ts`)
- **PR-Gated Approval**: During `pr-review-learn`, new rules are committed to the **same PR branch** as the code fixes, and listed in the PR reply comment (`agentic pr record-fix`). Nothing becomes permanent on `main` until you approve and merge the PR.
- **Duplicate Guard**: `agentic memory add` calculates token-overlap similarity against existing rules and blocks near-duplicates automatically unless `--force` is passed.
- **Scoped Queries**: Rules carry file-glob scopes (`--scope "src/api/**"`) and tags (`--tags "typescript,security"`). Agents query only relevant rules before editing via `agentic memory query --paths <files>`.
- **24 KB Context Budget Protection**: Antigravity enforces a 24,000-byte per-file rule cap (and Claude/Codex benefit from lean prompts). The compiler reserves space for core protocol + stack + agent roster + codebase map, keeps inline rules strictly under budget, and spills overflow rules into an on-demand ID index so nothing is silently truncated.
- **Global Promotion & Curation**: Promote a universal rule from a single repo to global memory with `agentic memory promote LR-001`, deprecate superseded rules with `agentic memory deprecate <ID> --reason "..."`, or run the `memory-curator` skill periodically to consolidate dense domains into on-demand topic skills.

---

## How Agent-Driven Development (ADD) & Harness Model Routing Work

Instead of one crowded conversation doing research, architecture, coding, UI, testing, security auditing, and review, the setup ships a **7-agent specialist roster** ([core/agents/roster.json](./core/agents/roster.json)) mapped to **4 abstract capability tiers** ([core/agents/harness-models.json](./core/agents/harness-models.json)):

| Agent | Task Scope | Write | Tier | Antigravity | Claude Code | Codex CLI | OpenClaw / Hermes |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `codebase-scout` | Codebase map, graph/LSP lookup & memory query | No | `fast-research` | `flash` | `haiku` | `inherit (low)` | `fast-default` / `fast` |
| `architect-planner` | Design, cross-repo specs & TDD planning | No | `reasoning-heavy` | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |
| `implementer` | Scoped backend/API/CLI/library coding | Yes | `coding-primary` | `inherit` | `sonnet` | `inherit (medium)` | `primary-coding` / `coding` |
| `ui-specialist` | Frontend UI/UX & accessibility (`ui-ux-pro-max`) | Yes | `coding-primary` | `inherit` | `sonnet` | `inherit (medium)` | `primary-coding` / `coding` |
| `verifier-tester` | Lint, typecheck, tests & regression tests (`GR-003`) | Yes | `fast-worker` | `flash` | `sonnet` | `inherit (low)` | `fast-default` / `fast` |
| `security-auditor` | On-demand OWASP/SAST/CVE/secrets audit (read-only) | No | `reasoning-heavy` | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |
| `pr-reviewer-learner` | Pre-commit review gate & PR-gated learning | Yes | `reasoning-heavy` | `pro` | `opus` | `inherit (high)` | `primary-reasoning` / `reasoning` |

### Native Per-Harness Output Generated on `agentic sync`
- **Claude Code**: `.claude/agents/<agent-id>.md` (auto-discovered native subagents with `model` & restricted `tools`, plus global `~/.claude/agents/` via `install-global`).
- **Antigravity**: `.agents/agents/roster.json` (`define_subagent` / `invoke_subagent` specs with `Model`, `EnableWriteTools`, `EnableMCPTools`) + `agent-driven-dev` skill.
- **OpenAI Codex CLI**: Managed `[profiles.<agent-id>]` sections in `.codex/config.toml` (`sandbox_mode = "read-only"` vs `"workspace-write"`, `model_reasoning_effort`, optional `model` pin — run via `codex --profile architect-planner "..."`).
- **OpenClaw & Hermes**: `.agentic/agents/openclaw-agents.json` and `.agentic/agents/hermes-agents.yaml`.

### Pinning Any Role to Any Connected Model in Your Harness
Customize any agent role for any harness (saved in `.agentic/agents.manifest.json` and immediately compiled across all configs):
```bash
agentic agents list
agentic agents models
agentic agents set-model architect-planner --harness codex --model gpt-5.3-codex --reasoning-effort high
agentic agents set-model implementer --harness claude --model sonnet
agentic agents set-model codebase-scout --harness antigravity --model flash
agentic agents set-model pr-reviewer-learner --harness openclaw --model anthropic/claude-opus-4
```

---

## How the Mandatory Pre-Commit Code Review Gate Works

Enforced by global rule **`GR-004`**, the **`pre-commit-review`** skill, `agentic review`, AND live **`PreToolUse` runtime hooks** so no agent can silently commit unreviewed code:

### Layer 1 — Automated Standards & Security Scan (`agentic review .`)
Checks the current git diff (or full codebase with `--all`) for:
- **Protected Branch Violation (`GR-001`)**: Blocker if on `main` or `master`.
- **Secrets & Credentials**: Blockers on `.env` files, private keys, GitHub tokens (`ghp_`, `github_pat_`), AWS keys (`AKIA...`), OpenAI/Anthropic keys, and hardcoded secret assignments.
- **Merge Markers & Debug Leftovers**: Blockers on `<<<<<<<` / `=======` / `>>>>>>>` and `debugger;`.
- **Code Standards**: Warnings on TypeScript `any` (`: any`, `as any`, `<any>`), linter/type suppressions (`eslint-disable`, `@ts-ignore`, `# noqa`), and silent empty `catch {}` blocks.
- **Regression Test Coverage (`GR-003`)**: Warning if production source files changed with zero test files updated.
- **Context Budget & Sync Freshness (`GR-002`)**: Checks `AGENTS.md` vs the 24 KB cap and flags if `.agentic/memory/rules.json` changed without re-running `agentic sync`.
- **Applicable Learned Rules**: Lists every `LR-xxx` / `WR-xxx` / `GR-xxx` rule matching the changed file paths.
- Writes `.agentic/context/last-review.json` and exits `1` if any blocker is present.

### Layer 2 — Deep 7-Standard Manual / Specialist Diff Audit (`pre-commit-review` skill)
The agent (or `pr-reviewer-learner`) inspects the full `git diff` across 7 explicit standards (Learned Rules, correctness/edge cases, security, architecture/scope, coding standards, tests, context sync), classifies every issue as **Blocker / Major / Minor / Nit** (`file:line`), fixes every Blocker & Major finding, re-runs tests, and re-runs `agentic review .`.

### Layer 3 — Hard Runtime `PreToolUse` Hook Enforcement
- **Antigravity** (`core/hooks/antigravity-pre-tool.mjs`): Intercepts `run_command` calls matching `git commit` or `gh pr create`:
  - Returns `decision: "deny"` if `.agentic/context/last-review.json` is missing or has blockers (`ok !== true`).
  - Returns `decision: "ask"` if the last review is stale (`> 30` minutes old) or on direct push to `main`/`master` or force-push.
  - Returns `decision: "allow"` once a fresh review passed with `0` blockers.
- **Claude Code** (`core/hooks/claude-pre-tool.mjs`, wired into `.claude/settings.json` under `PreToolUse` -> `Bash`):
  - Exits with code `2` (blocking the Bash tool call and feeding actionable stderr instructions back to Claude) if `git commit` or `gh pr create` is attempted without a fresh passing `last-review.json`, or if a direct push to `main`/`master` is attempted.

---

## Conditional Plugins, External Skills & Code-Graph MCPs

All packs live in [core/catalog/plugins.catalog.json](./core/catalog/plugins.catalog.json) and are enabled **strictly as needed** per repo so small projects stay fast and clean:

### 1. External Skill Packs (Installable via `agentic plugins install`)
| Pack ID | Source | Auto-Enabled When | What It Adds |
| :--- | :--- | :--- | :--- |
| `superpowers` | `obra/superpowers` | Always recommended | Structured brainstorming, planning, TDD, systematic debugging, and code review |
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | **Frontend/UI repos only** (React, Next, Vue, Svelte, Tailwind, HTML) | Design tokens, palettes, typography, layout intelligence & accessibility |
| `caveman` | `JuliusBrussee/caveman` | Multi-repo workspaces or large repos (`>= 50` files), or `--with-caveman` | Ultra-terse agent communication & compressed memory (~65% output token savings) |

Preview or install enabled external packs into `.agents/skills/` and `.claude/skills/`:
```bash
agentic plugins install --enabled . --dry-run
agentic plugins install --enabled .
```

### 2. Code-Graph & LSP MCPs (Tool-Call & Token Reducers)
Small repos (`< 50` files) rely on `CODEBASE_SUMMARY.md` with zero MCP schema overhead. For **large repos (`>= 50` files) and multi-repo workspaces**, choose from 3 built-in code-intelligence packs:
- **`codebase-memory-graph`** *(auto-recommended on multi-repo / large repos)* — Uses `codebase-memory-mcp` (zero-dependency static binary, Tree-sitter + Cypher graph, 158+ languages, **open-source / commercial-safe**).
- **`gitnexus-graph`** *(opt-in for personal/non-commercial repos)* — Uses `npx gitnexus analyze` + `gitnexus mcp` (`query`, `context`, `impact`, `trace`, `detect_changes`). *Note: PolyForm Noncommercial license; run `agentic sync` after `gitnexus analyze` so managed blocks stay intact.*
- **`serena-lsp`** *(opt-in)* — Uses `oraios/serena` live Language Server Protocol via `uvx` for compiler-accurate symbol references and surgical symbol-level editing.

### 3. Open-Source Security Audit MCPs & Skills (For User Projects)
Paired with the on-demand **`security-auditor`** specialist agent and **`security-audit`** skill so any user project can run local, open-source security audits:
- **`openaudit-security-mcp`** (`npx -y @openaudit/cli mcp`, auto-recommended for backend/auth/payments repos) — open-source multi-scanner MCP combining **Semgrep (SAST)** + **Trivy (CVE/IaC)** + **Gitleaks (secrets)**.
- **`semgrep-security-mcp`** (`uvx semgrep-mcp`) — official open-source Semgrep SAST MCP across 15+ languages.
- **`trailofbits-security`** (`trailofbits/skills`, auto-recommended for auth/payments repos) — open-source Trail of Bits security auditing skills (installable via `agentic plugins install trailofbits-security`).

### 4. Built-In Stack Packs & Optional MCP Servers
- **Stack Packs**: `core-github-loop`, `typescript-node` (optional `context7` MCP), `frontend-browser-qa` (optional `playwright` MCP), `python-engineering`, `database-safety`, `containers-infra`, `systems-go-rust`.
- **Optional MCPs** (`github`, `context7`, `playwright`, code-graph MCPs) stay off by default (`"enableOptionalMcp": false` in `.agentic/plugins.manifest.json`) so repos without tokens/binaries never fail; set `"enableOptionalMcp": true` or add servers under `"customMcpServers"` and run `agentic sync` to generate both Antigravity's `mcp_config.json` and Claude's `.mcp.json`.

---

## How Each Harness Connects (Antigravity, Claude, Codex, OpenClaw, Hermes)

### What `agentic install-global` Sets Up
- **Antigravity**: `~/.gemini/config/skills/` (all 7 skills) + `~/.gemini/config/plugins/agentic-loop/` (`plugin.json`, `hooks.json`, cross-platform Node hooks, `rules/AGENTS.md`).
- **Claude Code**: `~/.claude/skills/`, `~/.claude/agents/*.md` (all 7 specialist subagents), and managed block in `~/.claude/CLAUDE.md`.
- **OpenAI Codex CLI**: `~/.agents/skills/` and managed block in `~/.codex/AGENTS.md`.
- **OpenClaw**: `~/.agents/skills/` and `~/.openclaw/agentic-loop/` (`openclaw.agentic.json`, `pr-watcher.prompt.md`, README).
- **Hermes Agent**: `~/.hermes/skills/` and `~/.hermes/agentic-loop/` (`config.snippet.yaml`, `cron-jobs.yaml`, README).

### What `agentic init <dir>` / `agentic sync <dir>` Sets Up Per Repo
- `AGENTS.md` — Read natively by Antigravity, Codex, OpenClaw, and Hermes (contains protocol, stack packs, specialist agent table, codebase/workspace map, and compiled learned rules).
- `CLAUDE.md`, `.claude/skills/`, `.claude/agents/`, `.claude/settings.json` (`SessionStart` + `PreToolUse` review gate), `.claude-plugin/plugin.json`, optional `.mcp.json` — Native Claude Code setup.
- `.agents/skills/`, `.agents/agents/roster.json`, `.agents/plugins/agentic-loop/` (`plugin.json`, `hooks.json`, Node hooks, optional `mcp_config.json`) — Native Antigravity + OpenClaw setup.
- `.codex/config.toml` — Native Codex CLI setup with managed `[profiles.<agent-id>]` blocks.
- `.github/pull_request_template.md` & `.github/workflows/agentic-pr-loop.yml` — GitHub PR template (with Pre-Commit Review & Learned Rules checklists) + GitHub Actions workflow that triggers on `changes_requested` or `/agent fix` comments from `OWNER`/`MEMBER`/`COLLABORATOR` reviewers and optionally dispatches a JSON webhook to OpenClaw or Hermes (`AGENTIC_RUNNER_WEBHOOK_URL` + `AGENTIC_RUNNER_WEBHOOK_TOKEN` secrets).

### Canonical Skills Included (Synced to All 5 Harnesses)
1. **`setup-project`** (`core/skills/setup-project/SKILL.md`): Single/multi-repo onboarding, full codebase audit, historical PR harvest, live dynamic plugin/MCP discovery, and initial setup PR.
2. **`agent-driven-dev`** (`core/skills/agent-driven-dev/SKILL.md`): 7-agent specialist pipeline routed to connected harness models.
3. **`task-to-pr`** (`core/skills/task-to-pr/SKILL.md`): End-to-end feature/bugfix delivery -> verification -> `pre-commit-review` -> GitHub PR.
4. **`pre-commit-review`** (`core/skills/pre-commit-review/SKILL.md`): Mandatory 7-standard diff audit & Blocker/Major/Minor findings gate before commit and PR.
5. **`security-audit`** (`core/skills/security-audit/SKILL.md`): On-demand OWASP/SAST/CVE/secrets/IaC audit using `security-auditor` and open-source security MCPs/skills (OpenAudit, Semgrep, Trivy, Gitleaks, Trail of Bits).
6. **`pr-review-learn`** (`core/skills/pr-review-learn/SKILL.md`): Fetch PR review comments -> fix code -> propose durable learned rules in the same PR -> sync & comment summary.
7. **`memory-curator`** (`core/skills/memory-curator/SKILL.md`): Deduplicate rules, keep `AGENTS.md` under 24 KB, extract dense domains into topic skills, and promote universal rules globally.

---

## Complete CLI Reference

| Category | Command | Description |
| :--- | :--- | :--- |
| **Bootstrap & Sync** | `agentic init [dir] [--multi-repo] [--repos a,b] [--with-caveman] [--pr-limit 25]` | Auto-detect topology & stack, analyze all code, harvest past PRs, build discovery plan & sync all harnesses |
| | `agentic analyze [dir]` | Scan every source file and regenerate `.agentic/context/CODEBASE_SUMMARY.md` |
| | `agentic sync [dir] [--force] [--dry-run]` | Recompile rules, agents, skills, hooks & templates (propagates workspace rules to child repos in multi-repo mode) |
| | `agentic install-global [--targets ...] [--dry-run]` | Install global skills, agents, plugins & rules into `~/.gemini`, `~/.claude`, `~/.codex`, `~/.agents`, `~/.openclaw`, `~/.hermes` |
| | `agentic detect [dir]` | Print detected stacks, frameworks, tools, verification commands & git remote |
| | `agentic doctor [dir]` | Check CLIs (`node`, `git`, `gh`, agent CLIs), GitHub auth, `AGENTS.md` byte budget & memory stats |
| **Pre-Commit Gate** | `agentic review [dir] [--all] [--json]` | Run automated pre-commit standards/security/test/rule gate & write `.agentic/context/last-review.json` |
| **Plugins & MCPs** | `agentic plugins list` | List all packs in the catalog |
| | `agentic plugins recommend [dir]` | Show packs matched to detected stack |
| | `agentic plugins discover [dir]` | Show catalog matches + dynamic marketplace/MCP search queries |
| | `agentic plugins enable <id> [dir]` / `disable <id> [dir]` | Toggle a pack in `.agentic/plugins.manifest.json` and re-sync |
| | `agentic plugins install <id\|--enabled> [dir] [--dry-run]` | Install external skill packs (`superpowers`, `caveman`, `ui-ux-pro-max`, `gitnexus-graph`) |
| **Specialist Agents** | `agentic agents list [dir]` | Show all 7 specialist agents and resolved models across all 5 harnesses |
| | `agentic agents models` | Show capability tiers & harness default models |
| | `agentic agents set-model <id> --harness <h> --model <m> [--reasoning-effort <lvl>]` | Pin an agent to any connected model in a harness and re-sync |
| **Learning Memory** | `agentic memory list [dir] [--global]` | List active learned rules |
| | `agentic memory query [dir] --paths <glob,...> --tags <t,...> --query <text>` | Retrieve rules scoped to files/tags before editing |
| | `agentic memory add [dir] --title "..." --rule "..." --category <cat> [--scope "..."] [--source-pr "#12"] [--workspace\|--global]` | Add a learned rule (with duplicate similarity check) |
| | `agentic memory reinforce <id>` | Increment applied count for a rule |
| | `agentic memory deprecate <id> --reason "..."` | Mark an outdated/superseded rule deprecated |
| | `agentic memory promote <LR-id>` | Promote a repo-local rule into global personal memory (`GR-xxx`) |
| | `agentic memory stats [dir]` | Show local & global rule counts and application totals |
| **GitHub PRs** | `agentic pr fetch <pr-number> [dir]` | Fetch PR metadata, review summaries & paginated inline comments via `gh` |
| | `agentic pr harvest [dir] [--limit 25] [--state all]` | Harvest historical PR comments into `.agentic/memory/PR_HISTORY_REVIEW.md` |
| | `agentic pr record-fix <pr-number> [dir] --fixed "..." --verify "..."` | Log review cycle and generate PR-gated fix & learning summary markdown |

*(Every command supports `--json` for structured machine-readable output.)*

---

## Repository Layout

```text
Agentic Setup/
├── install.sh                        # One-line curl installer (macOS / Linux / WSL / Git Bash)
├── install.ps1                       # One-line curl / irm installer (Windows PowerShell)
├── tsconfig.json                     # Strict TypeScript config (erasableSyntaxOnly, NodeNext ESM)
├── bin/
│   ├── agentic.ts                    # TypeScript CLI entrypoint
│   └── agentic.mjs                   # Node ESM compatibility shim forwarding to src/cli.ts
├── src/
│   ├── cli.ts                        # Command router & flag parser
│   └── lib/
│       ├── types.ts                  # Shared strict TypeScript interfaces & types
│       ├── analyze.ts                # Full-codebase file scanner & CODEBASE_SUMMARY.md generator
│       ├── agents.ts                 # 7-agent ADD roster (incl. security-auditor) & 5-harness compiler
│       ├── detect.ts                 # Polyglot stack, framework, cloud & tool auto-detector
│       ├── doctor.ts                 # Environment, auth, budget & memory health checker
│       ├── fs-utils.ts               # Safe cross-platform FS, glob matching & managed-block helpers
│       ├── init.ts                   # Single-folder & multi-repo workspace bootstrapper
│       ├── install-global.ts         # Global installer for all 5 agent home directories
│       ├── memory.ts                 # 3-tier PR-gated memory engine (LR/WR/GR, dedupe, 24KB budget)
│       ├── plugins.ts                # Catalog matcher, dynamic discovery planner & pack installer
│       ├── pr.ts                     # GitHub PR fetcher (--paginate --slurp), history harvester & summary builder
│       ├── review.ts                 # Pre-commit code review engine (standards, secrets, branch, rules)
│       ├── sync.ts                   # Multi-agent sync compiler (single & multi-repo)
│       └── workspace.ts              # Single vs. multi-repo topology detection & cross-repo summaries
├── core/
│   ├── agents/                       # Canonical 7-agent specialist roster & harness model tier defaults
│   ├── catalog/                      # Conditional plugin, skill, security & code-graph MCP catalog
│   ├── hooks/                        # Zero-dependency Node (.mjs) SessionStart & PreToolUse gate hooks
│   ├── rules/                        # Canonical operating protocol & PR-gated learning standards
│   ├── skills/                       # 7 universal agentskills.io SKILL.md workflows
│   └── templates/                    # GitHub PR template & authorized PR-loop GitHub Actions workflow
├── adapters/                         # Runtime configs & autonomous runner setups (OpenClaw, Hermes, etc.)
├── docs/HOW_TO_RUN.md                # Day-1 to Day-N prompts & walkthrough for all 5 harnesses
├── memory/                           # Global personal learned rules (`GR-001`..`GR-004` + promoted rules)
└── test/agentic.test.ts              # Strict TypeScript Node test suite (`node --test test/agentic.test.ts`)
```

---

## Development & Verification

```bash
npm install          # Installs devDependencies only (typescript, @types/node)
npm run typecheck    # Strict TypeScript check (`tsc --noEmit`)
npm test             # Native Node TypeScript test runner (`node --test test/agentic.test.ts`)
npm run build        # Optional JS emit to `dist/` (`tsc`)
node ./bin/agentic.mjs review . --all
```
