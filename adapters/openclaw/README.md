# OpenClaw Adapter

OpenClaw natively discovers `SKILL.md` skills from:
1. `<workspace>/.agents/skills/` (project-scoped, created by `agentic init <repo>`)
2. `~/.agents/skills/` (global, created by `agentic install-global`)

## Setup Steps

1. Install global skills & rules:
   ```bash
   node ./bin/agentic.mjs install-global
   ```
2. Verify OpenClaw detects the skills:
   ```bash
   openclaw skills list
   openclaw skills check
   ```
3. Optional: Wire autonomous PR review watching by adding the `heartbeat` / webhook trigger from `openclaw.agentic.json` and `pr-watcher.prompt.md` to your OpenClaw agent workspace, and set the GitHub repo secret `AGENTIC_RUNNER_WEBHOOK_URL` to your OpenClaw webhook endpoint.
