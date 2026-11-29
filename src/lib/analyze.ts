import fs from "node:fs";
import path from "node:path";
import { ensureDir, fileExists, readText, toPosixPath, writeJson, writeText } from "./fs-utils.ts";
import type { CodebaseIndex, CodeFileEntry, DirectorySummary } from "./types.ts";

const IGNORED_DIRS = new Set([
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
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  "coverage",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".venv",
  "venv",
  "target",
  "vendor",
  ".idea",
  ".vscode"
]);

const IGNORED_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "Cargo.lock",
  "poetry.lock",
  "uv.lock",
  "go.sum"
]);

const CODE_EXTENSIONS = new Map<string, string>([
  [".js", "javascript"],
  [".mjs", "javascript"],
  [".cjs", "javascript"],
  [".jsx", "javascript"],
  [".ts", "typescript"],
  [".mts", "typescript"],
  [".cts", "typescript"],
  [".tsx", "typescript"],
  [".py", "python"],
  [".go", "go"],
  [".rs", "rust"],
  [".java", "java"],
  [".kt", "kotlin"],
  [".cs", "csharp"],
  [".rb", "ruby"],
  [".php", "php"],
  [".swift", "swift"],
  [".c", "c"],
  [".cpp", "cpp"],
  [".h", "c-header"],
  [".hpp", "cpp-header"],
  [".sql", "sql"],
  [".prisma", "prisma"],
  [".graphql", "graphql"],
  [".gql", "graphql"],
  [".vue", "vue"],
  [".svelte", "svelte"],
  [".sh", "shell"],
  [".ps1", "powershell"],
  [".yaml", "yaml"],
  [".yml", "yaml"],
  [".toml", "toml"],
  [".json", "json"],
  [".css", "css"],
  [".scss", "scss"],
  [".html", "html"]
]);

const MAX_FILE_READ_BYTES = 256 * 1024;

function isTestFile(relPath: string): boolean {
  return /(^|\/)(__tests__|tests?|specs?)\//i.test(relPath) || /\.(test|spec)\.[^.]+$/i.test(relPath);
}

function extractLeadingDoc(content: string): string {
  const trimmed = content.replace(/^#!.*\r?\n/, "").trimStart();

  const blockMatch = trimmed.match(/^\/\*\*?([\s\S]*?)\*\//);
  if (blockMatch) {
    const cleaned = blockMatch[1]
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*\*\s?/, "").trim())
      .filter((l) => l && !l.startsWith("@"))
      .slice(0, 2)
      .join(" ");
    if (cleaned) return cleaned.slice(0, 180);
  }

  const pyDocMatch = trimmed.match(/^(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')/);
  if (pyDocMatch) {
    const cleaned = (pyDocMatch[1] || pyDocMatch[2] || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(" ");
    if (cleaned) return cleaned.slice(0, 180);
  }

  const lineComments: string[] = [];
  for (const line of trimmed.split(/\r?\n/).slice(0, 5)) {
    const m = line.match(/^\s*(?:\/\/|#)\s?(.*)$/);
    if (m && m[1].trim()) {
      lineComments.push(m[1].trim());
    } else if (line.trim()) {
      break;
    }
  }
  if (lineComments.length > 0) {
    return lineComments.slice(0, 2).join(" ").slice(0, 180);
  }

  return "";
}

function extractSymbolsAndImports(content: string, lang: string): { symbols: string[]; imports: string[] } {
  const symbols = new Set<string>();
  const imports = new Set<string>();

  if (lang === "javascript" || lang === "typescript" || lang === "vue" || lang === "svelte") {
    for (const m of content.matchAll(
      /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g
    )) {
      symbols.add(m[1]);
    }
    for (const m of content.matchAll(/module\.exports(?:\.([A-Za-z_$][\w$]*))?\s*=/g)) {
      if (m[1]) symbols.add(m[1]);
    }
    for (const m of content.matchAll(/(?:import\s+[\s\S]*?\s+from\s+|require\s*\(\s*)["']([^"']+)["']/g)) {
      imports.add(m[1]);
    }
    for (const m of content.matchAll(/\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/gi)) {
      symbols.add(`${m[1].toUpperCase()} ${m[2]}`);
    }
  } else if (lang === "python") {
    for (const m of content.matchAll(/^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/gm)) {
      if (!m[1].startsWith("_")) symbols.add(m[1]);
    }
    for (const m of content.matchAll(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
      imports.add(m[1] || m[2]);
    }
    for (const m of content.matchAll(/@(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/gi)) {
      symbols.add(`${m[1].toUpperCase()} ${m[2]}`);
    }
  } else if (lang === "go") {
    for (const m of content.matchAll(/^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)/gm)) {
      symbols.add(m[1]);
    }
    for (const m of content.matchAll(/^type\s+([A-Z]\w*)\s+(?:struct|interface)/gm)) {
      symbols.add(m[1]);
    }
  } else if (lang === "rust") {
    for (const m of content.matchAll(/\bpub\s+(?:async\s+)?(?:fn|struct|enum|trait|mod)\s+([A-Za-z_]\w*)/g)) {
      symbols.add(m[1]);
    }
  } else if (lang === "prisma") {
    for (const m of content.matchAll(/^\s*(?:model|enum)\s+([A-Za-z_]\w*)/gm)) {
      symbols.add(m[1]);
    }
  } else if (lang === "sql") {
    for (const m of content.matchAll(/\bCREATE\s+(?:TABLE|VIEW|FUNCTION|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][\w."]*)/gi)) {
      symbols.add(m[1]);
    }
  } else if (lang === "java" || lang === "kotlin" || lang === "csharp") {
    for (const m of content.matchAll(/\b(?:public|internal)\s+(?:static\s+)?(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/g)) {
      symbols.add(m[1]);
    }
  }

  return {
    symbols: [...symbols].slice(0, 12),
    imports: [...imports].slice(0, 10)
  };
}

function detectConventions(root: string, files: CodeFileEntry[]): string[] {
  const conventions: string[] = [];

  const configChecks: [string, string][] = [
    [".eslintrc", "ESLint configured"],
    [".eslintrc.json", "ESLint configured"],
    ["eslint.config.js", "ESLint flat config"],
    ["eslint.config.mjs", "ESLint flat config"],
    [".prettierrc", "Prettier formatting configured"],
    ["prettier.config.js", "Prettier formatting configured"],
    ["biome.json", "Biome linter/formatter configured"],
    ["tsconfig.json", "TypeScript compiler config present"],
    [".editorconfig", "EditorConfig rules present"],
    ["ruff.toml", "Ruff Python linter configured"],
    ["pyproject.toml", "Python project configured via pyproject.toml"]
  ];

  for (const [cfgFile, label] of configChecks) {
    if (fileExists(path.join(root, cfgFile))) {
      conventions.push(label);
    }
  }

  const jsFiles = files.filter((f) => f.language === "javascript" || f.language === "typescript");
  if (jsFiles.length > 0) {
    const mjsCount = jsFiles.filter((f) => f.path.endsWith(".mjs") || f.path.endsWith(".ts")).length;
    const esmImports = jsFiles.filter((f) => f.usesEsm).length;
    const cjsRequires = jsFiles.filter((f) => f.usesCjs).length;
    if (mjsCount > 0 || esmImports > cjsRequires) {
      conventions.push("Module style: ES Modules (`import`/`export`)");
    } else if (cjsRequires > 0) {
      conventions.push("Module style: CommonJS (`require`/`module.exports`)");
    }
  }

  const testFiles = files.filter((f) => f.isTest);
  if (testFiles.length > 0) {
    const testPatterns = new Set(
      testFiles.map((f) => {
        if (f.path.includes(".spec.")) return "*.spec.*";
        if (f.path.includes(".test.")) return "*.test.*";
        if (f.path.startsWith("test/") || f.path.startsWith("tests/")) return "tests/ directory";
        return "co-located tests";
      })
    );
    conventions.push(`Test layout: ${[...testPatterns].join(", ")} (${testFiles.length} test file(s))`);
  }

  return [...new Set(conventions)];
}

function walkCodeFiles(rootDir: string, currentDir = rootDir, results: CodeFileEntry[] = []): CodeFileEntry[] {
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkCodeFiles(rootDir, path.join(currentDir, entry.name), results);
      continue;
    }

    if (!entry.isFile()) continue;
    if (IGNORED_FILES.has(entry.name)) continue;

    const fullPath = path.join(currentDir, entry.name);
    const relPath = toPosixPath(path.relative(rootDir, fullPath));
    const ext = path.extname(entry.name).toLowerCase();
    const isDockerfile = entry.name === "Dockerfile" || entry.name.startsWith("Dockerfile.");
    const language = isDockerfile ? "dockerfile" : CODE_EXTENSIONS.get(ext);
    if (!language) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }

    if (stat.size > MAX_FILE_READ_BYTES) {
      results.push({
        path: relPath,
        directory: toPosixPath(path.dirname(relPath)),
        language,
        bytes: stat.size,
        lines: null,
        isTest: isTestFile(relPath),
        doc: "Large file (skipped full parse)",
        symbols: [],
        imports: [],
        usesEsm: false,
        usesCjs: false
      });
      continue;
    }

    const content = readText(fullPath, "");
    const lines = content ? content.split(/\r?\n/).length : 0;
    const doc = extractLeadingDoc(content);
    const { symbols, imports } = extractSymbolsAndImports(content, language);

    results.push({
      path: relPath,
      directory: toPosixPath(path.dirname(relPath)),
      language,
      bytes: stat.size,
      lines,
      isTest: isTestFile(relPath),
      doc,
      symbols,
      imports,
      usesEsm: /\bimport\s+.*\bfrom\b|\bexport\s+(?:default|const|function|class|async|interface|type)\b/.test(content),
      usesCjs: /\brequire\s*\(|module\.exports\b/.test(content)
    });
  }

  return results;
}

export function getCodebaseContextPaths(targetDir: string): {
  ctxDir: string;
  indexFile: string;
  summaryFile: string;
} {
  const ctxDir = path.join(path.resolve(targetDir), ".agentic", "context");
  return {
    ctxDir,
    indexFile: path.join(ctxDir, "codebase-index.json"),
    summaryFile: path.join(ctxDir, "CODEBASE_SUMMARY.md")
  };
}

export function buildCodebaseSummaryMarkdown(index: CodebaseIndex): string {
  const lines = [
    `# Codebase Summary — ${index.projectName}`,
    "",
    `_Generated automatically on ${index.generatedAt} by inspecting every source file in the repository._`,
    "",
    "## Overview",
    `- **Total Code & Config Files Inspected**: ${index.totals.fileCount}`,
    `- **Total Lines of Code**: ${index.totals.totalLines.toLocaleString("en-US")}`,
    `- **Test Files**: ${index.totals.testFileCount}`,
    `- **Languages**: ${
      Object.entries(index.byLanguage)
        .sort((a, b) => b[1] - a[1])
        .map(([lang, count]) => `${lang} (${count})`)
        .join(", ") || "none detected"
    }`,
    ""
  ];

  if (index.conventions.length > 0) {
    lines.push("## Detected Conventions & Tooling");
    for (const c of index.conventions) {
      lines.push(`- ${c}`);
    }
    lines.push("");
  }

  lines.push("## Directory Architecture");
  const sortedDirs = Object.entries(index.byDirectory).sort((a, b) => a[0].localeCompare(b[0]));
  if (sortedDirs.length === 0) {
    lines.push("- _No source files found yet._");
  } else {
    for (const [dirName, info] of sortedDirs) {
      lines.push(
        `- \`${dirName === "." ? "/" : `${dirName}/`}\` — ${info.fileCount} file(s), ${info.lines} lines (${info.languages.join(", ")})`
      );
    }
  }
  lines.push("");

  lines.push("## File-by-File Inventory");
  if (index.files.length === 0) {
    lines.push("_No code files found._");
  } else {
    const grouped = new Map<string, CodeFileEntry[]>();
    for (const f of index.files) {
      const dir = f.directory || ".";
      if (!grouped.has(dir)) grouped.set(dir, []);
      grouped.get(dir)!.push(f);
    }

    for (const [dir, dirFiles] of [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`### \`${dir === "." ? "/" : `${dir}/`}\``);
      for (const f of dirFiles.sort((a, b) => a.path.localeCompare(b.path))) {
        const lineStr = f.lines !== null ? `${f.lines}L` : `${Math.round(f.bytes / 1024)}KB`;
        const tags = [f.language, lineStr, f.isTest ? "test" : null].filter(Boolean).join(", ");
        const symPart = f.symbols.length > 0 ? ` — exports/symbols: \`${f.symbols.join("`, `")}\`` : "";
        const docPart = f.doc ? ` — ${f.doc}` : "";
        lines.push(`- **\`${f.path}\`** _(${tags})_${symPart}${docPart}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function buildCompactArchitectureDigest(index: CodebaseIndex | null, maxChars = 1600): string {
  if (!index || !index.totals || index.totals.fileCount === 0) {
    return "";
  }
  const langs = Object.entries(index.byLanguage || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([l, c]) => `${l} (${c})`)
    .join(", ");

  const lines = [
    "## Codebase Map & Summary",
    "",
    `_Full file-by-file inventory: \`.agentic/context/CODEBASE_SUMMARY.md\` (${index.totals.fileCount} files, ${index.totals.totalLines} lines, ${index.totals.testFileCount} test files)._`,
    `- **Languages**: ${langs}`
  ];

  if (index.conventions?.length) {
    lines.push(`- **Conventions**: ${index.conventions.slice(0, 5).join("; ")}`);
  }

  const dirs = Object.entries(index.byDirectory || {})
    .sort((a, b) => b[1].fileCount - a[1].fileCount)
    .slice(0, 10);
  if (dirs.length > 0) {
    lines.push("- **Key Directories**:");
    for (const [d, info] of dirs) {
      const candidate = `  - \`${d === "." ? "/" : `${d}/`}\`: ${info.fileCount} files (${info.languages.join(", ")})`;
      if (lines.join("\n").length + candidate.length > maxChars) break;
      lines.push(candidate);
    }
  }

  return lines.join("\n");
}

export interface AnalyzeCodebaseResult extends CodebaseIndex {
  summaryFile: string;
  indexFile: string;
  summaryMarkdown: string;
}

export function analyzeCodebase(targetDir: string, options: { dryRun?: boolean } = {}): AnalyzeCodebaseResult {
  const root = path.resolve(targetDir);
  const dryRun = Boolean(options.dryRun);
  const files = walkCodeFiles(root).sort((a, b) => a.path.localeCompare(b.path));

  const byLanguage: Record<string, number> = {};
  const byDirectory = new Map<string, { fileCount: number; lines: number; languages: Set<string> }>();
  let totalLines = 0;
  let testFileCount = 0;

  for (const f of files) {
    byLanguage[f.language] = (byLanguage[f.language] || 0) + 1;
    totalLines += f.lines || 0;
    if (f.isTest) testFileCount += 1;

    const dir = f.directory || ".";
    if (!byDirectory.has(dir)) {
      byDirectory.set(dir, { fileCount: 0, lines: 0, languages: new Set<string>() });
    }
    const bucket = byDirectory.get(dir)!;
    bucket.fileCount += 1;
    bucket.lines += f.lines || 0;
    bucket.languages.add(f.language);
  }

  const normalizedDirs: Record<string, DirectorySummary> = {};
  for (const [dir, info] of byDirectory.entries()) {
    normalizedDirs[dir] = {
      fileCount: info.fileCount,
      lines: info.lines,
      languages: [...info.languages].sort()
    };
  }

  const index: CodebaseIndex = {
    version: "1.0.0",
    projectName: path.basename(root),
    root,
    generatedAt: new Date().toISOString(),
    totals: {
      fileCount: files.length,
      totalLines,
      testFileCount
    },
    byLanguage,
    byDirectory: normalizedDirs,
    conventions: detectConventions(root, files),
    files
  };

  const summaryMarkdown = buildCodebaseSummaryMarkdown(index);
  const paths = getCodebaseContextPaths(root);

  if (!dryRun) {
    ensureDir(paths.ctxDir);
    writeJson(paths.indexFile, index);
    writeText(paths.summaryFile, summaryMarkdown);
  }

  return {
    ...index,
    summaryFile: paths.summaryFile,
    indexFile: paths.indexFile,
    summaryMarkdown
  };
}
