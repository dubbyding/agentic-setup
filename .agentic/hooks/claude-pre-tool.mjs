#!/usr/bin/env node
/**
 * Claude Code PreToolUse Guard Hook (Bash matcher)
 * Blocks `git commit` or `gh pr create` when `.agentic/context/last-review.json`
 * is missing, stale, or has unresolved blockers (GR-004), and warns on direct
 * pushes to main/master (GR-001).
 *
 * Claude Code hook contract: exit code 2 blocks the tool call and sends stderr
 * back to the model as actionable feedback.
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

function block(reason) {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

function main() {
  const raw = readStdin().trim();
  let payload = {};
  try {
    if (raw) payload = JSON.parse(raw);
  } catch {
    payload = {};
  }

  const cmd = String(payload?.tool_input?.command || payload?.command || "");
  const cwd = payload.cwd || process.cwd();

  if (/\bgit\s+push\b/i.test(cmd) && (/\b(main|master)\b/i.test(cmd) || /(\s--force\b|\s-f\b)/i.test(cmd))) {
    block(
      "Agentic PR-first guard (GR-001): direct push to main/master or force push blocked. Use a feature branch (`agent/<slug>`) and open a PR."
    );
  }

  if (/\bgit\s+commit\b/i.test(cmd) || /\bgh\s+pr\s+create\b/i.test(cmd)) {
    const agenticDir = path.join(cwd, ".agentic");
    if (!fs.existsSync(agenticDir)) return;

    const reviewFile = path.join(agenticDir, "context", "last-review.json");
    if (!fs.existsSync(reviewFile)) {
      block(
        "Pre-Commit Code Review Gate (GR-004): run `agentic review .` and complete the `pre-commit-review` standards & findings audit before committing or creating a PR."
      );
    }

    try {
      const report = JSON.parse(fs.readFileSync(reviewFile, "utf8"));
      if (!report.ok || Number(report?.summary?.blockers || 0) > 0) {
        block(
          `Pre-Commit Code Review Gate (GR-004): last review has ${report?.summary?.blockers || 1} blocker(s). Fix all blockers and re-run \`agentic review .\` first.`
        );
      }
      const reviewedMs = Date.parse(report.reviewedAt || "");
      if (!Number.isFinite(reviewedMs) || Date.now() - reviewedMs > REVIEW_FRESHNESS_MS) {
        block(
          "Pre-Commit Code Review Gate (GR-004): last `agentic review` is older than 30 minutes. Re-run `agentic review .` on your latest diff before committing or creating a PR."
        );
      }
    } catch {
      block(
        "Pre-Commit Code Review Gate (GR-004): .agentic/context/last-review.json is invalid. Re-run `agentic review .` first."
      );
    }
  }
}

main();
