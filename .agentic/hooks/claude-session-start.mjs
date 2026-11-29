#!/usr/bin/env node
/**
 * Claude Code SessionStart Hook
 * Prints a concise summary of active learned rules so Claude always starts
 * with awareness of past PR review lessons.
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

  const cwd = payload.cwd || process.cwd();
  const rulesFile = path.join(cwd, ".agentic", "memory", "rules.json");

  if (!fs.existsSync(rulesFile)) {
    process.stdout.write(
      "Agentic Learning Loop active: follow CLAUDE.md/AGENTS.md, ship all changes via PR, and capture durable PR review lessons in .agentic/memory/rules.json.\n"
    );
    return;
  }

  try {
    const store = JSON.parse(fs.readFileSync(rulesFile, "utf8"));
    const active = (store.rules || []).filter((r) => r.status !== "deprecated");
    const preview = active
      .slice(0, 8)
      .map((r) => `- ${r.id} [${r.category}]: ${r.title}`)
      .join("\n");
    process.stdout.write(
      `Agentic Learning Loop active (${active.length} active learned rules).\n${preview}\nRemember: propose new learned rules in the same PR when addressing review feedback.\n`
    );
  } catch {
    process.stdout.write(
      "Agentic Learning Loop active: follow CLAUDE.md/AGENTS.md and ship changes via PR.\n"
    );
  }
}

main();
