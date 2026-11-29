import fs from "node:fs";
import path from "node:path";
import { fileExists, readJson, toPosixPath, writeJson, writeText } from "./fs-utils.mjs";

const SKIP_SCAN_DIRS = new Set([
  ".git",
  ".agentic",
  ".agents",
  ".claude",
  ".claude-plugin",
  ".codex",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".venv",
  "venv",
  "target",
  "vendor"
]);

export function getWorkspaceManifestPath(targetDir) {
  return path.join(path.resolve(targetDir), ".agentic", "workspace.json");
}

function scanChildGitRepos(rootDir, currentDir = rootDir, depth = 0, maxDepth = 2, found = []) {
  if (depth > maxDepth) return found;
  let entries = [];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return found;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (SKIP_SCAN_DIRS.has(entry.name)) continue;

    const fullPath = path.join(currentDir, entry.name);
    const hasGit = fileExists(path.join(fullPath, ".git"));
    if (hasGit) {
      found.push({
        name: entry.name,
        relPath: toPosixPath(path.relative(rootDir, fullPath)),
        absPath: fullPath
      });
      // Do not descend inside an already-found git repo
      continue;
    }

    if (depth + 1 < maxDepth) {
      scanChildGitRepos(rootDir, fullPath, depth + 1, maxDepth, found);
    }
  }

  return found;
}

/**
 * Determines whether targetDir is a single-folder/single-repo project
 * or a multi-repo workspace folder containing multiple child repositories.
 */
export function detectWorkspaceTopology(targetDir, options = {}) {
  const root = path.resolve(targetDir);
  const manifestPath = getWorkspaceManifestPath(root);

  // Explicit --repos list always forces multi-repo mode
  if (Array.isArray(options.repos) && options.repos.length > 0) {
    const resolved = options.repos
      .map((r) => path.resolve(root, r))
      .filter((abs) => fileExists(abs))
      .map((abs) => ({
        name: path.basename(abs),
        relPath: toPosixPath(path.relative(root, abs)),
        absPath: abs
      }));
    return { mode: "multi-repo", root, repos: resolved };
  }

  // Respect existing workspace manifest unless redetect requested
  if (!options.redetect && fileExists(manifestPath)) {
    const existing = readJson(manifestPath, null);
    if (existing && existing.mode === "multi-repo" && Array.isArray(existing.repos)) {
      const repos = existing.repos
        .map((r) => {
          const abs = path.resolve(root, r.relPath || r.path || r.name);
          return {
            name: r.name || path.basename(abs),
            relPath: toPosixPath(path.relative(root, abs)),
            absPath: abs
          };
        })
        .filter((r) => fileExists(r.absPath));
      if (repos.length > 0) {
        return { mode: "multi-repo", root, repos };
      }
    }
  }

  // Standard single-repo folder if .git is at root (unless explicitly forced multi-repo)
  if (fileExists(path.join(root, ".git")) && !options.forceMultiRepo) {
    return { mode: "single", root, repos: [] };
  }

  const childRepos = scanChildGitRepos(root).sort((a, b) => a.relPath.localeCompare(b.relPath));
  if (childRepos.length >= 1) {
    return { mode: "multi-repo", root, repos: childRepos };
  }

  return { mode: "single", root, repos: [] };
}

/**
 * Walks up up to 2 ancestor directories from a repo to find if it lives inside
 * a managed multi-repo workspace folder.
 */
export function findParentWorkspaceRoot(targetDir) {
  let current = path.resolve(targetDir);
  for (let i = 0; i < 2; i += 1) {
    const parent = path.dirname(current);
    if (!parent || parent === current) break;
    const manifestPath = getWorkspaceManifestPath(parent);
    if (fileExists(manifestPath)) {
      const cfg = readJson(manifestPath, null);
      if (cfg && cfg.mode === "multi-repo") {
        return parent;
      }
    }
    current = parent;
  }
  return null;
}

export function buildMultiRepoSummaryMarkdown(workspaceName, repoResults) {
  const generatedAt = new Date().toISOString();
  const totalFiles = repoResults.reduce((s, r) => s + (r.analysisResult?.fileCount || 0), 0);
  const totalLines = repoResults.reduce((s, r) => s + (r.analysisResult?.totalLines || 0), 0);
  const totalTests = repoResults.reduce((s, r) => s + (r.analysisResult?.testFileCount || 0), 0);

  const lines = [
    `# Multi-Repo Workspace Summary — ${workspaceName}`,
    "",
    `_Generated on ${generatedAt} across ${repoResults.length} repositories._`,
    "",
    "## Workspace Totals",
    `- **Repositories**: ${repoResults.length}`,
    `- **Total Code & Config Files**: ${totalFiles}`,
    `- **Total Lines of Code**: ${totalLines.toLocaleString("en-US")}`,
    `- **Total Test Files**: ${totalTests}`,
    "",
    "## Repository Map",
    ""
  ];

  for (const r of repoResults) {
    const stacks = r.detection?.stacks?.join(", ") || "polyglot";
    const frameworks = r.detection?.frameworks?.join(", ") || "none";
    const packs = (r.manifest?.enabledPlugins || []).map((p) => `\`${p}\``).join(", ") || "none";
    const fileCount = r.analysisResult?.fileCount ?? 0;
    const lineCount = r.analysisResult?.totalLines ?? 0;
    const testCount = r.analysisResult?.testFileCount ?? 0;

    lines.push(`### \`${r.relPath}/\` (${r.name})`);
    lines.push(`- **Stacks**: ${stacks} | **Frameworks**: ${frameworks}`);
    lines.push(`- **Files**: ${fileCount} files (${lineCount} lines, ${testCount} tests)`);
    lines.push(`- **Enabled Packs**: ${packs}`);
    lines.push(`- **Repo Summary**: \`${r.relPath}/.agentic/context/CODEBASE_SUMMARY.md\``);
    lines.push(`- **Repo Memory**: \`${r.relPath}/.agentic/memory/rules.json\``);
    if (r.prHarvestResult?.ok) {
      lines.push(
        `- **PR History**: ${r.prHarvestResult.prsInspected} PR(s) harvested (${r.prHarvestResult.candidateCount} feedback item(s)) -> \`${r.relPath}/.agentic/memory/PR_HISTORY_REVIEW.md\``
      );
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function buildCompactWorkspaceMap(workspaceManifest) {
  if (!workspaceManifest || workspaceManifest.mode !== "multi-repo" || !Array.isArray(workspaceManifest.repos)) {
    return "";
  }
  const lines = [
    "## Multi-Repo Workspace Map",
    "",
    `_Full cross-repo inventory: \`.agentic/context/CODEBASE_SUMMARY.md\` (${workspaceManifest.repos.length} repositories). Always branch and open PRs inside the specific child repo(s) you modify._`,
    ""
  ];
  for (const r of workspaceManifest.repos) {
    const stacks = r.stacks?.length ? r.stacks.join(", ") : "polyglot";
    const packs = r.enabledPlugins?.length ? r.enabledPlugins.map((p) => `\`${p}\``).join(", ") : "core";
    lines.push(
      `- **\`${r.relPath}/\`** (${stacks}; ${r.fileCount || 0} files) — packs: ${packs} | summary: \`${r.relPath}/.agentic/context/CODEBASE_SUMMARY.md\``
    );
  }
  return lines.join("\n");
}

export function saveWorkspaceManifest(rootDir, manifest) {
  writeJson(getWorkspaceManifestPath(rootDir), manifest);
  return manifest;
}

export function writeMultiRepoSummary(rootDir, workspaceName, repoResults) {
  const summaryPath = path.join(path.resolve(rootDir), ".agentic", "context", "CODEBASE_SUMMARY.md");
  const md = buildMultiRepoSummaryMarkdown(workspaceName, repoResults);
  writeText(summaryPath, md);
  return summaryPath;
}
