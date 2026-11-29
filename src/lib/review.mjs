import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { analyzeCodebase } from "./analyze.mjs";
import { ensureDir, fileExists, readText, toPosixPath, writeJson } from "./fs-utils.mjs";
import { loadMergedRules, queryRules } from "./memory.mjs";

const SECRET_PATTERNS = [
  { id: "secret-private-key", label: "Private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { id: "secret-github-token", label: "GitHub token", regex: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { id: "secret-aws-key", label: "AWS access key ID", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "secret-openai-key", label: "OpenAI/Anthropic API key", regex: /\b(?:sk-[A-Za-z0-9]{24,}|sk-ant-[A-Za-z0-9\-_]{20,})\b/ },
  { id: "secret-generic-assignment", label: "Hardcoded secret assignment", regex: /\b(?:api_key|apiKey|secret_key|secretKey|access_token|private_key)\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/ }
];

const STANDARD_CHECKS = [
  {
    id: "merge-conflict-marker",
    severity: "blocker",
    label: "Unresolved Git merge conflict marker",
    regex: /^(?:<{7}|={7}|>{7})(?:\s|$)/
  },
  {
    id: "debugger-statement",
    severity: "blocker",
    label: "Leftover debugger statement",
    codeOnly: true,
    regex: /^\s*debugger\s*;?\s*$/
  },
  {
    id: "ts-any-usage",
    severity: "warning",
    label: "Avoid introducing `any` types without rationale",
    extensions: [".ts", ".tsx", ".mts", ".cts"],
    regex: /(?::\s*any\b|\bas\s+any\b|<any>)/
  },
  {
    id: "lint-or-ts-disable",
    severity: "warning",
    label: "Linter or TypeScript suppression directive (ensure rationale is documented)",
    codeOnly: true,
    regex: /(?:eslint-disable|@ts-ignore|@ts-nocheck|#\s*type:\s*ignore|#\s*noqa\b)/
  }
];

const CODE_EXTS = new Set([
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts",
  ".py", ".go", ".rs", ".java", ".kt", ".cs", ".rb", ".php", ".vue", ".svelte"
]);

function isTestPath(relPath) {
  return /(^|\/)(__tests__|tests?|specs?)\//i.test(relPath) || /\.(test|spec)\.[^.]+$/i.test(relPath);
}

function tryGit(args, cwd) {
  try {
    const out = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { ok: true, stdout: out.trim() };
  } catch (err) {
    return { ok: false, error: err.stderr ? String(err.stderr).trim() : err.message };
  }
}

function getChangedFilesFromGit(root) {
  const isRepo = tryGit(["rev-parse", "--is-inside-work-tree"], root);
  if (!isRepo.ok || isRepo.stdout !== "true") {
    return { isGitRepo: false, branch: null, files: [] };
  }

  const branchRes = tryGit(["rev-parse", "--abbrev-ref", "HEAD"], root);
  const branch = branchRes.ok ? branchRes.stdout : null;

  const statusRes = tryGit(["status", "--porcelain"], root);
  const changed = new Set();

  if (statusRes.ok && statusRes.stdout) {
    for (const line of statusRes.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const rawPath = line.slice(3).trim();
      const arrowIdx = rawPath.indexOf(" -> ");
      const finalPath = arrowIdx !== -1 ? rawPath.slice(arrowIdx + 4).trim() : rawPath;
      changed.add(toPosixPath(finalPath.replace(/^"|"$/g, "")));
    }
  }

  // Also include files committed on current feature branch ahead of main/master if working tree is clean
  if (changed.size === 0 && branch && !["main", "master"].includes(branch)) {
    for (const base of ["main", "master", "origin/main", "origin/master"]) {
      const diffRes = tryGit(["diff", "--name-only", `${base}...HEAD`], root);
      if (diffRes.ok && diffRes.stdout) {
        for (const p of diffRes.stdout.split(/\r?\n/).filter(Boolean)) {
          changed.add(toPosixPath(p.trim()));
        }
        break;
      }
    }
  }

  return {
    isGitRepo: true,
    branch,
    files: [...changed].filter((rel) => fileExists(path.join(root, rel)))
  };
}

function scanFileForFindings(root, relPath) {
  const fullPath = path.join(root, relPath);
  const ext = path.extname(relPath).toLowerCase();
  const isCode = CODE_EXTS.has(ext);
  const isTest = isTestPath(relPath);
  const findings = [];

  if (/(^|\/)\.env(?:\..+)?$/i.test(relPath) && !/\.env\.(example|sample|template)$/i.test(relPath)) {
    findings.push({
      severity: "blocker",
      ruleId: "secret-env-file",
      file: relPath,
      line: 1,
      message: "Environment secret file (`.env`) should not be committed."
    });
    return findings;
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return findings;
  }
  if (!stat.isFile() || stat.size > 512 * 1024) return findings;

  const content = readText(fullPath, "");
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNum = i + 1;

    // Skip secret/pattern self-definitions inside review engine or test fixtures
    const isReviewSelfOrTest = relPath.endsWith("src/lib/review.mjs") || isTest;

    if (!isReviewSelfOrTest) {
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(line)) {
          findings.push({
            severity: "blocker",
            ruleId: pat.id,
            file: relPath,
            line: lineNum,
            message: `Potential ${pat.label} detected — remove secrets before committing.`
          });
        }
      }
    }

    for (const check of STANDARD_CHECKS) {
      if (check.codeOnly && !isCode) continue;
      if (check.extensions && !check.extensions.includes(ext)) continue;
      if (isReviewSelfOrTest && check.id !== "merge-conflict-marker") continue;
      if (check.regex.test(line)) {
        findings.push({
          severity: check.severity,
          ruleId: check.id,
          file: relPath,
          line: lineNum,
          message: check.label
        });
      }
    }
  }

  // Flag suspicious silent empty catch blocks (catch {} or catch (e) {}) without any comment in source code
  if (isCode && !isTest && !relPath.endsWith("src/lib/review.mjs")) {
    for (let i = 0; i < lines.length; i += 1) {
      if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(lines[i])) {
        findings.push({
          severity: "warning",
          ruleId: "empty-catch-block",
          file: relPath,
          line: i + 1,
          message: "Empty catch block swallows errors silently; log, handle, or add an explicit comment explaining why ignoring is safe."
        });
      }
    }
  }

  return findings;
}

/**
 * Runs an automated pre-commit code review checking standards, secrets, branch hygiene,
 * test coverage, AGENTS.md budget, and applicable Learned Rules for every changed file.
 */
export function runPreCommitReview(targetDir, toolkitRoot, options = {}) {
  const root = path.resolve(targetDir);
  const scanAll = Boolean(options.all);
  const dryRun = Boolean(options.dryRun);
  const findings = [];

  const gitInfo = getChangedFilesFromGit(root);

  // 1. Branch safety check (GR-001)
  if (gitInfo.isGitRepo && (gitInfo.branch === "main" || gitInfo.branch === "master")) {
    findings.push({
      severity: "blocker",
      ruleId: "GR-001",
      file: ".git/HEAD",
      line: 1,
      message: `Currently on protected branch '${gitInfo.branch}'. Create an 'agent/<slug>' feature branch before committing and opening a PR.`
    });
  }

  // 2. Determine files to review (changed files in git, or full codebase when --all / non-git)
  let filesToReview = gitInfo.files;
  let reviewScope = "git-diff";
  if (scanAll || !gitInfo.isGitRepo || filesToReview.length === 0) {
    const analysis = analyzeCodebase(root, { dryRun: true });
    filesToReview = analysis.files.map((f) => f.path);
    reviewScope = scanAll ? "full-codebase" : !gitInfo.isGitRepo ? "non-git-codebase" : "clean-tree-full-scan";
  }

  // 3. Run file-level security & standards checks
  for (const relPath of filesToReview) {
    findings.push(...scanFileForFindings(root, relPath));
  }

  // 4. Regression test coverage check (GR-003) on diff reviews
  if (reviewScope === "git-diff" && filesToReview.length > 0) {
    const touchedProdCode = filesToReview.filter(
      (f) => CODE_EXTS.has(path.extname(f).toLowerCase()) && !isTestPath(f)
    );
    const touchedTests = filesToReview.filter((f) => isTestPath(f));
    if (touchedProdCode.length > 0 && touchedTests.length === 0) {
      findings.push({
        severity: "warning",
        ruleId: "GR-003",
        file: touchedProdCode[0],
        line: 1,
        message: `${touchedProdCode.length} source file(s) modified with no test files updated. Confirm whether a unit/regression test is required before committing.`
      });
    }
  }

  // 5. AGENTS.md context budget & memory sync check
  const agentsMdPath = path.join(root, "AGENTS.md");
  if (fileExists(agentsMdPath)) {
    const bytes = Buffer.byteLength(readText(agentsMdPath), "utf8");
    if (bytes > 24000) {
      findings.push({
        severity: "blocker",
        ruleId: "budget-agents-md",
        file: "AGENTS.md",
        line: 1,
        message: `AGENTS.md is ${bytes} bytes, exceeding the 24,000-byte rule cap. Run the memory-curator skill to consolidate rules.`
      });
    } else if (bytes > 20000) {
      findings.push({
        severity: "warning",
        ruleId: "budget-agents-md",
        file: "AGENTS.md",
        line: 1,
        message: `AGENTS.md is ${bytes} bytes (approaching the 24,000-byte rule cap). Consider running memory-curator soon.`
      });
    }
  }

  if (
    reviewScope === "git-diff" &&
    filesToReview.includes(".agentic/memory/rules.json") &&
    !filesToReview.includes("AGENTS.md")
  ) {
    findings.push({
      severity: "warning",
      ruleId: "GR-002",
      file: ".agentic/memory/rules.json",
      line: 1,
      message: "`.agentic/memory/rules.json` changed without updating `AGENTS.md`. Run `agentic sync` before committing."
    });
  }

  // 6. Query applicable Learned Rules for all reviewed files
  const merged = loadMergedRules(root, toolkitRoot);
  const applicableRules =
    filesToReview.length > 0
      ? queryRules(merged.allActive, { paths: filesToReview })
      : merged.allActive;

  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity === "warning");

  const report = {
    ok: blockers.length === 0,
    root,
    reviewedAt: new Date().toISOString(),
    reviewScope,
    branch: gitInfo.branch,
    filesReviewedCount: filesToReview.length,
    filesReviewed: filesToReview,
    summary: {
      blockers: blockers.length,
      warnings: warnings.length,
      applicableLearnedRules: applicableRules.length
    },
    findings,
    applicableRules: applicableRules.map((r) => ({
      id: r.id,
      category: r.category,
      title: r.title,
      rule: r.rule,
      scope: r.scope
    }))
  };

  if (!dryRun) {
    const outDir = path.join(root, ".agentic", "context");
    ensureDir(outDir);
    writeJson(path.join(outDir, "last-review.json"), report);
  }

  return report;
}
