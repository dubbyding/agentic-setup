import path from "node:path";
import { syncAgentDefinitions } from "./agents.ts";
import { buildCompactArchitectureDigest, getCodebaseContextPaths } from "./analyze.ts";
import {
  copyDirRecursive,
  ensureDir,
  fileExists,
  readJson,
  readText,
  upsertManagedBlock,
  writeJson,
  writeText
} from "./fs-utils.ts";
import {
  compileLearnedRulesMarkdown,
  getGlobalMemoryPaths,
  getLocalMemoryPaths,
  loadMemoryStore,
  loadMergedRules
} from "./memory.ts";
import { resolveEnabledPlugins } from "./plugins.ts";
import type { CodebaseIndex, PluginCatalogEntry, ProjectManifest, WorkspaceManifest } from "./types.ts";
import {
  buildCompactWorkspaceMap,
  findParentWorkspaceRoot,
  getWorkspaceManifestPath
} from "./workspace.ts";

interface ClaudeHookEntry {
  type?: string;
  command?: string;
  timeout?: number;
}

interface ClaudeHookGroup {
  matcher?: string;
  hooks?: ClaudeHookEntry[];
}

interface ClaudeSettings {
  hooks?: {
    SessionStart?: ClaudeHookGroup[];
    PreToolUse?: ClaudeHookGroup[];
    [key: string]: ClaudeHookGroup[] | undefined;
  };
  [key: string]: unknown;
}

function buildStackSection(
  manifest: ProjectManifest,
  activePlugins: PluginCatalogEntry[],
  pluginRules: Array<{ pluginId: string; rule: string }>
): string {
  const lines = ["## Project Stack & Active Capability Packs", ""];
  const detected = manifest.detected || { stacks: [], frameworks: [], tools: [], verificationCommands: [] };
  const stacks = detected.stacks?.length ? detected.stacks.join(", ") : "polyglot / auto-detect";
  const frameworks = detected.frameworks?.length ? detected.frameworks.join(", ") : "none detected";
  const verification = detected.verificationCommands || [];

  lines.push(`- **Detected Stacks**: ${stacks}`);
  lines.push(`- **Frameworks**: ${frameworks}`);
  lines.push(`- **Enabled Packs**: ${activePlugins.map((p) => `\`${p.id}\``).join(", ") || "none"}`);

  if (verification.length > 0) {
    lines.push("- **Verification Commands** (run before opening/updating PRs):");
    for (const cmd of verification) {
      lines.push(`  - \`${cmd}\``);
    }
  }

  if (pluginRules.length > 0) {
    lines.push("");
    lines.push("### Active Stack Rules");
    for (const item of pluginRules) {
      lines.push(`- _(${item.pluginId})_ ${item.rule}`);
    }
  }

  return lines.join("\n");
}

function buildAntigravityHooksConfig(): unknown {
  return {
    "agentic-learning-loop": {
      SessionStart: [
        {
          type: "command",
          command: "node ./hooks/antigravity-session-start.mjs",
          timeout: 10
        }
      ],
      PreToolUse: [
        {
          matcher: "run_command",
          hooks: [
            {
              type: "command",
              command: "node ./hooks/antigravity-pre-tool.mjs",
              timeout: 5
            }
          ]
        }
      ]
    }
  };
}

function mergeClaudeSettings(existing: ClaudeSettings, template: ClaudeSettings): ClaudeSettings {
  const merged: ClaudeSettings = existing && typeof existing === "object" ? { ...existing } : {};
  merged.hooks = merged.hooks && typeof merged.hooks === "object" ? { ...merged.hooks } : {};

  const existingSession = Array.isArray(merged.hooks.SessionStart) ? merged.hooks.SessionStart : [];
  const hasSessionHook = existingSession.some((group) =>
    (group.hooks || []).some((h) => String(h.command || "").includes("claude-session-start.mjs"))
  );
  if (!hasSessionHook) {
    merged.hooks.SessionStart = [...existingSession, ...(template.hooks?.SessionStart || [])];
  }

  const existingPreTool = Array.isArray(merged.hooks.PreToolUse) ? merged.hooks.PreToolUse : [];
  const hasPreToolHook = existingPreTool.some((group) =>
    (group.hooks || []).some((h) => String(h.command || "").includes("claude-pre-tool.mjs"))
  );
  if (!hasPreToolHook) {
    merged.hooks.PreToolUse = [...existingPreTool, ...(template.hooks?.PreToolUse || [])];
  }

  return merged;
}

export interface SyncProjectResult {
  root: string;
  dryRun: boolean;
  isMultiRepoRoot: boolean;
  activeRuleCount: number;
  enabledPlugins: string[];
  agentsMdBytes: number;
  updatedFiles: string[];
  mode?: "single" | "multi-repo";
  childResults?: Array<SyncProjectResult & { name: string; relPath: string }>;
}

export function syncProject(
  targetDir: string,
  toolkitRoot: string,
  options: { dryRun?: boolean; force?: boolean; isWorkspaceRoot?: boolean } = {}
): SyncProjectResult {
  const root = path.resolve(targetDir);
  const isToolkitSelf = root === path.resolve(toolkitRoot);
  const dryRun = Boolean(options.dryRun);
  const forceTemplates = Boolean(options.force);
  const updatedFiles: string[] = [];

  const recordWriteText = (filePath: string, content: string): void => {
    if (!dryRun) writeText(filePath, content);
    updatedFiles.push(filePath);
  };
  const recordWriteJson = (filePath: string, data: unknown): void => {
    if (!dryRun) writeJson(filePath, data);
    updatedFiles.push(filePath);
  };

  const coreProtocol = readText(path.join(toolkitRoot, "core", "rules", "core-protocol.md"));
  const learningLoopRules = readText(path.join(toolkitRoot, "core", "rules", "learning-loop.md"));
  const { manifest, activePlugins, mcpServers, pluginRules } = resolveEnabledPlugins(root, toolkitRoot);
  const { allActive } = loadMergedRules(root, toolkitRoot);
  const agentSync = syncAgentDefinitions(root, toolkitRoot, { dryRun });
  updatedFiles.push(...agentSync.updatedFiles);

  const stackSection = buildStackSection(manifest, activePlugins, pluginRules);
  const wsManifestPath = getWorkspaceManifestPath(root);
  const wsManifest = fileExists(wsManifestPath) ? readJson<WorkspaceManifest | null>(wsManifestPath, null) : null;
  const isMultiRepoRoot = Boolean(wsManifest && wsManifest.mode === "multi-repo");
  const parentWorkspaceRoot = isMultiRepoRoot ? null : findParentWorkspaceRoot(root);

  const ctxPaths = getCodebaseContextPaths(root);
  const codebaseIndex = fileExists(ctxPaths.indexFile) ? readJson<CodebaseIndex | null>(ctxPaths.indexFile, null) : null;
  const codebaseDigest = isMultiRepoRoot
    ? buildCompactWorkspaceMap(wsManifest)
    : codebaseIndex
      ? buildCompactArchitectureDigest(codebaseIndex)
      : "";

  const staticParts = [coreProtocol.trim(), learningLoopRules.trim(), stackSection.trim()];
  if (agentSync.compactTable) staticParts.push(agentSync.compactTable.trim());
  if (parentWorkspaceRoot) {
    staticParts.push(
      `## Parent Multi-Repo Workspace\n\nThis repository is part of multi-repo workspace \`${path.basename(parentWorkspaceRoot)}\` (\`${parentWorkspaceRoot}\`). Shared workspace rules (\`WR-xxx\`) are automatically merged below; see \`../.agentic/context/CODEBASE_SUMMARY.md\` for sibling repos.`
    );
  }
  if (codebaseDigest) staticParts.push(codebaseDigest.trim());
  const staticBlock = staticParts.join("\n\n");
  const staticBytes = Buffer.byteLength(staticBlock, "utf8");
  const learnedBudget = Math.max(4000, 19000 - staticBytes);
  const compiledLearned = compileLearnedRulesMarkdown(allActive, { maxBytes: learnedBudget });

  if (!isToolkitSelf) {
    const localMemPaths = getLocalMemoryPaths(root);
    recordWriteText(localMemPaths.compiledFile, compiledLearned);
  } else {
    const globalMemPaths = getGlobalMemoryPaths(toolkitRoot);
    const globalStore = loadMemoryStore(globalMemPaths.rulesFile, "global");
    recordWriteText(
      globalMemPaths.compiledFile,
      compileLearnedRulesMarkdown(globalStore.rules, { heading: "# Global Learned Rules" })
    );
  }

  const agentsMdPath = path.join(root, "AGENTS.md");
  const existingAgentsMd = readText(agentsMdPath, "");
  const agentsBlock = `${staticBlock}\n\n${compiledLearned.trim()}`;
  const nextAgentsMd = upsertManagedBlock(existingAgentsMd, "CORE-AND-MEMORY", agentsBlock, {
    defaultHeader: `# ${manifest.projectName || path.basename(root)} — Agent Instructions\n\nProject-specific notes can be added outside the \`AGENTIC:BEGIN\` / \`AGENTIC:END\` markers; they will never be overwritten by \`agentic sync\`.`
  });
  recordWriteText(agentsMdPath, nextAgentsMd);

  const claudeMdPath = path.join(root, "CLAUDE.md");
  const existingClaudeMd = readText(claudeMdPath, "");
  const claudeBlock = [
    "@AGENTS.md",
    "",
    "## Claude Code Quick Reference",
    "- Canonical rules, stack packs, and PR-gated learned rules live in `AGENTS.md` (imported above) and `.agentic/memory/rules.json`.",
    "- Skills are available in `.claude/skills/` (`setup-project`, `agent-driven-dev`, `task-to-pr`, `pre-commit-review`, `pr-review-learn`, `security-audit`, `memory-curator`).",
    "- When addressing PR review feedback, commit both code fixes and `.agentic/memory/` updates (after running `agentic sync`) on the same PR branch.",
    "",
    compiledLearned.trim()
  ].join("\n");
  const nextClaudeMd = upsertManagedBlock(existingClaudeMd, "CLAUDE-SYNC", claudeBlock, {
    defaultHeader: `# ${manifest.projectName || path.basename(root)} — Claude Code Instructions`
  });
  recordWriteText(claudeMdPath, nextClaudeMd);

  const srcSkillsDir = path.join(toolkitRoot, "core", "skills");
  const agentsSkillsDir = path.join(root, ".agents", "skills");
  const claudeSkillsDir = path.join(root, ".claude", "skills");
  updatedFiles.push(...copyDirRecursive(srcSkillsDir, agentsSkillsDir, { dryRun }));
  updatedFiles.push(...copyDirRecursive(srcSkillsDir, claudeSkillsDir, { dryRun }));

  const srcHooksDir = path.join(toolkitRoot, "core", "hooks");
  const projectHooksDir = path.join(root, ".agentic", "hooks");
  updatedFiles.push(...copyDirRecursive(srcHooksDir, projectHooksDir, { dryRun }));

  const agyPluginDir = path.join(root, ".agents", "plugins", "agentic-loop");
  const agyManifest = readJson<Record<string, unknown>>(
    path.join(toolkitRoot, "adapters", "antigravity", "plugin.template.json"),
    { name: "agentic-loop" }
  );
  recordWriteJson(path.join(agyPluginDir, "plugin.json"), agyManifest);
  recordWriteJson(path.join(agyPluginDir, "hooks.json"), buildAntigravityHooksConfig());
  updatedFiles.push(...copyDirRecursive(srcHooksDir, path.join(agyPluginDir, "hooks"), { dryRun }));
  if (Object.keys(mcpServers).length > 0) {
    recordWriteJson(path.join(agyPluginDir, "mcp_config.json"), { mcpServers });
  }

  const claudePluginManifest = readJson<Record<string, unknown>>(
    path.join(toolkitRoot, "adapters", "claude", "plugin.template.json"),
    { name: "agentic-loop" }
  );
  recordWriteJson(path.join(root, ".claude-plugin", "plugin.json"), claudePluginManifest);

  const claudeSettingsPath = path.join(root, ".claude", "settings.json");
  const claudeSettingsTemplate = readJson<ClaudeSettings>(
    path.join(toolkitRoot, "adapters", "claude", "settings.template.json"),
    {}
  );
  const existingClaudeSettings = readJson<ClaudeSettings>(claudeSettingsPath, {});
  recordWriteJson(claudeSettingsPath, mergeClaudeSettings(existingClaudeSettings, claudeSettingsTemplate));

  if (Object.keys(mcpServers).length > 0) {
    const mcpJsonPath = path.join(root, ".mcp.json");
    const existingMcp = readJson<{ mcpServers?: Record<string, unknown> }>(mcpJsonPath, { mcpServers: {} });
    recordWriteJson(mcpJsonPath, {
      ...existingMcp,
      mcpServers: {
        ...(existingMcp.mcpServers || {}),
        ...mcpServers
      }
    });
  }

  if (!isMultiRepoRoot) {
    const prTemplateDest = path.join(root, ".github", "pull_request_template.md");
    if (!fileExists(prTemplateDest) || forceTemplates) {
      recordWriteText(
        prTemplateDest,
        readText(path.join(toolkitRoot, "core", "templates", "pull_request_template.md"))
      );
    }

    const ghWorkflowDest = path.join(root, ".github", "workflows", "agentic-pr-loop.yml");
    if (!fileExists(ghWorkflowDest) || forceTemplates) {
      recordWriteText(
        ghWorkflowDest,
        readText(path.join(toolkitRoot, "core", "templates", "github-pr-loop.yml"))
      );
    }
  }

  if (!isToolkitSelf) {
    const agenticConfigPath = path.join(root, ".agentic", "config.json");
    const existingCfg = readJson<Record<string, unknown>>(agenticConfigPath, {});
    recordWriteJson(agenticConfigPath, {
      ...existingCfg,
      version: "1.0.0",
      toolkitRoot: path.resolve(toolkitRoot),
      memoryMode: "pr-gated",
      prPlatform: "github",
      lastSyncedAt: new Date().toISOString()
    });
  }

  if (!dryRun) {
    ensureDir(path.join(root, ".agentic"));
  }

  return {
    root,
    dryRun,
    isMultiRepoRoot,
    activeRuleCount: allActive.length,
    enabledPlugins: activePlugins.map((p) => p.id),
    agentsMdBytes: Buffer.byteLength(nextAgentsMd, "utf8"),
    updatedFiles
  };
}

export function syncWorkspaceOrProject(
  targetDir: string,
  toolkitRoot: string,
  options: { dryRun?: boolean; force?: boolean } = {}
): SyncProjectResult {
  const root = path.resolve(targetDir);
  const rootRes = syncProject(root, toolkitRoot, options);
  const wsManifestPath = getWorkspaceManifestPath(root);
  if (!fileExists(wsManifestPath)) {
    return rootRes;
  }
  const wsManifest = readJson<WorkspaceManifest | null>(wsManifestPath, null);
  if (!wsManifest || wsManifest.mode !== "multi-repo" || !Array.isArray(wsManifest.repos)) {
    return rootRes;
  }

  const childResults: Array<SyncProjectResult & { name: string; relPath: string }> = [];
  for (const r of wsManifest.repos) {
    const childAbs = path.resolve(root, r.relPath || r.name);
    if (fileExists(childAbs)) {
      childResults.push({
        name: r.name,
        relPath: r.relPath,
        ...syncProject(childAbs, toolkitRoot, options)
      });
    }
  }

  return {
    ...rootRes,
    mode: "multi-repo",
    childResults
  };
}
