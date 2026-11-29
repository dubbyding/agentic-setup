import fs from "node:fs";
import path from "node:path";
import { fileExists, readJson, toPosixPath, writeJson, writeText } from "./fs-utils.ts";
import type { ProjectDetection, ProjectManifest, WorkspaceManifest, WorkspaceRepoRef } from "./types.ts";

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

export function getWorkspaceManifestPath(targetDir: string): string {
  return path.join(path.resolve(targetDir), ".agentic", "workspace.json");
}

function scanChildGitRepos(
  rootDir: string,
  currentDir = rootDir,
  depth = 0,
  maxDepth = 2,
  found: WorkspaceRepoRef[] = []
): WorkspaceRepoRef[] {
  if (depth > maxDepth) return found;
  let entries: fs.Dirent[] = [];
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
      continue;
    }

    if (depth + 1 < maxDepth) {
      scanChildGitRepos(rootDir, fullPath, depth + 1, maxDepth, found);
    }
  }

  return found;
}

export interface DetectTopologyOptions {
  repos?: string[];
  forceMultiRepo?: boolean;
  redetect?: boolean;
}

export interface WorkspaceTopology {
  mode: "single" | "multi-repo";
  root: string;
  repos: WorkspaceRepoRef[];
}

export function detectWorkspaceTopology(targetDir: string, options: DetectTopologyOptions = {}): WorkspaceTopology {
  const root = path.resolve(targetDir);
  const manifestPath = getWorkspaceManifestPath(root);

  if (Array.isArray(options.repos) && options.repos.length > 0) {
    const resolved: WorkspaceRepoRef[] = options.repos
      .map((r) => path.resolve(root, r))
      .filter((abs) => fileExists(abs))
      .map((abs) => ({
        name: path.basename(abs),
        relPath: toPosixPath(path.relative(root, abs)),
        absPath: abs
      }));
    return { mode: "multi-repo", root, repos: resolved };
  }

  if (!options.redetect && fileExists(manifestPath)) {
    const existing = readJson<WorkspaceManifest | null>(manifestPath, null);
    if (existing && existing.mode === "multi-repo" && Array.isArray(existing.repos)) {
      const repos: WorkspaceRepoRef[] = existing.repos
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

  if (fileExists(path.join(root, ".git")) && !options.forceMultiRepo) {
    return { mode: "single", root, repos: [] };
  }

  const childRepos = scanChildGitRepos(root).sort((a, b) => a.relPath.localeCompare(b.relPath));
  if (childRepos.length >= 1) {
    return { mode: "multi-repo", root, repos: childRepos };
  }

  return { mode: "single", root, repos: [] };
}

export function findParentWorkspaceRoot(targetDir: string): string | null {
  let current = path.resolve(targetDir);
  for (let i = 0; i < 2; i += 1) {
    const parent = path.dirname(current);
    if (!parent || parent === current) break;
    const manifestPath = getWorkspaceManifestPath(parent);
    if (fileExists(manifestPath)) {
      const cfg = readJson<WorkspaceManifest | null>(manifestPath, null);
      if (cfg && cfg.mode === "multi-repo") {
        return parent;
      }
    }
    current = parent;
  }
  return null;
}

export interface MultiRepoChildSummaryInput {
  name: string;
  relPath: string;
  detection?: ProjectDetection;
  manifest?: ProjectManifest;
  analysisResult?: {
    fileCount: number;
    totalLines: number;
    testFileCount: number;
  } | null;
  prHarvestResult?: {
    ok: boolean;
    prsInspected: number;
    candidateCount: number;
  };
}

export function buildMultiRepoSummaryMarkdown(
  workspaceName: string,
  repoResults: MultiRepoChildSummaryInput[]
): string {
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

export function buildCompactWorkspaceMap(workspaceManifest: WorkspaceManifest | null): string {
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

export function saveWorkspaceManifest(rootDir: string, manifest: WorkspaceManifest): WorkspaceManifest {
  writeJson(getWorkspaceManifestPath(rootDir), manifest);
  return manifest;
}

export function writeMultiRepoSummary(
  rootDir: string,
  workspaceName: string,
  repoResults: MultiRepoChildSummaryInput[]
): string {
  const summaryPath = path.join(path.resolve(rootDir), ".agentic", "context", "CODEBASE_SUMMARY.md");
  const md = buildMultiRepoSummaryMarkdown(workspaceName, repoResults);
  writeText(summaryPath, md);
  return summaryPath;
}
