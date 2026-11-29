---
name: setup-project
description: >-
  Use this skill when bootstrapping a single-folder repo or a multi-repo
  workspace with the agentic setup, scanning every code file to build a summary,
  harvesting historical PR review comments for initial learning, dynamically
  discovering ideal plugins/skills/MCPs (including superpowers, caveman,
  ui-ux-pro-max, and marketplace/MCP matches), or syncing configs across
  Antigravity, Claude Code, Codex, OpenClaw, and Hermes.
---

# Setup, Full Codebase Audit, Dynamic Plugin Discovery & Initial PR Learning

Use this skill whenever onboarding a **single-folder repository** OR a **multi-repo workspace folder**—or adapting a project to new technical requirements.

## 1. Initialize (Single-Folder or Multi-Repo Auto-Detected)
Run the bootstrap command on the target project or workspace folder:
```bash
agentic init . --pr-limit 30
```
- If the folder is a **single repo** (or single folder), it analyzes every code file, harvests past PRs, and sets up `.agentic/` + all agent configs.
- If the folder is a **multi-repo workspace** (contains multiple child git repos like `frontend/`, `backend/`, `infra/`), it automatically initializes **each child repo independently** (tailoring plugins/packs per repo!) AND generates a unified root `.agentic/workspace.json`, cross-repo `.agentic/context/CODEBASE_SUMMARY.md`, and shared workspace memory (`WR-xxx`).
- You can also force explicit child repos with `--repos frontend,backend,infra` or enable Caveman mode on single repos with `--with-caveman`.

## 2. Inspect Every Code Module & Enrich the Summary
1. Read `.agentic/context/CODEBASE_SUMMARY.md` (and each child repo's summary in multi-repo mode).
2. Inspect key source files, entrypoints, configs, schemas, and tests across each module so you truly understand the codebase before changing code.
3. Add high-signal architectural notes (service boundaries, data flows, cross-repo contracts, non-obvious gotchas) to `AGENTS.md` **outside** the `AGENTIC:BEGIN` / `AGENTIC:END` markers.

## 3. Learn From Every Historical PR on Initial Setup
For each repository with `.agentic/memory/PR_HISTORY_REVIEW.md`:
1. Read every past PR's inline comments and review summaries.
2. Distill durable reviewer preferences, architectural patterns, and repeated feedback into `.agentic/memory/rules.json`:
   ```bash
   agentic memory add \
     --title "Short descriptive title" \
     --category "style|architecture|testing|security|git-pr|performance|domain" \
     --scope "src/**/*" \
     --rule "Clear imperative rule stating what to do or avoid." \
     --rationale "Observed across historical PR review feedback." \
     --source-pr "#<PR_NUMBER>" \
     --source-url "<COMMENT_URL>"
   ```
3. In a multi-repo workspace, save cross-repo conventions at the workspace root with `--workspace` (`WR-xxx`) so every child repo inherits them automatically!

## 4. Dynamically Discover & Provision Ideal Plugins, Skills & MCPs
Run the discovery planner tailored to this repo (or collection of repos):
```bash
agentic plugins discover .
```
Then perform **both** catalog installation and live discovery:
1. **Conditional Catalog Packs** (install only what matches this repo's real needs):
   - `superpowers` (`obra/superpowers`) — planning, TDD, debugging, code review
   - `ui-ux-pro-max` (`nextlevelbuilder/ui-ux-pro-max-skill`) — auto-matched **only** for frontend/UI repos
   - `caveman` (`JuliusBrussee/caveman`) — token-saver mode, auto-recommended for large (`>=50` files) or multi-repo workspaces
   - Preview or install enabled packs via:
     ```bash
     agentic plugins install --enabled . --dry-run
     agentic plugins install --enabled .
     ```
2. **Live Dynamic Search for Extra Ideal Plugins & MCPs**:
   - Take every entry in `dynamicSearchQueries` from `.agentic/context/plugin-discovery.json` (plus any unique stack/vendor dependencies found in `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, or cloud configs).
   - **In Antigravity**: run `search_marketplace` for those queries and suggest top matching plugins/skills with `<plugin-card>` so the user can add them in one click.
   - **In Claude Code / Codex / OpenClaw / Hermes**: search the Claude Plugin Marketplace, `skills.sh`/GitHub agent skills, and MCP servers for matching tools (e.g., Postgres/Supabase, Figma, Chrome DevTools, Sentry, Cloudflare, Vercel, Serena LSP, Repomix, Linear/Jira) and propose the best 2–5 high-value additions.
   - Add approved custom MCP servers to `.agentic/plugins.manifest.json` (`customMcpServers` or `"enableOptionalMcp": true`).

## 5. Sync All Agent Runtimes & Open the Initial Setup PR
1. Re-sync everything (in multi-repo mode, `agentic sync .` syncs the root workspace AND every child repo):
   ```bash
   agentic sync .
   agentic doctor .
   ```
2. Open an initial setup PR (`agent/init-agentic-setup`) in the repo (or each child repo) containing `.agentic/context/CODEBASE_SUMMARY.md`, `.agentic/memory/rules.json`, `.agentic/plugins.manifest.json`, and synced agent configs so the user approves the codebase summary, baseline learned rules, and plugins.
