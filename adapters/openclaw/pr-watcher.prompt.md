# OpenClaw Autonomous PR & Learning Watcher Prompt

Run this check on your configured heartbeat or when triggered by a GitHub webhook (`pr_fix_requested`):

1. Check open pull requests in the target repository authored by the agent or labeled `agentic`:
   ```bash
   gh pr list --state open --json number,title,reviewDecision,headRefName,updatedAt
   ```
2. For any PR where `reviewDecision == "CHANGES_REQUESTED"` OR where the latest comment starts with `/agent fix` (and has not already been addressed after that comment's timestamp):
   - Activate the `pr-review-learn` skill.
   - Fetch review comments with `agentic pr fetch <PR_NUMBER>`.
   - Apply code fixes on the PR branch and run all verification commands.
   - Distill durable review lessons with `agentic memory add ...` and run `agentic sync`.
   - Commit both fixes and proposed memory updates to the PR branch, push, and comment a summary on the PR.
3. Never auto-merge PRs — leave final approval and merge to the human reviewer so all learned rules remain PR-gated.
4. Notify the user with the PR URL, summary of fixes, and list of proposed learned rule IDs.
