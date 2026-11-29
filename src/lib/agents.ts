import path from "node:path";
import { fileExists, readJson, readText, writeJson, writeText } from "./fs-utils.ts";
import type { CanonicalAgentSpec, CodexModelSpec, HarnessName, ResolvedAgent } from "./types.ts";

export const SUPPORTED_HARNESSES: readonly HarnessName[] = [
  "antigravity",
  "claude",
  "codex",
  "openclaw",
  "hermes"
];

export interface CanonicalRosterFile {
  version: string;
  description?: string;
  pipeline: string[];
  agents: CanonicalAgentSpec[];
}

export interface HarnessConfigSpec {
  label: string;
  supportedModels: string[];
  tierDefaults: Record<string, string | CodexModelSpec>;
}

export interface HarnessModelsFile {
  version: string;
  description?: string;
  tiers: Record<string, string>;
  harnesses: Record<HarnessName, HarnessConfigSpec>;
}

export interface AgentsManifest {
  version: string;
  enabledAgents: string[];
  harnessOverrides: Partial<Record<HarnessName, Record<string, string | Partial<CodexModelSpec>>>>;
}

export interface ResolvedAgentRoster {
  version: string;
  pipeline: string[];
  manifest: AgentsManifest;
  harnessDefaults: HarnessModelsFile;
  agents: ResolvedAgent[];
}

export function loadCanonicalRoster(toolkitRoot: string): CanonicalRosterFile {
  return readJson<CanonicalRosterFile>(path.join(toolkitRoot, "core", "agents", "roster.json"), {
    version: "1.1.0",
    pipeline: [],
    agents: []
  });
}

export function loadHarnessModels(toolkitRoot: string): HarnessModelsFile {
  return readJson<HarnessModelsFile>(path.join(toolkitRoot, "core", "agents", "harness-models.json"), {
    version: "1.0.0",
    tiers: {},
    harnesses: {} as Record<HarnessName, HarnessConfigSpec>
  });
}

export function getAgentsManifestPath(targetDir: string): string {
  return path.join(path.resolve(targetDir), ".agentic", "agents.manifest.json");
}

export function loadOrBuildAgentsManifest(targetDir: string, toolkitRoot: string): AgentsManifest {
  const manifestPath = getAgentsManifestPath(targetDir);
  if (fileExists(manifestPath)) {
    const existing = readJson<AgentsManifest | null>(manifestPath, null);
    if (existing) return existing;
  }
  const roster = loadCanonicalRoster(toolkitRoot);
  return {
    version: "1.1.0",
    enabledAgents: roster.agents.map((a) => a.id),
    harnessOverrides: {}
  };
}

export function saveAgentsManifest(targetDir: string, manifest: AgentsManifest): AgentsManifest {
  writeJson(getAgentsManifestPath(targetDir), manifest);
  return manifest;
}

function resolveCodexModel(
  agent: CanonicalAgentSpec,
  harnessDefaults: HarnessModelsFile,
  overrides: AgentsManifest["harnessOverrides"]
): CodexModelSpec {
  const agentOverride = overrides?.codex?.[agent.id];
  const tierDefault = harnessDefaults?.harnesses?.codex?.tierDefaults?.[agent.tier];
  const base: CodexModelSpec =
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

function resolveStringModel(
  harnessKey: Exclude<HarnessName, "codex">,
  agent: CanonicalAgentSpec,
  harnessDefaults: HarnessModelsFile,
  overrides: AgentsManifest["harnessOverrides"]
): string {
  const agentOverride = overrides?.[harnessKey]?.[agent.id];
  if (typeof agentOverride === "string" && agentOverride.trim()) {
    return agentOverride.trim();
  }
  const tierDefault = harnessDefaults?.harnesses?.[harnessKey]?.tierDefaults?.[agent.tier];
  return typeof tierDefault === "string" ? tierDefault : "inherit";
}

export function resolveAgentRoster(targetDir: string, toolkitRoot: string): ResolvedAgentRoster {
  const roster = loadCanonicalRoster(toolkitRoot);
  const harnessDefaults = loadHarnessModels(toolkitRoot);
  const manifest = loadOrBuildAgentsManifest(targetDir, toolkitRoot);
  const enabledSet = new Set(manifest.enabledAgents || roster.agents.map((a) => a.id));

  const resolvedAgents: ResolvedAgent[] = roster.agents.map((agent) => ({
    ...agent,
    enabled: enabledSet.has(agent.id),
    models: {
      antigravity: resolveStringModel("antigravity", agent, harnessDefaults, manifest.harnessOverrides),
      claude: resolveStringModel("claude", agent, harnessDefaults, manifest.harnessOverrides),
      codex: resolveCodexModel(agent, harnessDefaults, manifest.harnessOverrides),
      openclaw: resolveStringModel("openclaw", agent, harnessDefaults, manifest.harnessOverrides),
      hermes: resolveStringModel("hermes", agent, harnessDefaults, manifest.harnessOverrides)
    }
  }));

  return {
    version: roster.version,
    pipeline: roster.pipeline || [],
    manifest,
    harnessDefaults,
    agents: resolvedAgents
  };
}

export function setAgentModelOverride(
  targetDir: string,
  toolkitRoot: string,
  params: { agentId: string; harness: string; model: string; reasoningEffort?: string }
):
  | { ok: false; error: string }
  | { ok: true; agentId: string; harness: HarnessName; model: string; reasoningEffort: string | null; manifest: AgentsManifest } {
  const normHarness = String(params.harness || "").toLowerCase().trim() as HarnessName;
  if (!SUPPORTED_HARNESSES.includes(normHarness)) {
    return {
      ok: false,
      error: `Unsupported harness '${params.harness}'. Choose one of: ${SUPPORTED_HARNESSES.join(", ")}.`
    };
  }

  const roster = loadCanonicalRoster(toolkitRoot);
  if (!roster.agents.some((a) => a.id === params.agentId)) {
    return {
      ok: false,
      error: `Unknown agent '${params.agentId}'. Available: ${roster.agents.map((a) => a.id).join(", ")}.`
    };
  }

  const manifest = loadOrBuildAgentsManifest(targetDir, toolkitRoot);
  manifest.harnessOverrides = manifest.harnessOverrides || {};
  manifest.harnessOverrides[normHarness] = manifest.harnessOverrides[normHarness] || {};

  if (normHarness === "codex") {
    const existingRaw = manifest.harnessOverrides.codex?.[params.agentId];
    const existing: Partial<CodexModelSpec> =
      typeof existingRaw === "object" && existingRaw !== null ? existingRaw : {};
    manifest.harnessOverrides.codex![params.agentId] = {
      ...existing,
      ...(params.model ? { model: params.model } : {}),
      ...(params.reasoningEffort ? { reasoningEffort: params.reasoningEffort } : {})
    };
  } else {
    manifest.harnessOverrides[normHarness]![params.agentId] = params.model;
  }

  saveAgentsManifest(targetDir, manifest);
  return {
    ok: true,
    agentId: params.agentId,
    harness: normHarness,
    model: params.model,
    reasoningEffort: params.reasoningEffort || null,
    manifest
  };
}

function buildClaudeAgentMarkdown(agent: ResolvedAgent): string {
  const modelLine = agent.models.claude && agent.models.claude !== "inherit" ? `model: ${agent.models.claude}\n` : "";
  const toolsLine = agent.tools?.claude ? `tools: ${agent.tools.claude}\n` : "";
  const instructions = (agent.instructions || []).map((line, i) => `${i + 1}. ${line}`).join("\n");

  return (
    [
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
      .trimEnd() + "\n"
  );
}

function buildAntigravityRosterJson(resolved: ResolvedAgentRoster): unknown {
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

function buildCodexProfilesToml(resolved: ResolvedAgentRoster): string {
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

function upsertTomlManagedBlock(existingContent: string, profilesBlock: string): string {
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

function buildOpenClawAgentsJson(resolved: ResolvedAgentRoster): unknown {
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

function buildHermesAgentsYaml(resolved: ResolvedAgentRoster): string {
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

export function buildCompactAgentsTable(resolved: ResolvedAgentRoster): string {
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
    const codexVal = `${a.models.codex.model} (${a.models.codex.reasoningEffort})`;
    lines.push(
      `| \`${a.id}\` | ${a.role} | ${a.writeAccess ? "Yes" : "No"} | \`${a.models.antigravity}\` | \`${a.models.claude}\` | \`${codexVal}\` | \`${a.models.openclaw}\` / \`${a.models.hermes}\` |`
    );
  }

  return lines.join("\n");
}

export function syncAgentDefinitions(
  targetDir: string,
  toolkitRoot: string,
  options: { dryRun?: boolean } = {}
): { resolved: ResolvedAgentRoster; updatedFiles: string[]; compactTable: string } {
  const root = path.resolve(targetDir);
  const dryRun = Boolean(options.dryRun);
  const resolved = resolveAgentRoster(root, toolkitRoot);
  const updatedFiles: string[] = [];

  const recordText = (filePath: string, content: string): void => {
    if (!dryRun) writeText(filePath, content);
    updatedFiles.push(filePath);
  };
  const recordJson = (filePath: string, data: unknown): void => {
    if (!dryRun) writeJson(filePath, data);
    updatedFiles.push(filePath);
  };

  for (const agent of resolved.agents.filter((a) => a.enabled)) {
    const claudeAgentPath = path.join(root, ".claude", "agents", `${agent.id}.md`);
    recordText(claudeAgentPath, buildClaudeAgentMarkdown(agent));
  }

  recordJson(path.join(root, ".agents", "agents", "roster.json"), buildAntigravityRosterJson(resolved));

  const codexConfigPath = path.join(root, ".codex", "config.toml");
  const existingCodex = fileExists(codexConfigPath)
    ? readText(codexConfigPath)
    : readText(path.join(toolkitRoot, "adapters", "codex", "config.template.toml"));
  const nextCodex = upsertTomlManagedBlock(existingCodex, buildCodexProfilesToml(resolved));
  recordText(codexConfigPath, nextCodex);

  recordJson(path.join(root, ".agentic", "agents", "openclaw-agents.json"), buildOpenClawAgentsJson(resolved));
  recordText(path.join(root, ".agentic", "agents", "hermes-agents.yaml"), buildHermesAgentsYaml(resolved));

  return {
    resolved,
    updatedFiles,
    compactTable: buildCompactAgentsTable(resolved)
  };
}
