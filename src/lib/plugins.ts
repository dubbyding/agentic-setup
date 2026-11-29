import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { copyDirRecursive, ensureDir, fileExists, readJson, writeJson } from "./fs-utils.ts";
import { detectProjectStack } from "./detect.ts";
import type {
  McpServerConfig,
  PluginCatalog,
  PluginCatalogEntry,
  PluginInstallConfig,
  ProjectDetection,
  ProjectManifest
} from "./types.ts";

export function loadPluginCatalog(toolkitRoot: string): PluginCatalog {
  const catalogPath = path.join(toolkitRoot, "core", "catalog", "plugins.catalog.json");
  return readJson<PluginCatalog>(catalogPath, { version: "1.2.0", plugins: [] });
}

export interface RecommendContext {
  isMultiRepo?: boolean;
  fileCount?: number;
}

export interface PluginRecommendation {
  plugin: PluginCatalogEntry;
  reason: string;
}

export function recommendPlugins(
  toolkitRoot: string,
  detection: Pick<ProjectDetection, "stacks" | "frameworks" | "tools">,
  context: RecommendContext = {}
): PluginRecommendation[] {
  const catalog = loadPluginCatalog(toolkitRoot);
  const recommended: PluginRecommendation[] = [];
  const isMultiRepo = Boolean(context.isMultiRepo);
  const fileCount = Number(context.fileCount || 0);

  for (const plugin of catalog.plugins) {
    if (plugin.alwaysRecommend) {
      recommended.push({ plugin, reason: "Core engineering & learning loop" });
      continue;
    }

    if (plugin.recommendOnMultiRepo && (isMultiRepo || fileCount >= 50)) {
      recommended.push({
        plugin,
        reason: isMultiRepo ? "multi-repo workspace token efficiency" : `large repo (${fileCount} files)`
      });
      continue;
    }

    const matchedStacks = (plugin.matchStacks || []).filter((s) => detection.stacks.includes(s));
    const matchedFrameworks = (plugin.matchFrameworks || []).filter((f) => detection.frameworks.includes(f));
    const matchedTools = (plugin.matchTools || []).filter((t) => detection.tools.includes(t));

    if (matchedStacks.length || matchedFrameworks.length || matchedTools.length) {
      const reasons = [
        ...matchedStacks.map((s) => `stack:${s}`),
        ...matchedFrameworks.map((f) => `framework:${f}`),
        ...matchedTools.map((t) => `tool:${t}`)
      ];
      recommended.push({ plugin, reason: reasons.join(", ") });
    }
  }

  return recommended;
}

export interface DiscoveryQuery {
  topic: string;
  keywords: string[];
  why: string;
}

export interface PluginDiscoveryPlan {
  root: string;
  isMultiRepo: boolean;
  detected: {
    projectName: string;
    stacks: string[];
    frameworks: string[];
    tools: string[];
  };
  catalogRecommendations: Array<{
    id: string;
    name: string;
    kind: string;
    reason: string;
    repository: string | null;
    install: PluginInstallConfig | null;
  }>;
  dynamicSearchQueries: DiscoveryQuery[];
}

export function buildPluginDiscoveryPlan(
  targetDir: string,
  toolkitRoot: string,
  options: { repoDetections?: ProjectDetection[]; isMultiRepo?: boolean; fileCount?: number } = {}
): PluginDiscoveryPlan {
  const root = path.resolve(targetDir);
  const repoDetections =
    Array.isArray(options.repoDetections) && options.repoDetections.length > 0
      ? options.repoDetections
      : [detectProjectStack(root)];

  const allStacks = new Set<string>();
  const allFrameworks = new Set<string>();
  const allTools = new Set<string>();
  for (const d of repoDetections) {
    for (const s of d.stacks || []) allStacks.add(s);
    for (const f of d.frameworks || []) allFrameworks.add(f);
    for (const t of d.tools || []) allTools.add(t);
  }

  const combinedDetection = {
    projectName: path.basename(root),
    stacks: [...allStacks],
    frameworks: [...allFrameworks],
    tools: [...allTools]
  };

  const catalogRecs = recommendPlugins(toolkitRoot, combinedDetection, {
    isMultiRepo: Boolean(options.isMultiRepo),
    fileCount: Number(options.fileCount || 0)
  });

  const searchQueries: DiscoveryQuery[] = [];
  const addQuery = (topic: string, keywords: string[], why: string): void => {
    searchQueries.push({ topic, keywords, why });
  };

  if (
    allFrameworks.has("frontend-ui") ||
    allFrameworks.has("react") ||
    allFrameworks.has("nextjs") ||
    allFrameworks.has("vue") ||
    allFrameworks.has("svelte")
  ) {
    addQuery(
      "frontend-design-qa",
      ["figma", "chrome devtools", "playwright"],
      "UI design handoff, browser debugging, and E2E QA"
    );
  }
  if (allTools.has("database-orm") || allTools.has("supabase")) {
    addQuery("database", ["postgres", "supabase", "database"], "Schema inspection, safe migrations, and query tuning");
  }
  if (allTools.has("cloudflare") || allTools.has("vercel")) {
    addQuery(
      "cloud-deploy",
      [...allTools].filter((t) => t === "cloudflare" || t === "vercel"),
      "Cloud deployment, logs, and edge config management"
    );
  }
  if (allTools.has("docker") || allTools.has("kubernetes") || allTools.has("terraform")) {
    addQuery(
      "infra-containers",
      ["docker", "kubernetes", "terraform"],
      "Container, orchestration, and IaC automation"
    );
  }
  if (allTools.has("sentry")) {
    addQuery("observability", ["sentry", "error tracking"], "Live error trace lookup during debugging");
  }
  if (
    allTools.has("auth") ||
    allTools.has("payments") ||
    allFrameworks.has("node-backend") ||
    allFrameworks.has("fastapi") ||
    allFrameworks.has("django")
  ) {
    addQuery(
      "security-audit-oss",
      ["semgrep", "trivy", "gitleaks", "trailofbits"],
      "Open-source SAST, CVE/IaC, secrets, and Trail of Bits security audit MCPs/skills"
    );
  }
  if (options.isMultiRepo || Number(options.fileCount || 0) >= 50) {
    addQuery(
      "code-graph-tool-reduction",
      ["codebase-memory-mcp", "gitnexus", "serena"],
      "Pre-indexed code graph / LSP MCP to cut grep/read tool calls and blast-radius checks (use codebase-memory-mcp or serena for commercial repos; gitnexus for personal repos)"
    );
  }
  if (searchQueries.length === 0) {
    addQuery("general-engineering", ["github", "code review", "testing"], "General coding, PR workflow, and testing plugins");
  }

  return {
    root,
    isMultiRepo: Boolean(options.isMultiRepo),
    detected: combinedDetection,
    catalogRecommendations: catalogRecs.map((r) => ({
      id: r.plugin.id,
      name: r.plugin.name,
      kind: r.plugin.kind || "builtin-pack",
      reason: r.reason,
      repository: r.plugin.repository || null,
      install: r.plugin.install || null
    })),
    dynamicSearchQueries: searchQueries
  };
}

export function getProjectManifestPath(targetDir: string): string {
  return path.join(path.resolve(targetDir), ".agentic", "plugins.manifest.json");
}

export function loadOrBuildManifest(
  targetDir: string,
  toolkitRoot: string,
  context: RecommendContext = {}
): ProjectManifest {
  const manifestPath = getProjectManifestPath(targetDir);
  if (fileExists(manifestPath)) {
    const existing = readJson<ProjectManifest | null>(manifestPath, null);
    if (existing) return existing;
  }

  const detection = detectProjectStack(targetDir);
  const recs = recommendPlugins(toolkitRoot, detection, context);
  return {
    version: "1.2.0",
    projectName: detection.projectName,
    detected: {
      stacks: detection.stacks,
      frameworks: detection.frameworks,
      tools: detection.tools,
      verificationCommands: detection.verificationCommands
    },
    enabledPlugins: recs.map((r) => r.plugin.id),
    installedExternalPacks: [],
    enableOptionalMcp: false,
    customMcpServers: {}
  };
}

export function saveProjectManifest(targetDir: string, manifest: ProjectManifest): ProjectManifest {
  writeJson(getProjectManifestPath(targetDir), manifest);
  return manifest;
}

export interface ResolvedPluginsResult {
  manifest: ProjectManifest;
  activePlugins: PluginCatalogEntry[];
  externalPacks: PluginCatalogEntry[];
  mcpServers: Record<string, Omit<McpServerConfig, "optional" | "note">>;
  pluginRules: Array<{ pluginId: string; rule: string }>;
}

export function resolveEnabledPlugins(targetDir: string, toolkitRoot: string): ResolvedPluginsResult {
  const catalog = loadPluginCatalog(toolkitRoot);
  const manifest = loadOrBuildManifest(targetDir, toolkitRoot);
  const enabledSet = new Set(manifest.enabledPlugins || []);
  const activePlugins = catalog.plugins.filter((p) => enabledSet.has(p.id));

  const mcpServers: Record<string, Omit<McpServerConfig, "optional" | "note">> = {};
  const pluginRules: Array<{ pluginId: string; rule: string }> = [];
  const externalPacks: PluginCatalogEntry[] = [];

  for (const p of activePlugins) {
    for (const [serverName, cfg] of Object.entries(p.mcpServers || {})) {
      if (cfg.optional && !manifest.enableOptionalMcp) continue;
      const { optional: _opt, note: _note, ...cleanCfg } = cfg;
      mcpServers[serverName] = cleanCfg;
    }
    for (const rule of p.rules || []) {
      pluginRules.push({ pluginId: p.id, rule });
    }
    if (p.kind === "external-skill-pack") {
      externalPacks.push(p);
    }
  }

  for (const [serverName, cfg] of Object.entries(manifest.customMcpServers || {})) {
    mcpServers[serverName] = cfg;
  }

  return {
    manifest,
    activePlugins,
    externalPacks,
    mcpServers,
    pluginRules
  };
}

function tryExec(cmd: string, args: string[], cwd: string): { ok: true; stdout: string } | { ok: false; error: string } {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { ok: true, stdout: stdout.trim() };
  } catch (err: unknown) {
    const e = err as { stderr?: Buffer | string; message?: string };
    return {
      ok: false,
      error: e.stderr ? String(e.stderr).trim() : String(e.message || err)
    };
  }
}

export interface InstallPackResult {
  ok: boolean;
  pluginId: string;
  name?: string;
  skipped?: boolean;
  note?: string;
  dryRun?: boolean;
  method?: string;
  strategy?: string;
  repoUrl?: string | null;
  cliCommand?: string | null;
  claudeMarketplaceCommands?: string[];
  targets?: string[];
  stdout?: string;
  error?: string;
  fallbackCommands?: string[];
}

export function installExternalPluginPack(
  targetDir: string,
  toolkitRoot: string,
  pluginId: string,
  options: { dryRun?: boolean } = {}
): InstallPackResult {
  const root = path.resolve(targetDir);
  const dryRun = Boolean(options.dryRun);
  const catalog = loadPluginCatalog(toolkitRoot);
  const plugin = catalog.plugins.find((p) => p.id === pluginId);

  if (!plugin) {
    return { ok: false, pluginId, error: `Unknown plugin '${pluginId}'.` };
  }
  if (!plugin.install) {
    return {
      ok: true,
      pluginId,
      skipped: true,
      note: `'${pluginId}' is a built-in/MCP pack; no external skill clone required. Run 'agentic sync' to apply.`
    };
  }

  const installCfg = plugin.install;
  const vendorDir = path.join(root, ".agentic", "vendor", installCfg.skillFolderName || plugin.id);
  const agentsDest = path.join(root, ".agents", "skills", installCfg.skillFolderName || plugin.id);
  const claudeDest = path.join(root, ".claude", "skills", installCfg.skillFolderName || plugin.id);

  const plan = {
    pluginId: plugin.id,
    name: plugin.name,
    strategy: installCfg.strategy,
    repoUrl: installCfg.repoUrl || null,
    cliCommand: installCfg.cliCommand ? `${installCfg.cliCommand} ${(installCfg.cliArgs || []).join(" ")}` : null,
    claudeMarketplaceCommands: installCfg.claudeMarketplace || [],
    targets: [agentsDest, claudeDest]
  };

  if (dryRun) {
    return { ok: true, dryRun: true, ...plan };
  }

  if ((installCfg.strategy === "cli-or-git" || installCfg.strategy === "cli-only") && installCfg.cliCommand) {
    const cliRes = tryExec(installCfg.cliCommand, installCfg.cliArgs || [], root);
    if (cliRes.ok) {
      markPackInstalled(root, toolkitRoot, plugin.id);
      return { ok: true, method: "cli", stdout: cliRes.stdout, ...plan };
    }
    if (installCfg.strategy === "cli-only") {
      return { ok: false, method: "cli", error: cliRes.error, ...plan };
    }
  }

  if (installCfg.repoUrl) {
    ensureDir(path.dirname(vendorDir));
    let gitRes: { ok: true; stdout: string } | { ok: false; error: string };
    if (fileExists(path.join(vendorDir, ".git"))) {
      gitRes = tryExec("git", ["pull", "--ff-only"], vendorDir);
    } else {
      if (fileExists(vendorDir)) fs.rmSync(vendorDir, { recursive: true, force: true });
      gitRes = tryExec("git", ["clone", "--depth", "1", installCfg.repoUrl, vendorDir], root);
    }

    if (!gitRes.ok) {
      return {
        ok: false,
        method: "git",
        error: gitRes.error,
        fallbackCommands: installCfg.claudeMarketplace || [],
        ...plan
      };
    }

    const nestedSkills = path.join(vendorDir, "skills");
    const copySrc = fileExists(nestedSkills) ? nestedSkills : vendorDir;
    const filter = (srcPath: string): boolean =>
      !srcPath.includes(`${path.sep}.git${path.sep}`) && !srcPath.endsWith(`${path.sep}.git`);
    copyDirRecursive(copySrc, agentsDest, { filter });
    copyDirRecursive(copySrc, claudeDest, { filter });
    markPackInstalled(root, toolkitRoot, plugin.id);
    return { ok: true, method: "git-skill-sync", ...plan };
  }

  return { ok: false, error: "No supported install strategy configured.", ...plan };
}

function markPackInstalled(root: string, toolkitRoot: string, pluginId: string): void {
  const manifest = loadOrBuildManifest(root, toolkitRoot);
  const enabled = new Set(manifest.enabledPlugins || []);
  enabled.add(pluginId);
  manifest.enabledPlugins = [...enabled];
  const installed = new Set(manifest.installedExternalPacks || []);
  installed.add(pluginId);
  manifest.installedExternalPacks = [...installed];
  saveProjectManifest(root, manifest);
}
