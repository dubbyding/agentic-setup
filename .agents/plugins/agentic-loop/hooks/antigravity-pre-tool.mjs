#!/usr/bin/env node
/**
 * Antigravity PreToolUse Safety & Pre-Commit Review Gate Hook
 * 1. Asks confirmation before direct pushes to main/master or force pushes (GR-001).
 * 2. Enforces the Pre-Commit Code Review Gate (GR-004) before `git commit` or `gh pr create`
 *    by verifying `.agentic/context/last-review.json` exists, is fresh (<30 min), and passed with 0 blockers.
 */
import fs from "node:fs";
import path from "node:path";

const REVIEW_FRESHNESS_MS = 30 * 60 * 1000;

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function checkReviewGate(workspaceDir) {
  const agenticDir = path.join(workspaceDir, ".agentic");
  if (!fs.existsSync(agenticDir)) {
    return { decision: "allow" };
  }

  const reviewFile = path.join(agenticDir, "context", "last-review.json");
  if (!fs.existsSync(reviewFile)) {
    return {
      decision: "deny",
      reason:
        "Pre-Commit Code Review Gate (GR-004): no review record found at .agentic/context/last-review.json. Run `agentic review .`, audit the diff for standards & findings (pre-commit-review skill), and fix findings before committing or creating a PR."
    };
  }

  try {
    const report = JSON.parse(fs.readFileSync(reviewFile, "utf8"));
    if (!report.ok || Number(report?.summary?.blockers || 0) > 0) {
      return {
        decision: "deny",
        reason: `Pre-Commit Code Review Gate (GR-004): last review failed with ${report?.summary?.blockers || 1} blocker(s). Fix all blockers and re-run \`agentic review .\` before committing or creating a PR.`
      };
    }
    const reviewedMs = Date.parse(report.reviewedAt || "");
    if (!Number.isFinite(reviewedMs) || Date.now() - reviewedMs > REVIEW_FRESHNESS_MS) {
      return {
        decision: "ask",
        reason:
          "Pre-Commit Code Review Gate (GR-004): last `agentic review` is older than 30 minutes. Re-run `agentic review .` to verify your latest changes, or confirm to proceed."
      };
    }
    return { decision: "allow" };
  } catch {
    return {
      decision: "deny",
      reason:
        "Pre-Commit Code Review Gate (GR-004): .agentic/context/last-review.json is unreadable. Re-run `agentic review .` before committing or creating a PR."
    };
  }
}

function main() {
  const raw = readStdin().trim();
  let payload = {};
  try {
    if (raw) payload = JSON.parse(raw);
  } catch {
    payload = {};
  }

  const cmd = String(
    payload?.toolCall?.args?.CommandLine ||
      payload?.toolCall?.args?.command ||
      ""
  );
  const workspaceDir =
    payload.cwd ||
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    process.cwd();

  const isDirectMainPush =
    /\bgit\s+push\b/i.test(cmd) && /\b(main|master)\b/i.test(cmd);
  const isForcePush =
    /\bgit\s+push\b/i.test(cmd) && /(\s--force\b|\s-f\b|\s--force-with-lease\b)/i.test(cmd);

  if (isDirectMainPush || isForcePush) {
    process.stdout.write(
      JSON.stringify({
        decision: "ask",
        reason:
          "Agentic PR-first guard (GR-001): direct push to main/master or force-push detected. Confirm you explicitly want to bypass a normal feature branch PR push."
      }) + "\n"
    );
    return;
  }

  const isCommitOrPrCreate =
    /\bgit\s+commit\b/i.test(cmd) || /\bgh\s+pr\s+create\b/i.test(cmd);

  if (isCommitOrPrCreate) {
    process.stdout.write(JSON.stringify(checkReviewGate(workspaceDir)) + "\n");
    return;
  }

  process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
}

main();
