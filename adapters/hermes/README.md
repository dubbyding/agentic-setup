# Hermes Agent Adapter

Hermes Agent (Nous Research) loads `agentskills.io`-compliant skills from `~/.hermes/skills/`.

## Setup Steps

1. Install global skills into `~/.hermes/skills/`:
   ```bash
   node ./bin/agentic.mjs install-global
   ```
2. Merge `config.snippet.yaml` into `~/.hermes/config.yaml`.
3. Optional: Register the autonomous PR watcher and weekly memory curator jobs from `cron-jobs.yaml` using Hermes's scheduler/cron system.
4. When a PR needs fixes, tell Hermes (or trigger via webhook/cron):
   > `Use the pr-review-learn skill to fix PR #12 and propose learned rules.`
