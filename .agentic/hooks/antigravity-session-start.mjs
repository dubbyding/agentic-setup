#!/usr/bin/env node
/**
 * Antigravity SessionStart Hook
 * Injects a concise reminder of active PR-gated learned rules at session start.
 * Input: JSON via stdin (camelCase protojson).
 * Output: JSON via stdout with optional injectSteps.
 */
import fs from "node:fs";
import path from "node:path";

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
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

  const workspace =
    payload.cwd ||
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    process.cwd();

  const rulesFile = path.join(workspace, ".agentic", "memory", "rules.json");
  let activeCount = 0;
  let topIds = [];

  if (fs.existsSync(rulesFile)) {
    try {
      const store = JSON.parse(fs.readFileSync(rulesFile, "utf8"));
      const active = (store.rules || []).filter((r) => r.status !== "deprecated");
      activeCount = active.length;
      topIds = active.slice(0, 8).map((r) => `${r.id}: ${r.title}`);
    } catch {
      activeCount = 0;
    }
  }

  const summary =
    activeCount > 0
      ? `Agentic Learning Loop active (${activeCount} project learned rules loaded: ${topIds.join("; ")}). Ship all changes via feature branch + GitHub PR, and propose new learned rules in the same PR when fixing review comments.`
      : "Agentic Learning Loop active. Ship all changes via feature branch + GitHub PR, check AGENTS.md learned rules, and propose new learned rules in the same PR when fixing review comments.";

  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: summary
          }
        }
      ]
    }) + "\n"
  );
}

main();
