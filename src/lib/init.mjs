import path from "node:path";
import { analyzeCodebase } from "./analyze.mjs";
import { detectProjectStack } from "./detect.mjs";
import { ensureDir, fileExists, writeJson, writeText } from "./fs-utils.mjs";
import { getLocalMemoryPaths, loadMemoryStore, saveMemoryStore } from "./memory.mjs";
import {
  buildPluginDiscoveryPlan,
  loadOrBuildManifest,
  recommendPlugins,
  saveProjectManifest
} from "./plugins.mjs";
import { harvestPrHistory } from "./pr.mjs";
import { syncProject } from "./sync.mjs";
import {
  detectWorkspaceTopology,
  saveWorkspaceManifest,
  writeMultiRepoSummary
} from "./workspace.mjs";

function initSingleRepo(root, toolkitRoot, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const skipAnalyze = Boolean(options.skipAnalyze);
  const skipPrs = Boolean(options.skipPrs);
  const prLimit = Number(options.prLimit || 25);

  // 1. Inspect every code file first so file counts & conventions feed recommendations
  const analysisResult = skipAnalyze ? null : analyzeCodebase(root, { dryRun });

  const detection = detectProjectStack(root);
  const recContext = {
    isMultiRepo: false,
    fileCount: analysisResult?.totals?.fileCount || 0
  };
  const recommendations = recommendPlugins(toolkitRoot, detection, recContext);
  const manifest = loadOrBuildManifest(root, toolkitRoot, recContext);

  manifest.projectName = detection.projectName;
  manifest.detected = {
    stacks: detection.stacks,
    frameworks: detection.frameworks,
    tools: detection.tools,
    verificationCommands: detection.verificationCommands
  };
  const enabledSet = new Set(manifest.enabledPlugins || []);
  for (const rec of recommendations) {
    enabledSet.add(rec.plugin.id);
  }
  if (options.withCaveman) {
    enabledSet.add("caveman");
  }
  manifest.enabledPlugins = [...enabledSet];

  const discoveryPlan = buildPluginDiscoveryPlan(root, toolkitRoot, {
    repoDetections: [detection],
    isMultiRepo: false,
    fileCount: recContext.fileCount
  });

  if (!dryRun) {
    ensureDir(path.join(root, ".agentic", "memory"));
    ensureDir(path.join(root, ".agentic", "context"));
    saveProjectManifest(root, manifest);
    writeJson(path.join(root, ".agentic", "context", "plugin-discovery.json"), discoveryPlan);

    const memPaths = getLocalMemoryPaths(root);
    if (!fileExists(memPaths.rulesFile)) {
      const store = loadMemoryStore(memPaths.rulesFile, "local");
      saveMemoryStore(memPaths.rulesFile, store);
    }
    if (!fileExists(memPaths.reviewLogFile)) {
      writeText(memPaths.reviewLogFile, "");
    }
  }

  // 2. Harvest historical PRs & review feedback for initial learning
  const prHarvestResult = skipPrs
    ? { ok: false, skipped: true, reason: "Skipped via --skip-prs", prsInspected: 0, candidates: [] }
    : harvestPrHistory(root, { limit: prLimit, dryRun });

  // 3. Sync AGENTS.md, CLAUDE.md, skills, hooks, plugins
  const syncResult = syncProject(root, toolkitRoot, {
    dryRun,
    force: Boolean(options.force)
  });

  return {
    mode: "single",
    root,
    dryRun,
    detection,
    recommendations: recommendations.map((r) => ({
      id: r.plugin.id,
      name: r.plugin.name,
      kind: r.plugin.kind || "builtin-pack",
      reason: r.reason
    })),
    discoveryPlan,
    manifest,
    analysisResult: analysisResult
      ? {
          fileCount: analysisResult.totals.fileCount,
          totalLines: analysisResult.totals.totalLines,
          testFileCount: analysisResult.totals.testFileCount,
          summaryFile: analysisResult.summaryFile
        }
      : null,
    prHarvestResult: {
      ok: Boolean(prHarvestResult.ok),
      skipped: Boolean(prHarvestResult.skipped),
      prsInspected: prHarvestResult.prsInspected || 0,
      candidateCount: prHarvestResult.candidates?.length || 0,
      reviewDocFile: prHarvestResult.reviewDocFile || null,
      error: prHarvestResult.error || prHarvestResult.reason || null
    },
    syncResult
  };
}

export function initProject(targetDir, toolkitRoot, options = {}) {
  const root = path.resolve(targetDir);
  const dryRun = Boolean(options.dryRun);

  const topology = detectWorkspaceTopology(root, {
    repos: options.repos,
    forceMultiRepo: Boolean(options.multiRepo),
    redetect: Boolean(options.redetect)
  });

  if (topology.mode !== "multi-repo" || topology.repos.length === 0) {
    return initSingleRepo(root, toolkitRoot, options);
  }

  // Multi-Repo Workspace Mode
  const workspaceName = path.basename(root);

  // Pre-create workspace manifest + shared workspace memory so child repos detect parent workspace immediately
  const initialWorkspaceManifest = {
    version: "1.0.0",
    mode: "multi-repo",
    workspaceName,
    updatedAt: new Date().toISOString(),
    repos: topology.repos.map((r) => ({
      name: r.name,
      relPath: r.relPath
    }))
  };

  if (!dryRun) {
    ensureDir(path.join(root, ".agentic", "memory"));
    ensureDir(path.join(root, ".agentic", "context"));
    saveWorkspaceManifest(root, initialWorkspaceManifest);

    const wsMemPaths = getLocalMemoryPaths(root);
    if (!fileExists(wsMemPaths.rulesFile)) {
      saveMemoryStore(wsMemPaths.rulesFile, loadMemoryStore(wsMemPaths.rulesFile, "workspace"));
    }
    if (!fileExists(wsMemPaths.reviewLogFile)) {
      writeText(wsMemPaths.reviewLogFile, "");
    }
  }

  // Initialize every child repo independently (stack, packs, full codebase summary, past PR harvest)
  const repoResults = [];
  for (const repo of topology.repos) {
    const childRes = initSingleRepo(repo.absPath, toolkitRoot, options);
    repoResults.push({
      name: repo.name,
      relPath: repo.relPath,
      absPath: repo.absPath,
      ...childRes
    });
  }

  // Aggregate stacks, verification commands, plugins & discovery plan at workspace root
  const combinedStacks = [...new Set(repoResults.flatMap((r) => r.detection.stacks))];
  const combinedFrameworks = [...new Set(repoResults.flatMap((r) => r.detection.frameworks))];
  const combinedTools = [...new Set(repoResults.flatMap((r) => r.detection.tools))];
  const totalFiles = repoResults.reduce((sum, r) => sum + (r.analysisResult?.fileCount || 0), 0);

  const combinedDetection = {
    projectName: workspaceName,
    stacks: combinedStacks,
    frameworks: combinedFrameworks,
    tools: combinedTools,
    verificationCommands: []
  };

  const wsRecs = recommendPlugins(toolkitRoot, combinedDetection, {
    isMultiRepo: true,
    fileCount: totalFiles
  });

  const wsManifest = loadOrBuildManifest(root, toolkitRoot, { isMultiRepo: true, fileCount: totalFiles });
  wsManifest.projectName = workspaceName;
  wsManifest.detected = {
    stacks: combinedStacks,
    frameworks: combinedFrameworks,
    tools: combinedTools,
    verificationCommands: []
  };
  const wsEnabled = new Set(wsManifest.enabledPlugins || []);
  for (const rec of wsRecs) wsEnabled.add(rec.plugin.id);
  wsManifest.enabledPlugins = [...wsEnabled];

  const finalWorkspaceManifest = {
    version: "1.0.0",
    mode: "multi-repo",
    workspaceName,
    updatedAt: new Date().toISOString(),
    repos: repoResults.map((r) => ({
      name: r.name,
      relPath: r.relPath,
      stacks: r.detection.stacks,
      frameworks: r.detection.frameworks,
      enabledPlugins: r.manifest.enabledPlugins,
      fileCount: r.analysisResult?.fileCount || 0,
      totalLines: r.analysisResult?.totalLines || 0,
      gitRemote: r.detection.gitRemote || ""
    }))
  };

  const discoveryPlan = buildPluginDiscoveryPlan(root, toolkitRoot, {
    repoDetections: repoResults.map((r) => r.detection),
    isMultiRepo: true,
    fileCount: totalFiles
  });

  let workspaceSummaryFile = path.join(root, ".agentic", "context", "CODEBASE_SUMMARY.md");
  if (!dryRun) {
    saveProjectManifest(root, wsManifest);
    saveWorkspaceManifest(root, finalWorkspaceManifest);
    writeJson(path.join(root, ".agentic", "context", "plugin-discovery.json"), discoveryPlan);
    workspaceSummaryFile = writeMultiRepoSummary(root, workspaceName, repoResults);
  }

  const syncResult = syncProject(root, toolkitRoot, {
    dryRun,
    force: Boolean(options.force),
    isWorkspaceRoot: true
  });

  return {
    mode: "multi-repo",
    root,
    workspaceName,
    dryRun,
    detection: combinedDetection,
    manifest: wsManifest,
    workspaceManifest: finalWorkspaceManifest,
    recommendations: wsRecs.map((r) => ({
      id: r.plugin.id,
      name: r.plugin.name,
      kind: r.plugin.kind || "builtin-pack",
      reason: r.reason
    })),
    discoveryPlan,
    workspaceSummaryFile,
    repoCount: repoResults.length,
    repos: repoResults,
    syncResult
  };
}
