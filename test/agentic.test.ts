import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { parseArgs, TOOLKIT_ROOT } from "../src/cli.ts";
import { resolveAgentRoster, setAgentModelOverride } from "../src/lib/agents.ts";
import { analyzeCodebase } from "../src/lib/analyze.ts";
import { detectProjectStack } from "../src/lib/detect.ts";
import { initProject } from "../src/lib/init.ts";
import { installGlobal } from "../src/lib/install-global.ts";
import {
  addLearnedRule,
  compileLearnedRulesMarkdown,
  deprecateRule,
  getLocalMemoryPaths,
  loadMergedRules,
  queryRules,
  reinforceRule
} from "../src/lib/memory.ts";
import { buildPluginDiscoveryPlan, installExternalPluginPack } from "../src/lib/plugins.ts";
import {
  buildFixSummaryMarkdown,
  buildPrHistoryReviewMarkdown,
  extractReviewCandidates
} from "../src/lib/pr.ts";
import { runPreCommitReview } from "../src/lib/review.ts";
import { syncProject, syncWorkspaceOrProject } from "../src/lib/sync.ts";
import type { LearnedRule } from "../src/lib/types.ts";

function makeTempDir(prefix = "agentic-test-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("detectProjectStack identifies TypeScript/React/Next.js and Python stacks", () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "demo-app",
        dependencies: { next: "15.0.0", react: "19.0.0" },
        devDependencies: { typescript: "5.7.0", vitest: "2.0.0" },
        scripts: { lint: "eslint .", typecheck: "tsc --noEmit", test: "vitest run" }
      })
    );
    fs.writeFileSync(path.join(dir, "pyproject.toml"), "[project]\ndependencies = ['fastapi', 'pytest', 'ruff']\n");
    fs.writeFileSync(path.join(dir, "Dockerfile"), "FROM node:22-alpine\n");

    const detected = detectProjectStack(dir);
    assert.ok(detected.stacks.includes("typescript"));
    assert.ok(detected.stacks.includes("python"));
    assert.ok(detected.frameworks.includes("nextjs"));
    assert.ok(detected.frameworks.includes("fastapi"));
    assert.ok(detected.tools.includes("docker"));
    assert.ok(detected.verificationCommands.includes("npm run lint"));
    assert.ok(detected.verificationCommands.includes("pytest"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("initProject & syncProject scaffold all agent configs and preserve custom user notes", () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "sample-ts", devDependencies: { typescript: "5.0.0" }, scripts: { test: "node --test" } })
    );
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# My Custom Project\n\nKeep this custom architecture note.\n");

    const initRes = initProject(dir, TOOLKIT_ROOT, { skipPrs: true });
    assert.equal(initRes.mode, "single");
    assert.ok(initRes.manifest.enabledPlugins.includes("core-github-loop"));
    assert.ok(initRes.manifest.enabledPlugins.includes("typescript-node"));

    assert.ok(fs.existsSync(path.join(dir, "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(dir, "CLAUDE.md")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "skills", "task-to-pr", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "skills", "pr-review-learn", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "skills", "security-audit", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(dir, ".claude", "skills", "pr-review-learn", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(dir, ".claude", "skills", "security-audit", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "plugins", "agentic-loop", "plugin.json")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "plugins", "agentic-loop", "hooks.json")));
    assert.ok(fs.existsSync(path.join(dir, ".claude-plugin", "plugin.json")));
    assert.ok(fs.existsSync(path.join(dir, ".claude", "settings.json")));
    assert.ok(fs.existsSync(path.join(dir, ".codex", "config.toml")));
    assert.ok(fs.existsSync(path.join(dir, ".github", "pull_request_template.md")));
    assert.ok(fs.existsSync(path.join(dir, ".github", "workflows", "agentic-pr-loop.yml")));

    const agentsMd = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.ok(agentsMd.includes("Keep this custom architecture note."));
    assert.ok(agentsMd.includes("GR-001"));
    assert.ok(Buffer.byteLength(agentsMd, "utf8") < 24000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("learning memory supports add, duplicate guard, scoped query, reinforce, deprecate, and budget overflow", () => {
  const dir = makeTempDir();
  try {
    initProject(dir, TOOLKIT_ROOT, { skipPrs: true });
    const { rulesFile, reviewLogFile } = getLocalMemoryPaths(dir);

    const first = addLearnedRule(rulesFile, reviewLogFile, {
      title: "Validate API payloads with Zod at route boundaries",
      category: "architecture",
      scope: ["src/api/**"],
      tags: ["typescript", "validation"],
      rule: "Always parse incoming HTTP request bodies with a Zod schema before passing data to services.",
      rationale: "Prevents malformed inputs from reaching domain logic.",
      sourcePr: "#17"
    });
    assert.equal(first.added, true);
    if (first.added) {
      assert.equal(first.rule.id, "LR-001");
    }

    const dup = addLearnedRule(rulesFile, reviewLogFile, {
      title: "Validate API payloads with Zod at route boundaries",
      category: "architecture",
      rule: "Always parse incoming HTTP request bodies with a Zod schema before passing data to services."
    });
    assert.equal(dup.added, false);
    if (!dup.added) {
      assert.equal(dup.duplicateOf.id, "LR-001");
    }

    syncProject(dir, TOOLKIT_ROOT);
    assert.ok(fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8").includes("LR-001"));
    assert.ok(fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8").includes("LR-001"));

    const merged = loadMergedRules(dir, TOOLKIT_ROOT);
    const apiMatches = queryRules(merged.allActive, { paths: ["src/api/users.ts"], tags: ["validation"] });
    assert.equal(apiMatches.length, 1);
    assert.equal(apiMatches[0].id, "LR-001");

    const uiMatches = queryRules(merged.allActive, { paths: ["src/ui/Button.tsx"], tags: ["validation"] });
    assert.equal(uiMatches.length, 0);

    const reinforced = reinforceRule(rulesFile, reviewLogFile, "LR-001", "#18");
    assert.ok(reinforced);
    assert.equal(reinforced.timesApplied, 1);

    const dep = deprecateRule(rulesFile, reviewLogFile, "LR-001", "Switched schema library");
    assert.ok(dep);
    assert.equal(dep.status, "deprecated");

    const syntheticRules: LearnedRule[] = Array.from({ length: 40 }, (_, idx) => ({
      id: `LR-${String(idx + 1).padStart(3, "0")}`,
      title: `Rule number ${idx + 1} for stress testing context budget`,
      category: "style",
      scope: ["**/*"],
      tags: [],
      rule: "A sufficiently detailed coding rule sentence so that forty rules exceed a tight byte budget cleanly.",
      rationale: "Keeps AGENTS.md safely under the 24KB cap.",
      sourcePr: "#1",
      sourceUrl: "",
      status: "active",
      timesApplied: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z"
    }));
    const compiled = compileLearnedRulesMarkdown(syntheticRules, { maxBytes: 2500 });
    assert.ok(compiled.includes("Additional Rules (On-Demand)"));
    assert.ok(Buffer.byteLength(compiled, "utf8") < 4500);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("installGlobal populates isolated home directories for Antigravity, Claude, Codex, OpenClaw, and Hermes", () => {
  const fakeHome = makeTempDir("agentic-home-");
  try {
    const res = installGlobal(TOOLKIT_ROOT, { homeDir: fakeHome });
    assert.equal(res.targets.length, 5);
    assert.ok(fs.existsSync(path.join(fakeHome, ".gemini", "config", "skills", "pr-review-learn", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".gemini", "config", "skills", "security-audit", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".gemini", "config", "plugins", "agentic-loop", "hooks.json")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".claude", "skills", "task-to-pr", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".claude", "agents", "security-auditor.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".claude", "CLAUDE.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".codex", "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".agents", "skills", "setup-project", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".openclaw", "agentic-loop", "pr-watcher.prompt.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".hermes", "skills", "memory-curator", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(fakeHome, ".hermes", "agentic-loop", "cron-jobs.yaml")));
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test("Antigravity & Claude hooks honor JSON/stdout lifecycle contracts", () => {
  const dir = makeTempDir();
  try {
    initProject(dir, TOOLKIT_ROOT, { skipPrs: true });

    const sessionOut = execFileSync(
      process.execPath,
      [path.join(TOOLKIT_ROOT, "core", "hooks", "antigravity-session-start.mjs")],
      { input: JSON.stringify({ cwd: dir, workspacePaths: [dir] }), encoding: "utf8" }
    );
    const sessionParsed = JSON.parse(sessionOut) as {
      injectSteps: Array<{ systemMessage: { systemMessage: string } }>;
    };
    assert.ok(Array.isArray(sessionParsed.injectSteps));
    assert.ok(sessionParsed.injectSteps[0].systemMessage.systemMessage.includes("Agentic Learning Loop"));

    const askOut = execFileSync(
      process.execPath,
      [path.join(TOOLKIT_ROOT, "core", "hooks", "antigravity-pre-tool.mjs")],
      {
        input: JSON.stringify({ toolCall: { name: "run_command", args: { CommandLine: "git push origin main" } } }),
        encoding: "utf8"
      }
    );
    assert.equal((JSON.parse(askOut) as { decision: string }).decision, "ask");

    const allowOut = execFileSync(
      process.execPath,
      [path.join(TOOLKIT_ROOT, "core", "hooks", "antigravity-pre-tool.mjs")],
      {
        input: JSON.stringify({ toolCall: { name: "run_command", args: { CommandLine: "git push -u origin agent/feat" } } }),
        encoding: "utf8"
      }
    );
    assert.equal((JSON.parse(allowOut) as { decision: string }).decision, "allow");

    const claudeOut = execFileSync(
      process.execPath,
      [path.join(TOOLKIT_ROOT, "core", "hooks", "claude-session-start.mjs")],
      { input: JSON.stringify({ cwd: dir }), encoding: "utf8" }
    );
    assert.ok(claudeOut.includes("Agentic Learning Loop active"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildFixSummaryMarkdown renders addressed fixes and PR-gated learned rules", () => {
  const md = buildFixSummaryMarkdown({
    prNumber: "42",
    fixedItems: ["Switched manual JSON validation to Zod schema"],
    proposedRules: [{ id: "LR-001", category: "architecture", title: "Use Zod at API edges", rule: "Validate with Zod." }],
    verification: ["npm test"]
  });
  assert.ok(md.includes("PR #42"));
  assert.ok(md.includes("LR-001"));
  assert.ok(md.includes("`npm test`"));
});

test("analyzeCodebase inspects every source file, skips ignored dirs, and embeds map in AGENTS.md", () => {
  const dir = makeTempDir();
  try {
    fs.mkdirSync(path.join(dir, "src", "api"), { recursive: true });
    fs.mkdirSync(path.join(dir, "services"), { recursive: true });
    fs.mkdirSync(path.join(dir, "node_modules", "ignored-pkg"), { recursive: true });

    fs.writeFileSync(
      path.join(dir, "src", "api", "users.ts"),
      "/** User management route handlers */\nexport async function getUsers() { return []; }\napp.get('/users', getUsers);\n"
    );
    fs.writeFileSync(
      path.join(dir, "services", "billing.py"),
      '"""Billing invoice calculations."""\ndef compute_total(items):\n    return sum(items)\n'
    );
    fs.writeFileSync(path.join(dir, "src", "api", "users.test.ts"), "export const ok = true;\n");
    fs.writeFileSync(path.join(dir, "node_modules", "ignored-pkg", "index.js"), "module.exports = {};\n");

    const initRes = initProject(dir, TOOLKIT_ROOT, { skipPrs: true });
    assert.equal(initRes.mode, "single");
    assert.ok(initRes.analysisResult);
    assert.equal(initRes.analysisResult.fileCount, 3);
    assert.equal(initRes.analysisResult.testFileCount, 1);

    const summary = fs.readFileSync(path.join(dir, ".agentic", "context", "CODEBASE_SUMMARY.md"), "utf8");
    assert.ok(summary.includes("src/api/users.ts"));
    assert.ok(summary.includes("getUsers"));
    assert.ok(summary.includes("GET /users"));
    assert.ok(summary.includes("services/billing.py"));
    assert.ok(summary.includes("compute_total"));
    assert.ok(!summary.includes("ignored-pkg"));

    const agentsMd = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.ok(agentsMd.includes("## Codebase Map & Summary"));
    assert.ok(agentsMd.includes(".agentic/context/CODEBASE_SUMMARY.md"));

    const standalone = analyzeCodebase(dir, { dryRun: true });
    assert.equal(standalone.totals.fileCount, 4);
    assert.ok(standalone.files.some((f) => f.path === ".github/workflows/agentic-pr-loop.yml"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("extractReviewCandidates and buildPrHistoryReviewMarkdown filter noise and classify PR lessons", () => {
  const digests = [
    {
      pr: { number: 12, title: "Add user checkout endpoint", url: "https://github.com/org/repo/pull/12" },
      inlineComments: [
        { author: "reviewer", path: "src/api/checkout.ts", line: 42, body: "LGTM!" },
        { author: "dependabot[bot]", path: "package.json", line: 1, body: "Bumps dependency version safely." },
        {
          author: "reviewer",
          path: "src/api/checkout.ts",
          line: 55,
          body: "Please validate the request body with Zod schema at the route boundary and add a regression test.",
          url: "https://github.com/org/repo/pull/12#discussion_r1"
        }
      ],
      reviewSummaries: [
        {
          author: "reviewer",
          state: "CHANGES_REQUESTED",
          body: "Always sanitize SQL query parameters to prevent injection risks across repository helpers."
        }
      ]
    }
  ];

  const candidates = extractReviewCandidates(digests);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].sourcePr, "#12");
  assert.deepEqual(candidates[0].suggestedScope, ["src/api/**"]);
  assert.equal(candidates[1].suggestedCategory, "security");

  const md = buildPrHistoryReviewMarkdown({
    generatedAt: "2026-11-29T00:00:00.000Z",
    prsInspected: 1,
    candidates
  });
  assert.ok(md.includes("## PR #12 — Add user checkout endpoint"));
  assert.ok(md.includes("src/api/checkout.ts:55"));
  assert.ok(md.includes("[security]"));
});

test("multi-repo workspace initializes child repos with conditional packs and 3-tier shared memory", () => {
  const wsDir = makeTempDir("agentic-multi-");
  try {
    const feDir = path.join(wsDir, "frontend");
    const beDir = path.join(wsDir, "backend");
    fs.mkdirSync(path.join(feDir, ".git"), { recursive: true });
    fs.mkdirSync(path.join(feDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(beDir, ".git"), { recursive: true });
    fs.mkdirSync(path.join(beDir, "app"), { recursive: true });

    fs.writeFileSync(
      path.join(feDir, "package.json"),
      JSON.stringify({
        name: "web-ui",
        dependencies: { react: "19.0.0", next: "15.0.0", tailwindcss: "4.0.0" },
        devDependencies: { typescript: "5.7.0" }
      })
    );
    fs.writeFileSync(path.join(feDir, "src", "App.tsx"), "export function App() { return <main />; }\n");

    fs.writeFileSync(path.join(beDir, "pyproject.toml"), "[project]\ndependencies = ['fastapi', 'pytest', 'ruff']\n");
    fs.writeFileSync(path.join(beDir, "Dockerfile"), "FROM python:3.12-slim\n");
    fs.writeFileSync(path.join(beDir, "app", "main.py"), "def health():\n    return {'ok': True}\n");

    const res = initProject(wsDir, TOOLKIT_ROOT, { skipPrs: true });
    assert.equal(res.mode, "multi-repo");
    assert.equal(res.repoCount, 2);

    const fe = res.repos.find((r) => r.name === "frontend")!;
    const be = res.repos.find((r) => r.name === "backend")!;

    assert.ok(fe.manifest.enabledPlugins.includes("ui-ux-pro-max"));
    assert.ok(fe.manifest.enabledPlugins.includes("superpowers"));
    assert.ok(!be.manifest.enabledPlugins.includes("ui-ux-pro-max"));
    assert.ok(be.manifest.enabledPlugins.includes("python-engineering"));
    assert.ok(be.manifest.enabledPlugins.includes("containers-infra"));
    assert.ok(be.manifest.enabledPlugins.includes("openaudit-security-mcp"));
    assert.ok(be.manifest.enabledPlugins.includes("superpowers"));

    assert.ok(res.manifest.enabledPlugins.includes("caveman"));
    assert.ok(res.manifest.enabledPlugins.includes("codebase-memory-graph"));

    const wsSummary = fs.readFileSync(path.join(wsDir, ".agentic", "context", "CODEBASE_SUMMARY.md"), "utf8");
    assert.ok(wsSummary.includes("frontend/"));
    assert.ok(wsSummary.includes("backend/"));
    const rootAgents = fs.readFileSync(path.join(wsDir, "AGENTS.md"), "utf8");
    assert.ok(rootAgents.includes("## Multi-Repo Workspace Map"));

    const wsMem = getLocalMemoryPaths(wsDir);
    const addedWs = addLearnedRule(
      wsMem.rulesFile,
      wsMem.reviewLogFile,
      {
        title: "Use ISO-8601 UTC timestamps across all API contracts",
        category: "architecture",
        rule: "Always serialize dates as ISO-8601 UTC strings across frontend and backend.",
        sourcePr: "#99"
      },
      { scopeKind: "workspace" }
    );
    assert.equal(addedWs.added, true);
    if (addedWs.added) {
      assert.equal(addedWs.rule.id, "WR-001");
    }

    const syncAllRes = syncWorkspaceOrProject(wsDir, TOOLKIT_ROOT);
    assert.equal(syncAllRes.mode, "multi-repo");
    assert.equal(syncAllRes.childResults?.length, 2);
    assert.ok(fs.readFileSync(path.join(feDir, "AGENTS.md"), "utf8").includes("WR-001"));
    assert.ok(fs.readFileSync(path.join(beDir, "AGENTS.md"), "utf8").includes("WR-001"));
    assert.ok(fs.readFileSync(path.join(feDir, "AGENTS.md"), "utf8").includes("## Parent Multi-Repo Workspace"));

    const plan = buildPluginDiscoveryPlan(wsDir, TOOLKIT_ROOT, {
      repoDetections: [fe.detection, be.detection],
      isMultiRepo: true
    });
    assert.ok(plan.dynamicSearchQueries.some((q) => q.topic === "frontend-design-qa"));
    assert.ok(plan.dynamicSearchQueries.some((q) => q.topic === "code-graph-tool-reduction"));
    assert.ok(plan.dynamicSearchQueries.some((q) => q.topic === "security-audit-oss"));

    const spDry = installExternalPluginPack(feDir, TOOLKIT_ROOT, "superpowers", { dryRun: true });
    assert.equal(spDry.ok, true);
    assert.equal(spDry.strategy, "git-skill-sync");

    const uiDry = installExternalPluginPack(feDir, TOOLKIT_ROOT, "ui-ux-pro-max", { dryRun: true });
    assert.equal(uiDry.ok, true);
    assert.equal(uiDry.strategy, "cli-or-git");

    const caveDry = installExternalPluginPack(wsDir, TOOLKIT_ROOT, "caveman", { dryRun: true });
    assert.equal(caveDry.ok, true);
    assert.equal(caveDry.strategy, "git-skill-sync");
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true });
  }
});

test("agent-driven development compiles 7 specialist agents (including security-auditor) across all 5 harnesses", () => {
  const dir = makeTempDir("agentic-add-");
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "secure-api", dependencies: { express: "5.0.0", stripe: "17.0.0" } })
    );
    const initRes = initProject(dir, TOOLKIT_ROOT, { skipPrs: true });
    assert.equal(initRes.mode, "single");
    assert.ok(initRes.manifest.enabledPlugins.includes("openaudit-security-mcp"));
    assert.ok(initRes.manifest.enabledPlugins.includes("trailofbits-security"));

    const claudeArch = fs.readFileSync(path.join(dir, ".claude", "agents", "architect-planner.md"), "utf8");
    assert.ok(claudeArch.includes("name: architect-planner"));
    assert.ok(claudeArch.includes("model: opus"));

    const claudeSec = fs.readFileSync(path.join(dir, ".claude", "agents", "security-auditor.md"), "utf8");
    assert.ok(claudeSec.includes("name: security-auditor"));
    assert.ok(claudeSec.includes("model: opus"));
    assert.ok(claudeSec.includes("OWASP Top 10"));

    const claudeScout = fs.readFileSync(path.join(dir, ".claude", "agents", "codebase-scout.md"), "utf8");
    assert.ok(claudeScout.includes("model: haiku"));

    const agyRoster = JSON.parse(fs.readFileSync(path.join(dir, ".agents", "agents", "roster.json"), "utf8")) as {
      agents: Array<{ name: string; model: string; enableWriteTools: boolean; enableMCPTools: boolean }>;
    };
    assert.equal(agyRoster.agents.length, 7);
    assert.equal(agyRoster.agents.find((a) => a.name === "architect-planner")?.model, "pro");
    assert.equal(agyRoster.agents.find((a) => a.name === "codebase-scout")?.model, "flash");
    assert.equal(agyRoster.agents.find((a) => a.name === "codebase-scout")?.enableWriteTools, false);
    assert.equal(agyRoster.agents.find((a) => a.name === "implementer")?.enableWriteTools, true);
    const agySec = agyRoster.agents.find((a) => a.name === "security-auditor")!;
    assert.equal(agySec.model, "pro");
    assert.equal(agySec.enableWriteTools, false);
    assert.equal(agySec.enableMCPTools, true);

    const codexToml = fs.readFileSync(path.join(dir, ".codex", "config.toml"), "utf8");
    assert.ok(codexToml.includes("[profiles.architect-planner]"));
    assert.ok(codexToml.includes("[profiles.security-auditor]"));
    assert.ok(codexToml.includes('sandbox_mode = "read-only"'));
    assert.ok(codexToml.includes("[profiles.implementer]"));
    assert.ok(codexToml.includes('sandbox_mode = "workspace-write"'));

    const openclawAgents = JSON.parse(
      fs.readFileSync(path.join(dir, ".agentic", "agents", "openclaw-agents.json"), "utf8")
    ) as { agents: Array<{ id: string }> };
    assert.equal(openclawAgents.agents.length, 7);
    assert.ok(openclawAgents.agents.some((a) => a.id === "security-auditor"));

    const hermesYaml = fs.readFileSync(path.join(dir, ".agentic", "agents", "hermes-agents.yaml"), "utf8");
    assert.ok(hermesYaml.includes("pr-reviewer-learner:"));
    assert.ok(hermesYaml.includes("security-auditor:"));

    const agentsMd = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.ok(agentsMd.includes("## Agent-Driven Development (Specialist Roster)"));
    assert.ok(agentsMd.includes("`security-auditor`"));

    const tobDry = installExternalPluginPack(dir, TOOLKIT_ROOT, "trailofbits-security", { dryRun: true });
    assert.equal(tobDry.ok, true);
    assert.equal(tobDry.strategy, "git-skill-sync");

    const setCodex = setAgentModelOverride(dir, TOOLKIT_ROOT, {
      agentId: "implementer",
      harness: "codex",
      model: "gpt-5.3-codex",
      reasoningEffort: "high"
    });
    assert.equal(setCodex.ok, true);

    const setOpenClaw = setAgentModelOverride(dir, TOOLKIT_ROOT, {
      agentId: "pr-reviewer-learner",
      harness: "openclaw",
      model: "anthropic/claude-opus-4"
    });
    assert.equal(setOpenClaw.ok, true);

    syncProject(dir, TOOLKIT_ROOT);
    const updatedCodex = fs.readFileSync(path.join(dir, ".codex", "config.toml"), "utf8");
    assert.ok(updatedCodex.includes('model = "gpt-5.3-codex"'));

    const updatedRoster = resolveAgentRoster(dir, TOOLKIT_ROOT);
    assert.equal(
      updatedRoster.agents.find((a) => a.id === "pr-reviewer-learner")?.models.openclaw,
      "anthropic/claude-opus-4"
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parseArgs keeps positional directory after boolean flags (regression test)", () => {
  const parsed = parseArgs(["plugins", "install", "--enabled", "./my-app", "--dry-run"]);
  assert.deepEqual(parsed.positionals, ["plugins", "install", "./my-app"]);
  assert.equal(parsed.flags.enabled, true);
  assert.equal(parsed.flags["dry-run"], true);

  const parsedReview = parseArgs(["review", "--all", "./repo"]);
  assert.deepEqual(parsedReview.positionals, ["review", "./repo"]);
  assert.equal(parsedReview.flags.all, true);
});

test("runPreCommitReview catches blockers, standards warnings, and surfaces applicable learned rules", () => {
  const dir = makeTempDir("agentic-review-");
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    initProject(dir, TOOLKIT_ROOT, { skipPrs: true });

    const badFile = path.join(dir, "src", "service.ts");
    fs.writeFileSync(
      badFile,
      [
        "export function fetchUser(id: any) {",
        "  debugger;",
        "  try { return id; } catch {}",
        "}"
      ].join("\n") + "\n"
    );

    const blockedReport = runPreCommitReview(dir, TOOLKIT_ROOT, { all: true });
    assert.equal(blockedReport.ok, false);
    assert.ok(blockedReport.findings.some((f) => f.ruleId === "debugger-statement" && f.severity === "blocker"));
    assert.ok(blockedReport.findings.some((f) => f.ruleId === "ts-any-usage" && f.severity === "warning"));
    assert.ok(blockedReport.findings.some((f) => f.ruleId === "empty-catch-block" && f.severity === "warning"));
    assert.ok(blockedReport.applicableRules.some((r) => r.id === "GR-004"));

    fs.writeFileSync(badFile, "export function fetchUser(id: string): string {\n  return id;\n}\n");
    const cleanReport = runPreCommitReview(dir, TOOLKIT_ROOT, { all: true });
    assert.equal(cleanReport.ok, true);
    assert.equal(cleanReport.summary.blockers, 0);
    assert.equal(cleanReport.summary.warnings, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PreToolUse hooks block git commit & gh pr create until agentic review passes", () => {
  const dir = makeTempDir("agentic-gate-");
  try {
    initProject(dir, TOOLKIT_ROOT, { skipPrs: true });

    const agyHook = path.join(TOOLKIT_ROOT, "core", "hooks", "antigravity-pre-tool.mjs");
    const claudeHook = path.join(TOOLKIT_ROOT, "core", "hooks", "claude-pre-tool.mjs");

    const denyCommit = JSON.parse(
      execFileSync(process.execPath, [agyHook], {
        input: JSON.stringify({ cwd: dir, toolCall: { name: "run_command", args: { CommandLine: "git commit -m 'feat'" } } }),
        encoding: "utf8"
      })
    ) as { decision: string; reason: string };
    assert.equal(denyCommit.decision, "deny");
    assert.ok(denyCommit.reason.includes("Pre-Commit Code Review Gate"));

    const denyPr = JSON.parse(
      execFileSync(process.execPath, [agyHook], {
        input: JSON.stringify({ cwd: dir, toolCall: { name: "run_command", args: { CommandLine: "gh pr create --fill" } } }),
        encoding: "utf8"
      })
    ) as { decision: string };
    assert.equal(denyPr.decision, "deny");

    let claudeBlockedCode = 0;
    try {
      execFileSync(process.execPath, [claudeHook], {
        input: JSON.stringify({ cwd: dir, tool_input: { command: "git commit -m 'feat'" } }),
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"]
      });
    } catch (err: unknown) {
      claudeBlockedCode = (err as { status?: number }).status || 0;
    }
    assert.equal(claudeBlockedCode, 2);

    const clean = runPreCommitReview(dir, TOOLKIT_ROOT, { all: true });
    assert.equal(clean.ok, true);

    const allowCommit = JSON.parse(
      execFileSync(process.execPath, [agyHook], {
        input: JSON.stringify({ cwd: dir, toolCall: { name: "run_command", args: { CommandLine: "git commit -m 'feat'" } } }),
        encoding: "utf8"
      })
    ) as { decision: string };
    assert.equal(allowCommit.decision, "allow");

    execFileSync(process.execPath, [claudeHook], {
      input: JSON.stringify({ cwd: dir, tool_input: { command: "git commit -m 'feat'" } }),
      encoding: "utf8"
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("one-line curl installers exist, target the GitHub repo, and include global install flow", () => {
  const shPath = path.join(TOOLKIT_ROOT, "install.sh");
  const ps1Path = path.join(TOOLKIT_ROOT, "install.ps1");

  assert.ok(fs.existsSync(shPath));
  assert.ok(fs.existsSync(ps1Path));

  const shContent = fs.readFileSync(shPath, "utf8");
  const ps1Content = fs.readFileSync(ps1Path, "utf8");

  assert.ok(shContent.includes("https://github.com/dubbyding/agentic-setup.git"));
  assert.ok(shContent.includes("install-global"));
  assert.ok(shContent.includes("set -euo pipefail"));
  assert.ok(shContent.includes("append_path_if_missing"));
  assert.ok(shContent.includes("AGENTIC_NO_MODIFY_PATH"));
  assert.ok(shContent.includes(".zshrc"));
  assert.ok(shContent.includes(".bashrc"));
  assert.ok(shContent.includes("fish_add_path"));

  assert.ok(ps1Content.includes("https://github.com/dubbyding/agentic-setup.git"));
  assert.ok(ps1Content.includes("install-global"));
  assert.ok(ps1Content.includes("agentic.cmd"));
  assert.ok(ps1Content.includes("AGENTIC_NO_MODIFY_PATH"));
  assert.ok(ps1Content.includes("SetEnvironmentVariable"));
});
