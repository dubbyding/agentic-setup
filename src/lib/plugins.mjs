import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { copyDirRecursive, ensureDir, fileExists, readJson, writeJson } from "./fs-utils.mjs";
import { detectProjectStack } from "./detect.mjs";

export function loadPluginCatalog(toolkitRoot) {
  const catalogPath = path.join(toolkitRoot, "core", "catalog", "plugins.catalog.json");
  return readJson(catalogPath, { version: "1.1.0", plugins: [] });
}

export function recommendPlugins(toolkitRoot, detection, context = {}) {
  const catalog = loadPluginCatalog(toolkitRoot);
  const recommended = [];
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

/**
 * Generates targeted marketplace/registry discovery queries tailored to a single repo
 * or a multi-repo collection so the agent can search for extra ideal plugins/MCPs
 * during the initial project setup step.
 */
export function buildPluginDiscoveryPlan(targetDir, toolkitRoot, options = {}) {
  const root = path.resolve(targetDir);
  const repoDetections = Array.isArray(options.repoDetections) && options.repoDetections.length > 0
    ? options.repoDetections
    : [detectProjectStack(root)];

  const allStacks = new Set();
  const allFrameworks = new Set();
  const allTools = new Set();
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

  const searchQueries = [];
  const addQuery = (topic, keywords, why) => {
    searchQueries.push({ topic, keywords, why });
  };

  if (allFrameworks.has("frontend-ui") || allFrameworks.has("react") || allFrameworks.has("nextjs") || allFrameworks.has("vue") || allFrameworks.has("svelte")) {
    addQuery("frontend-design-qa", ["figma", "chrome devtools", "playwright"], "UI design handoff, browser debugging, and E2E QA");
  }
  if (allTools.has("database-orm") || allTools.has("supabase")) {
    addQuery("database", ["postgres", "supabase", "database"], "Schema inspection, safe migrations, and query tuning");
  }
  if (allTools.has("cloudflare") || allTools.has("vercel")) {
    addQuery("cloud-deploy", [...allTools].filter((t) => t === "cloudflare" || t === "vercel"), "Cloud deployment, logs, and edge config management");
  }
  if (allTools.has("docker") || allTools.has("kubernetes") || allTools.has("terraform")) {
    addQuery("infra-containers", ["docker", "kubernetes", "terraform"], "Container, orchestration, and IaC automation");
  }
  if (allTools.has("sentry")) {
    addQuery("observability", ["sentry", "error tracking"], "Live error trace lookup during debugging");
  }
  if (allTools.has("auth") || allTools.has("payments")) {
    addQuery("security-auth-payments", ["auth0", "stripe", "security"], "Security review and auth/payment integration standards");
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

export function getProjectManifestPath(targetDir) {
  return path.join(path.resolve(targetDir), ".agentic", "plugins.manifest.json");
}

export function loadOrBuildManifest(targetDir, toolkitRoot, context = {}) {
  const manifestPath = getProjectManifestPath(targetDir);
  if (fileExists(manifestPath)) {
    return readJson(manifestPath);
  }

  const detection = detectProjectStack(targetDir);
  const recs = recommendPlugins(toolkitRoot, detection, context);
  return {
    version: "1.1.0",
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

export function saveProjectManifest(targetDir, manifest) {
  writeJson(getProjectManifestPath(targetDir), manifest);
  return manifest;
}

export function resolveEnabledPlugins(targetDir, toolkitRoot) {
  const catalog = loadPluginCatalog(toolkitRoot);
  const manifest = loadOrBuildManifest(targetDir, toolkitRoot);
  const enabledSet = new Set(manifest.enabledPlugins || []);
  const activePlugins = catalog.plugins.filter((p) => enabledSet.has(p.id));

  const mcpServers = {};
  const pluginRules = [];
  const externalPacks = [];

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

function tryExec(cmd, args, cwd) {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { ok: true, stdout: stdout.trim() };
  } catch (err) {
    return {
      ok: false,
      error: err.stderr ? String(err.stderr).trim() : err.message
    };
  }
}

/**
 * Installs one or more enabled external skill packs (e.g., superpowers, caveman, ui-ux-pro-max)
 * into the target project/workspace's .agents/skills/ and .claude/skills/ directories.
 */
export function installExternalPluginPack(targetDir, toolkitRoot, pluginId, options = {}) {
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
      note: `'${pluginId}' is a built-in pack; no external download required. Run 'agentic sync' to apply.`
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

  // Strategy 1: Try official CLI if configured (e.g., ui-ux-pro-max-cli, gitnexus analyze)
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

  // Strategy 2: Git shallow clone into .agentic/vendor/<name> and sync skills into .agents/skills & .claude/skills
  if (installCfg.repoUrl) {
    ensureDir(path.dirname(vendorDir));
    let gitRes;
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

    // Copy either nested skills/ directory or repo root (excluding .git) into .agents/skills and .claude/skills
    const nestedSkills = path.join(vendorDir, "skills");
    const copySrc = fileExists(nestedSkills) ? nestedSkills : vendorDir;
    const filter = (srcPath) => !srcPath.includes(`${path.sep}.git${path.sep}`) && !srcPath.endsWith(`${path.sep}.git`);
    copyDirRecursive(copySrc, agentsDest, { filter });
    copyDirRecursive(copySrc, claudeDest, { filter });
    markPackInstalled(root, toolkitRoot, plugin.id);
    return { ok: true, method: "git-skill-sync", ...plan };
  }

  return { ok: false, error: "No supported install strategy configured.", ...plan };
}

function markPackInstalled(root, toolkitRoot, pluginId) {
  const manifest = loadOrBuildManifest(root, toolkitRoot);
  const enabled = new Set(manifest.enabledPlugins || []);
  enabled.add(pluginId);
  manifest.enabledPlugins = [...enabled];
  const installed = new Set(manifest.installedExternalPacks || []);
  installed.add(pluginId);
  manifest.installedExternalPacks = [...installed];
  saveProjectManifest(root, manifest);
}
