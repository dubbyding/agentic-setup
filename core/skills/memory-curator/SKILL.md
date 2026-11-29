---
name: memory-curator
description: >-
  Use this skill to audit, deduplicate, consolidate, or promote learned rules
  when memory grows large, rules conflict, or universal lessons should move from
  a single project into global personal memory.
---

# Memory Curator Skill

Run this workflow periodically (or when `agentic doctor` warns that `AGENTS.md` is approaching the 20 KB budget) to keep the agent's memory sharp, accurate, and lean.

## 1. Inspect Memory Health
```bash
agentic memory stats
agentic memory list
agentic doctor
```

## 2. Deduplicate & Consolidate
1. Look for overlapping rules in `.agentic/memory/rules.json`.
2. Merge closely related rules into a single crisp directive and deprecate redundant entries:
   ```bash
   agentic memory deprecate <OLD_ID> --reason "Consolidated into <NEW_ID>"
   ```
3. If a single domain (e.g., `database`, `nextjs`, `auth`) accumulates more than 8 detailed rules, extract the deep examples into an on-demand skill at `.agents/skills/learned-<domain>/SKILL.md` and keep only a 1-line summary pointer in `.agentic/memory/rules.json`.

## 3. Promote Universal Preferences to Global Memory
Review local rules (`LR-xxx`) that apply across all of the user's projects (coding style, PR hygiene, naming, error handling) and promote approved ones:
```bash
agentic memory promote <LR-ID>
```

## 4. Re-Sync & Open a Housekeeping PR
```bash
agentic sync
```
Open a small PR (`agent/curate-memory`) showing the exact memory consolidation diff so the user approves every change.
