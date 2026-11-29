import path from "node:path";
import { fileExists, readJson, readText, writeJson, writeText } from "./fs-utils.mjs";

export const SUPPORTED_HARNESSES = ["antigravity", "claude", "codex", "openclaw", "hermes"];

export function loadCanonicalRoster(toolkitRoot) {
  return readJson(path.join(toolkitRoot, "core", "agents", "roster.json"), {
    version: "1.0.0",
    pipeline: [],
    agents: []
  });
}

export function loadHarnessModels(toolkitRoot) {
  return readJson(path.join(toolkitRoot, "core", "agents", "harness-models.json"), {
    version: "1.0.0",
    tiers: {},
    harnesses: {}
  });
}

export function getAgentsManifestPath(targetDir) {
  return path.join(path.resolve(targetDir), ".agentic", "agents.manifest.json");
}

export function loadOrBuildAgentsManifest(targetDir, toolkitRoot) {
  const manifestPath = getAgentsManifestPath(targetDir);
  if (fileExists(manifestPath)) {
    return readJson(manifestPath);
  }
  const roster = loadCanonicalRoster(toolkitRoot);
  return {
    version: "1.0.0",
    enabledAgents: roster.agents.map((a) => a.id),
    harnessOverrides: {}
  };
}

export function saveAgentsManifest(targetDir, manifest) {
  writeJson(getAgentsManifestPath(targetDir), manifest);
  return manifest;
}

function resolveModelForHarness(harnessKey, agent, harnessDefaults, overrides) {
  const harnessOverride = overrides?.[harnessKey] || {};
  const agentOverride = harnessOverride[agent.id];
  const tierDefault = harnessDefaults?.harnesses?.[harnessKey]?.tierDefaults?.[agent.tier];

  if (harnessKey === "codex") {
    const base =
      typeof tierDefault === "object" && tierDefault !== null
        ? { ...tierDefault }
        : { model: String(tierDefault || "inherit"), reasoningEffort: "medium" };
    if (typeof agentOverride === "string") {
      base.model = agentOverride;
    } else if (agentOverride && typeof agentOverride === "object") {
      if (agentOverride.model) base.model = agentOverride.model;
      if (agentOverride.reasoningEffort) base.reasoningEffort = agentOverride.reasoningEffort;
    }
    return base;
  }

  if (typeof agentOverride === "string" && agentOverride.trim()) {
    return agentOverride.trim();
  }
  return typeof tierDefault === "string" ? tierDefault : "inherit";
}

export function resolveAgentRoster(targetDir, toolkitRoot) {
  const roster = loadCanonicalRoster(toolkitRoot);
  const harnessDefaults = loadHarnessModels(toolkitRoot);
  const manifest = loadOrBuildAgentsManifest(targetDir, toolkitRoot);
  const enabledSet = new Set(manifest.enabledAgents || roster.agents.map((a) => a.id));

  const resolvedAgents = roster.agents.map((agent) => {
    const models = {};
    for (const h of SUPPORTED_HARNESSES) {
      models[h] = resolveModelForHarness(h, agent, harnessDefaults, manifest.harnessOverrides);
    }
    return {
      ...agent,
      enabled: enabledSet.has(agent.id),
      models
    };
  });

  return {
    version: roster.version,
    pipeline: roster.pipeline || [],
    manifest,
    harnessDefaults,
    agents: resolvedAgents
  };
}

export function setAgentModelOverride(targetDir, toolkitRoot, { agentId, harness, model, reasoningEffort }) {
  const normHarness = String(harness || "").toLowerCase().trim();
  if (!SUPPORTED_HARNESSES.includes(normHarness)) {
    return {
      ok: false,
      error: `Unsupported harness '${harness}'. Choose one of: ${SUPPORTED_HARNESSES.join(", ")}.`
    };
  }

  const roster = loadCanonicalRoster(toolkitRoot);
  if (!roster.agents.some((a) => a.id === agentId)) {
    return {
      ok: false,
      error: `Unknown agent '${agentId}'. Available: ${roster.agents.map((a) => a.id).join(", ")}.`
    };
  }

  const manifest = loadOrBuildAgentsManifest(targetDir, toolkitRoot);
  manifest.harnessOverrides = manifest.harnessOverrides || {};
  manifest.harnessOverrides[normHarness] = manifest.harnessOverrides[normHarness] || {};

  if (normHarness === "codex") {
    const existing =
      typeof manifest.harnessOverrides.codex[agentId] === "object"
        ? manifest.harnessOverrides.codex[agentId]
        : {};
    manifest.harnessOverrides.codex[agentId] = {
      ...existing,
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {})
    };
  } else {
    manifest.harnessOverrides[normHarness][agentId] = model;
  }

  saveAgentsManifest(targetDir, manifest);
  return { ok: true, agentId, harness: normHarness, model, reasoningEffort: reasoningEffort || null, manifest };
}

function buildClaudeAgentMarkdown(agent) {
  const modelLine = agent.models.claude && agent.models.claude !== "inherit" ? `model: ${agent.models.claude}\n` : "";
  const toolsLine = agent.tools?.claude ? `tools: ${agent.tools.claude}\n` : "";
  const instructions = (agent.instructions || []).map((line, i) => `${i + 1}. ${line}`).join("\n");

  return [
    "---",
    `name: ${agent.id}`,
    `description: "${String(agent.whenToUse || agent.role).replace(/"/g, '\\"')}"`,
    `${modelLine}${toolsLine}`.trimEnd(),
    "---",
    "",
    `# ${agent.role}`,
    "",
    `Capability Tier: \`${agent.tier}\` | Write Access: \`${agent.writeAccess ? "yes" : "read-only"}\``,
    "",
    "## Operating Rules",
    instructions,
    "",
    "Always respect `AGENTS.md`, `CLAUDE.md`, and `.agentic/memory/rules.json`."
  ]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "---"))
    .join("\n")
    .trimEnd() + "\n";
}

function buildAntigravityRosterJson(resolved) {
  return {
    version: resolved.version,
    pipeline: resolved.pipeline,
    note: "Use define_subagent / invoke_subagent with these role definitions and harness model tiers.",
    agents: resolved.agents
      .filter((a) => a.enabled)
      .map((a) => ({
        name: a.id,
        role: a.role,
        tier: a.tier,
        model: a.models.antigravity,
        enableWriteTools: Boolean(a.tools?.antigravity?.enableWriteTools ?? a.writeAccess),
        enableMCPTools: Boolean(a.tools?.antigravity?.enableMCPTools ?? false),
        description: a.whenToUse,
        systemPrompt: [
          `You are the ${a.role} (${a.id}) in an Agent-Driven Development workflow.`,
          ...(a.instructions || []).map((inst, idx) => `${idx + 1}. ${inst}`),
          "Always follow AGENTS.md, .agentic/context/CODEBASE_SUMMARY.md, and .agentic/memory/rules.json."
        ].join("\n")
      }))
  };
}

function buildCodexProfilesToml(resolved) {
  const lines = [
    "# AGENTIC:BEGIN PROFILES",
    "# Generated specialist profiles for Agent-Driven Development.",
    "# Invoke with: codex --profile <agent-id>"
  ];

  for (const a of resolved.agents.filter((item) => item.enabled)) {
    const codexCfg = a.models.codex || { model: "inherit", reasoningEffort: "medium" };
    lines.push("");
    lines.push(`[profiles.${a.id}]`);
    if (codexCfg.model && codexCfg.model !== "inherit") {
      lines.push(`model = "${codexCfg.model}"`);
    }
    if (codexCfg.reasoningEffort) {
      lines.push(`model_reasoning_effort = "${codexCfg.reasoningEffort}"`);
    }
    lines.push(`sandbox_mode = "${a.writeAccess ? "workspace-write" : "read-only"}"`);
  }

  lines.push("");
  lines.push("# AGENTIC:END PROFILES");
  return lines.join("\n");
}

function upsertTomlManagedBlock(existingContent, profilesBlock) {
  const start = "# AGENTIC:BEGIN PROFILES";
  const end = "# AGENTIC:END PROFILES";
  const sIdx = existingContent.indexOf(start);
  const eIdx = existingContent.indexOf(end);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    const before = existingContent.slice(0, sIdx).trimEnd();
    const after = existingContent.slice(eIdx + end.length).trimStart();
    return `${before}\n\n${profilesBlock}${after ? `\n\n${after}` : ""}\n`;
  }
  return `${existingContent.trimEnd()}\n\n${profilesBlock}\n`;
}

function buildOpenClawAgentsJson(resolved) {
  return {
    version: resolved.version,
    orchestration: "agent-driven-development",
    pipeline: resolved.pipeline,
    agents: resolved.agents
      .filter((a) => a.enabled)
      .map((a) => ({
        id: a.id,
        role: a.role,
        tier: a.tier,
        modelAlias: a.models.openclaw,
        writeAccess: a.writeAccess,
        whenToUse: a.whenToUse,
        instructions: a.instructions
      }))
  };
}

function buildHermesAgentsYaml(resolved) {
  const lines = [
    "# Generated by Agentic Setup for Hermes Agent delegation",
    `version: "${resolved.version}"`,
    "pipeline:",
    ...resolved.pipeline.map((p) => `  - ${p}`),
    "agents:"
  ];

  for (const a of resolved.agents.filter((item) => item.enabled)) {
    lines.push(`  ${a.id}:`);
    lines.push(`    role: "${a.role.replace(/"/g, '\\"')}"`);
    lines.push(`    tier: "${a.tier}"`);
    lines.push(`    model_profile: "${a.models.hermes}"`);
    lines.push(`    write_access: ${a.writeAccess ? "true" : "false"}`);
    lines.push(`    when_to_use: "${a.whenToUse.replace(/"/g, '\\"')}"`);
  }

  return lines.join("\n") + "\n";
}

export function buildCompactAgentsTable(resolved) {
  const active = resolved.agents.filter((a) => a.enabled);
  if (active.length === 0) return "";

  const lines = [
    "## Agent-Driven Development (Specialist Roster)",
    "",
    "_Each role owns a dedicated phase and routes to the model tier connected in your active harness. Customize models via `agentic agents set-model <agent-id> --harness <name> --model <model>`._",
    "",
    "| Agent | Task Scope | Write | Antigravity | Claude | Codex | OpenClaw / Hermes |",
    "| :--- | :--- | :---: | :--- | :--- | :--- | :--- |"
  ];

  for (const a of active) {
    const codexVal =
      typeof a.models.codex === "object"
        ? `${a.models.codex.model} (${a.models.codex.reasoningEffort})`
        : a.models.codex;
    lines.push(
      `| \`${a.id}\` | ${a.role} | ${a.writeAccess ? "Yes" : "No"} | \`${a.models.antigravity}\` | \`${a.models.claude}\` | \`${codexVal}\` | \`${a.models.openclaw}\` / \`${a.models.hermes}\` |`
    );
  }

  return lines.join("\n");
}

export function syncAgentDefinitions(targetDir, toolkitRoot, options = {}) {
  const root = path.resolve(targetDir);
  const dryRun = Boolean(options.dryRun);
  const resolved = resolveAgentRoster(root, toolkitRoot);
  const updatedFiles = [];

  const recordText = (filePath, content) => {
    if (!dryRun) writeText(filePath, content);
    updatedFiles.push(filePath);
  };
  const recordJson = (filePath, data) => {
    if (!dryRun) writeJson(filePath, data);
    updatedFiles.push(filePath);
  };

  // 1. Claude Code native subagents (.claude/agents/<id>.md)
  for (const agent of resolved.agents.filter((a) => a.enabled)) {
    const claudeAgentPath = path.join(root, ".claude", "agents", `${agent.id}.md`);
    recordText(claudeAgentPath, buildClaudeAgentMarkdown(agent));
  }

  // 2. Antigravity subagent roster (.agents/agents/roster.json)
  recordJson(path.join(root, ".agents", "agents", "roster.json"), buildAntigravityRosterJson(resolved));

  // 3. Codex CLI specialist profiles (.codex/config.toml managed section)
  const codexConfigPath = path.join(root, ".codex", "config.toml");
  const existingCodex = fileExists(codexConfigPath)
    ? readText(codexConfigPath)
    : readText(path.join(toolkitRoot, "adapters", "codex", "config.template.toml"));
  const nextCodex = upsertTomlManagedBlock(existingCodex, buildCodexProfilesToml(resolved));
  recordText(codexConfigPath, nextCodex);

  // 4. OpenClaw & Hermes specialist routing manifests
  recordJson(path.join(root, ".agentic", "agents", "openclaw-agents.json"), buildOpenClawAgentsJson(resolved));
  recordText(path.join(root, ".agentic", "agents", "hermes-agents.yaml"), buildHermesAgentsYaml(resolved));

  return {
    resolved,
    updatedFiles,
    compactTable: buildCompactAgentsTable(resolved)
  };
}
