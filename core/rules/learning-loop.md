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
