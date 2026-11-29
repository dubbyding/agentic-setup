import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadHarnessModels, resolveAgentRoster, setAgentModelOverride } from "./lib/agents.ts";
import { analyzeCodebase } from "./lib/analyze.ts";
import { detectProjectStack } from "./lib/detect.ts";
import { runDoctor } from "./lib/doctor.ts";
import { writeText } from "./lib/fs-utils.ts";
import { initProject } from "./lib/init.ts";
import { installGlobal } from "./lib/install-global.ts";
import {
  addLearnedRule,
  compileLearnedRulesMarkdown,
  deprecateRule,
  getGlobalMemoryPaths,
  getLocalMemoryPaths,
  getMemoryStats,
  loadMemoryStore,
  loadMergedRules,
  promoteRuleToGlobal,
  queryRules,
  reinforceRule
} from "./lib/memory.ts";
import {
  buildPluginDiscoveryPlan,
  installExternalPluginPack,
  loadOrBuildManifest,
  loadPluginCatalog,
  recommendPlugins,
  saveProjectManifest
} from "./lib/plugins.ts";
import { buildFixSummaryMarkdown, fetchPrReviewDigest, harvestPrHistory, logPrFixEvent } from "./lib/pr.ts";
import { runPreCommitReview } from "./lib/review.ts";
import { syncProject, syncWorkspaceOrProject } from "./lib/sync.ts";
import { detectWorkspaceTopology } from "./lib/workspace.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TOOLKIT_ROOT = path.resolve(__dirname, "..");

const BOOLEAN_FLAGS = new Set([
  "json",
  "dry-run",
  "help",
  "force",
  "global",
  "workspace",
  "all",
  "enabled",
  "multi-repo",
  "with-caveman",
  "skip-analyze",
  "skip-prs",
  "redetect"
]);

export type FlagValue = string | boolean | Array<string | boolean>;

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, FlagValue>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, FlagValue> = {};
  let i = 0;

  while (i < argv.length) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      let key: string;
      let val: string | boolean;
      if (eqIdx !== -1) {
        key = token.slice(2, eqIdx);
        val = token.slice(eqIdx + 1);
      } else {
        key = token.slice(2);
        const next = argv[i + 1];
        if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith("--")) {
          val = next;
          i += 1;
        } else {
          val = true;
        }
      }
      if (flags[key] !== undefined) {
        const existing = flags[key];
        flags[key] = Array.isArray(existing) ? [...existing, val] : [existing, val];
      } else {
        flags[key] = val;
      }
    } else {
      positionals.push(token);
    }
    i += 1;
  }

  return { positionals, flags };
}

function asArray(val: FlagValue | undefined): string[] {
  if (val === undefined || val === false) return [];
  if (Array.isArray(val)) {
    return val
      .flatMap((v) => String(v).split(","))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return String(val)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function asString(val: FlagValue | undefined, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function output<T>(data: T, asJson: boolean, formatter: (d: T) => string): void {
  if (asJson) {
    process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  } else {
    process.stdout.write(formatter(data).trimEnd() + "\n");
  }
}

function printHelp(): void {
  const text = `
Agentic Setup CLI — Cross-Agent Coding, Setup & PR-Gated Learning Loop
Supports: Antigravity | Claude Code | OpenAI Codex | OpenClaw | Hermes

Usage:
  agentic <command> [subcommand] [options]

Commands:
  init [dir]                 Auto-detect single-folder or multi-repo workspace, scan all code, harvest PRs & sync
    --multi-repo             Force multi-repo workspace mode
    --repos <a,b,...>        Explicitly list child repo paths inside a workspace folder
    --with-caveman           Enable Caveman token-saver mode on single repos too
    --pr-limit <n>           Max historical PRs to harvest per repo (default: 25)
    --skip-analyze           Skip full codebase summary generation
    --skip-prs               Skip historical PR review harvest
  analyze [dir]              Inspect every code file and generate .agentic/context/CODEBASE_SUMMARY.md
  review [dir]               Pre-commit code review gate: check standards, secrets, branch, tests & learned rules
    --all                    Scan all source files (not just current git diff)
  sync [dir]                 Recompile learned rules & sync AGENTS.md, CLAUDE.md, skills, hooks, plugins (and child repos)
  install-global             Install skills, plugins & global rules into ~/.gemini, ~/.claude, ~/.codex, ~/.agents, ~/.hermes
    --targets <list>         Comma-separated subset: antigravity,claude,codex,openclaw,hermes
    --dry-run                Preview global changes without writing files
  detect [dir]               Detect languages, frameworks, tools & verification commands
  doctor [dir]               Check CLIs (git, node, gh, agents), rule budgets & memory health

  plugins list               List all plugins/capability packs in the catalog
  plugins recommend [dir]    Recommend capability packs for a repository
  plugins discover [dir]     Build tailored plugin recommendations & marketplace/registry search queries
  plugins enable <id> [dir]  Enable a pack in .agentic/plugins.manifest.json and re-sync
  plugins disable <id> [dir] Disable a pack in .agentic/plugins.manifest.json and re-sync
  plugins install <id> [dir] Install an external skill pack (superpowers, caveman, ui-ux-pro-max, trailofbits-security) or --enabled

  agents list [dir]          List specialist agents, responsibilities, and model mappings across all 5 harnesses
  agents models              Show supported capability tiers & default models per harness
  agents set-model <id>      Pin an agent to a specific model connected in a harness and re-sync
    --harness <name>         antigravity | claude | codex | openclaw | hermes
    --model <model-id>       Model ID/alias supported by that harness
    --reasoning-effort <lvl> Optional for codex: low | medium | high

  memory list [dir]          List active learned rules (local + global)
  memory query [dir]         Query learned rules relevant to files/tags/text
    --paths <glob/file,...>  Filter by file paths matching rule scope globs
    --tags <tag,...>         Filter by tags or category
    --query <text>           Keyword search across rule titles and text
  memory add [dir]           Add a learned rule (PR-gated local by default, or --global)
    --title <text>           Short rule title (required)
    --rule <text>            Imperative directive (required)
    --category <cat>         style|architecture|testing|security|git-pr|performance|domain|general
    --scope <glob,...>       File scope globs (default: **/*)
    --tags <tag,...>         Comma-separated tags
    --rationale <text>       Why the reviewer requested this
    --source-pr <ref>        Source PR number (e.g. #42)
    --source-url <url>       Source PR comment URL
    --global                 Save directly into global personal memory (GR-xxx)
    --workspace              Save into multi-repo workspace shared memory (WR-xxx)
    --force                  Bypass duplicate similarity guard
  memory reinforce <id>      Increment applied counter for a rule
  memory deprecate <id>      Mark a rule deprecated (--reason "...")
  memory promote <LR-id>     Promote a local rule into global personal memory
  memory stats [dir]         Show rule counts and usage breakdown

  pr fetch <pr-number> [dir] Fetch GitHub PR review summaries & inline comments via gh CLI
  pr harvest [dir]           Harvest past PR review comments for initial learning (--limit 25 --state all)
  pr record-fix <pr> [dir]   Log a review fix cycle & generate PR summary markdown
    --fixed <text>           Repeatable fixed item description
    --verify <cmd>           Repeatable verification command run

Global Options:
  --json                     Output machine-readable JSON
  --dry-run                  Simulate changes without writing files
  --help                     Show this help message
`;
  process.stdout.write(text.trimStart());
}

export async function runCli(argv: string[]): Promise<number> {
  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];
  const asJson = Boolean(flags.json);

  if (!cmd || cmd === "help" || flags.help) {
    printHelp();
    return 0;
  }

  switch (cmd) {
    case "init": {
      const target = positionals[1] || process.cwd();
      const res = initProject(target, TOOLKIT_ROOT, {
        dryRun: Boolean(flags["dry-run"]),
        force: Boolean(flags.force),
        multiRepo: Boolean(flags["multi-repo"]),
        repos: asArray(flags.repos),
        withCaveman: Boolean(flags["with-caveman"]),
        skipAnalyze: Boolean(flags["skip-analyze"]),
        skipPrs: Boolean(flags["skip-prs"]),
        prLimit: flags["pr-limit"] ? Number(flags["pr-limit"]) : 25
      });
      output(res, asJson, (r) => {
        if (r.mode === "multi-repo") {
          const lines = [
            `${r.dryRun ? "[DRY RUN] " : ""}Initialized Multi-Repo Workspace: ${r.root} (${r.repoCount} repos)`,
            `Combined stacks: ${r.detection.stacks.join(", ") || "polyglot"}`,
            `Workspace packs: ${r.manifest.enabledPlugins.join(", ")}`,
            `Workspace summary: ${r.workspaceSummaryFile}`,
            ""
          ];
          for (const child of r.repos) {
            lines.push(
              `- ${child.relPath}/ (${child.detection.stacks.join(", ") || "polyglot"}) — ${child.analysisResult?.fileCount || 0} files, packs: ${child.manifest.enabledPlugins.join(", ")}`
            );
          }
          if (r.discoveryPlan?.dynamicSearchQueries?.length) {
            lines.push("");
            lines.push("Next: Run dynamic plugin discovery queries during project setup:");
            for (const q of r.discoveryPlan.dynamicSearchQueries) {
              lines.push(`- [${q.topic}] search: ${q.keywords.join(", ")} (${q.why})`);
            }
          }
          return lines.join("\n");
        }

        const lines = [
          `${r.dryRun ? "[DRY RUN] " : ""}Initialized Single-Folder Project: ${r.root}`,
          `Detected stacks: ${r.detection.stacks.join(", ") || "polyglot/empty"}`,
          `Enabled packs: ${r.manifest.enabledPlugins.join(", ")}`
        ];
        if (r.analysisResult) {
          lines.push(
            `Codebase summary: ${r.analysisResult.fileCount} files (${r.analysisResult.totalLines} lines, ${r.analysisResult.testFileCount} tests) -> ${r.analysisResult.summaryFile}`
          );
        }
        if (r.prHarvestResult) {
          if (r.prHarvestResult.ok) {
            lines.push(
              `PR history harvest: ${r.prHarvestResult.prsInspected} PR(s) inspected, ${r.prHarvestResult.candidateCount} review feedback item(s) -> ${r.prHarvestResult.reviewDocFile}`
            );
          } else {
            lines.push(`PR history harvest: skipped (${r.prHarvestResult.error || "unavailable"})`);
          }
        }
        lines.push(`Active learned rules synced: ${r.syncResult.activeRuleCount}`);
        lines.push(`AGENTS.md size: ${r.syncResult.agentsMdBytes} bytes`);
        lines.push(`Synced files: ${r.syncResult.updatedFiles.length}`);
        if (r.discoveryPlan?.dynamicSearchQueries?.length) {
          lines.push("Dynamic plugin discovery queries:");
          for (const q of r.discoveryPlan.dynamicSearchQueries) {
            lines.push(`- [${q.topic}] ${q.keywords.join(", ")} (${q.why})`);
          }
        }
        return lines.join("\n");
      });
      return 0;
    }

    case "analyze": {
      const target = positionals[1] || process.cwd();
      const res = analyzeCodebase(target, { dryRun: Boolean(flags["dry-run"]) });
      output(res, asJson, (r) =>
        [
          `${flags["dry-run"] ? "[DRY RUN] " : ""}Analyzed ${r.projectName} (${r.root})`,
          `Files inspected: ${r.totals.fileCount} (${r.totals.totalLines} lines, ${r.totals.testFileCount} test files)`,
          `Languages: ${Object.entries(r.byLanguage).map(([k, v]) => `${k} (${v})`).join(", ") || "none"}`,
          `Summary written: ${r.summaryFile}`
        ].join("\n")
      );
      return 0;
    }

    case "review": {
      const target = positionals[1] || process.cwd();
      const report = runPreCommitReview(target, TOOLKIT_ROOT, {
        all: Boolean(flags.all),
        dryRun: Boolean(flags["dry-run"])
      });
      output(report, asJson, (r) => {
        const lines = [
          `Pre-Commit Code Review (${r.root})`,
          `Scope: ${r.reviewScope} | Branch: ${r.branch || "n/a"} | Files reviewed: ${r.filesReviewedCount}`,
          `Result: ${r.ok ? "PASS" : "BLOCKED"} (${r.summary.blockers} blocker(s), ${r.summary.warnings} warning(s), ${r.summary.applicableLearnedRules} applicable learned rule(s))`,
          ""
        ];
        if (r.findings.length === 0) {
          lines.push("No automated standards or security findings detected.");
        } else {
          lines.push("Findings:");
          for (const f of r.findings) {
            lines.push(`- [${f.severity.toUpperCase()}] (${f.ruleId}) ${f.file}:${f.line} — ${f.message}`);
          }
        }
        if (r.applicableRules.length > 0) {
          lines.push("");
          lines.push("Learned Rules to Verify Against Your Diff:");
          for (const rule of r.applicableRules) {
            lines.push(`- ${rule.id} [${rule.category}] ${rule.title}: ${rule.rule}`);
          }
        }
        return lines.join("\n");
      });
      return report.ok ? 0 : 1;
    }

    case "sync": {
      const target = positionals[1] || process.cwd();
      const res = syncWorkspaceOrProject(target, TOOLKIT_ROOT, {
        dryRun: Boolean(flags["dry-run"]),
        force: Boolean(flags.force)
      });
      output(res, asJson, (r) => {
        const base = `${r.dryRun ? "[DRY RUN] " : ""}Synced ${r.root} — ${r.activeRuleCount} active rules, AGENTS.md ${r.agentsMdBytes} bytes, ${r.updatedFiles.length} files updated.`;
        if (r.mode === "multi-repo" && Array.isArray(r.childResults)) {
          return `${base}\nChild repos synced: ${r.childResults.map((c) => c.relPath).join(", ")}`;
        }
        return base;
      });
      return 0;
    }

    case "install-global": {
      const targets = asArray(flags.targets);
      const res = installGlobal(TOOLKIT_ROOT, {
        dryRun: Boolean(flags["dry-run"]),
        targets: targets.length ? targets : undefined,
        homeDir: asString(flags.home) || undefined
      });
      output(res, asJson, (r) => {
        const lines = [
          `${r.dryRun ? "[DRY RUN] " : ""}Global Agentic Setup install (home: ${r.homeDir})`,
          `Targets: ${r.targets.join(", ")}`,
          `Global learned rules included: ${r.globalRuleCount}`
        ];
        for (const item of r.installed) {
          lines.push(`- ${item.target} -> ${item.destination} (${item.fileCount} files)`);
        }
        return lines.join("\n");
      });
      return 0;
    }

    case "detect": {
      const target = positionals[1] || process.cwd();
      const detection = detectProjectStack(target);
      output(detection, asJson, (d) =>
        [
          `Project: ${d.projectName} (${d.root})`,
          `Stacks: ${d.stacks.join(", ") || "none detected"}`,
          `Frameworks: ${d.frameworks.join(", ") || "none detected"}`,
          `Tools: ${d.tools.join(", ") || "none detected"}`,
          `Verification commands: ${d.verificationCommands.join(" | ") || "none detected"}`,
          `Git remote: ${d.gitRemote || "none"}`
        ].join("\n")
      );
      return 0;
    }

    case "doctor": {
      const target = positionals[1] || process.cwd();
      const report = runDoctor(target, TOOLKIT_ROOT);
      output(report, asJson, (r) => {
        const lines = [`Agentic Doctor (${r.root})`, ""];
        for (const c of r.checks) {
          const icon = c.status === "pass" ? "[OK]" : c.status === "warn" ? "[WARN]" : "[INFO]";
          lines.push(`${icon} ${c.name}: ${c.detail}`);
        }
        return lines.join("\n");
      });
      return report.ok ? 0 : 1;
    }

    case "plugins": {
      const sub = positionals[1] || "list";
      if (sub === "list") {
        const catalog = loadPluginCatalog(TOOLKIT_ROOT);
        output(catalog.plugins, asJson, (list) =>
          list.map((p) => `- ${p.id}: ${p.name} — ${p.description}`).join("\n")
        );
        return 0;
      }
      if (sub === "recommend") {
        const target = positionals[2] || process.cwd();
        const detection = detectProjectStack(target);
        const recs = recommendPlugins(TOOLKIT_ROOT, detection);
        output(recs, asJson, (list) =>
          list
            .map((r) => `- ${r.plugin.id} [${r.plugin.kind || "builtin-pack"}] (${r.reason}): ${r.plugin.description}`)
            .join("\n")
        );
        return 0;
      }
      if (sub === "discover") {
        const target = positionals[2] || process.cwd();
        const topology = detectWorkspaceTopology(target);
        const repoDetections =
          topology.mode === "multi-repo"
            ? topology.repos.map((r) => detectProjectStack(r.absPath))
            : [detectProjectStack(target)];
        const plan = buildPluginDiscoveryPlan(target, TOOLKIT_ROOT, {
          repoDetections,
          isMultiRepo: topology.mode === "multi-repo"
        });
        output(plan, asJson, (p) => {
          const lines = [
            `Plugin Discovery Plan (${p.isMultiRepo ? "multi-repo" : "single"}: ${p.root})`,
            `Stacks: ${p.detected.stacks.join(", ") || "none"} | Frameworks: ${p.detected.frameworks.join(", ") || "none"} | Tools: ${p.detected.tools.join(", ") || "none"}`,
            "",
            "Catalog Matches:"
          ];
          for (const rec of p.catalogRecommendations) {
            lines.push(`- ${rec.id} [${rec.kind}] (${rec.reason}) — ${rec.name}`);
          }
          lines.push("");
          lines.push("Dynamic Marketplace / Registry Search Queries:");
          for (const q of p.dynamicSearchQueries) {
            lines.push(`- [${q.topic}] keywords: ${q.keywords.join(", ")} — ${q.why}`);
          }
          return lines.join("\n");
        });
        return 0;
      }
      if (sub === "install") {
        const targetOrId = positionals[2];
        const useEnabled = Boolean(flags.enabled) || targetOrId === "--enabled" || !targetOrId;
        const dir = useEnabled ? positionals[2] || process.cwd() : positionals[3] || process.cwd();
        const dryRun = Boolean(flags["dry-run"]);

        const idsToInstall = useEnabled
          ? loadOrBuildManifest(dir, TOOLKIT_ROOT).enabledPlugins || []
          : [targetOrId];

        const results = idsToInstall.map((id) => installExternalPluginPack(dir, TOOLKIT_ROOT, id, { dryRun }));
        output(results, asJson, (list) =>
          list
            .map((r) => {
              if (r.skipped) return `- ${r.pluginId}: skipped (${r.note})`;
              if (r.dryRun) return `- [DRY RUN] ${r.pluginId} (${r.strategy}) -> ${(r.targets || []).join(", ")}`;
              if (r.ok) return `- ${r.pluginId}: installed via ${r.method}`;
              return `- ${r.pluginId}: FAILED (${r.error})`;
            })
            .join("\n")
        );
        return results.every((r) => r.ok) ? 0 : 1;
      }
      if (sub === "enable" || sub === "disable") {
        const pluginId = positionals[2];
        const target = positionals[3] || process.cwd();
        if (!pluginId) {
          process.stderr.write(`Error: plugins ${sub} requires a <plugin-id>.\n`);
          return 1;
        }
        const catalog = loadPluginCatalog(TOOLKIT_ROOT);
        if (sub === "enable" && !catalog.plugins.some((p) => p.id === pluginId)) {
          process.stderr.write(`Error: unknown plugin '${pluginId}'. Run 'agentic plugins list'.\n`);
          return 1;
        }
        const manifest = loadOrBuildManifest(target, TOOLKIT_ROOT);
        const set = new Set(manifest.enabledPlugins || []);
        if (sub === "enable") set.add(pluginId);
        else set.delete(pluginId);
        manifest.enabledPlugins = [...set];
        saveProjectManifest(target, manifest);
        const syncRes = syncProject(target, TOOLKIT_ROOT);
        output({ pluginId, action: sub, enabledPlugins: manifest.enabledPlugins, syncRes }, asJson, (r) =>
          `${sub === "enable" ? "Enabled" : "Disabled"} '${r.pluginId}'. Active packs: ${r.enabledPlugins.join(", ")}`
        );
        return 0;
      }
      process.stderr.write(`Unknown plugins subcommand: ${sub}\n`);
      return 1;
    }

    case "agents": {
      const sub = positionals[1] || "list";
      if (sub === "list") {
        const target = positionals[2] || process.cwd();
        const resolved = resolveAgentRoster(target, TOOLKIT_ROOT);
        output(resolved, asJson, (r) => {
          const lines = ["Agent-Driven Development Roster:", ""];
          for (const a of r.agents) {
            const codex = `${a.models.codex.model} (${a.models.codex.reasoningEffort})`;
            lines.push(`- ${a.id} [${a.tier}, ${a.writeAccess ? "write" : "read-only"}] — ${a.role}`);
            lines.push(
              `  antigravity=${a.models.antigravity} | claude=${a.models.claude} | codex=${codex} | openclaw=${a.models.openclaw} | hermes=${a.models.hermes}`
            );
          }
          return lines.join("\n");
        });
        return 0;
      }

      if (sub === "models") {
        const hm = loadHarnessModels(TOOLKIT_ROOT);
        output(hm, asJson, (m) => {
          const lines = ["Harness Model Tier Defaults:", ""];
          for (const [key, cfg] of Object.entries(m.harnesses || {})) {
            lines.push(`${key} (${cfg.label})`);
            lines.push(`  supported: ${(cfg.supportedModels || []).join(", ")}`);
            for (const [tier, val] of Object.entries(cfg.tierDefaults || {})) {
              const rendered = typeof val === "object" ? `${val.model} (effort=${val.reasoningEffort})` : val;
              lines.push(`  - ${tier}: ${rendered}`);
            }
          }
          return lines.join("\n");
        });
        return 0;
      }

      if (sub === "set-model") {
        const agentId = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!agentId || !flags.harness || !flags.model) {
          process.stderr.write(
            "Error: agents set-model requires <agent-id> --harness <antigravity|claude|codex|openclaw|hermes> --model <model>.\n"
          );
          return 1;
        }
        const res = setAgentModelOverride(dir, TOOLKIT_ROOT, {
          agentId,
          harness: String(flags.harness),
          model: String(flags.model),
          reasoningEffort: asString(flags["reasoning-effort"]) || undefined
        });
        if (!res.ok) {
          process.stderr.write(`Error: ${res.error}\n`);
          return 1;
        }
        const syncRes = syncWorkspaceOrProject(dir, TOOLKIT_ROOT);
        output({ ...res, syncRes }, asJson, (r) =>
          `Pinned '${r.agentId}' on harness '${r.harness}' to model '${r.model}'${r.reasoningEffort ? ` (reasoningEffort=${r.reasoningEffort})` : ""} and re-synced ${r.syncRes.updatedFiles.length} file(s).`
        );
        return 0;
      }

      process.stderr.write(`Unknown agents subcommand: ${sub}\n`);
      return 1;
    }

    case "memory": {
      const sub = positionals[1] || "list";
      const isGlobal = Boolean(flags.global);
      const target =
        positionals[2] && !["reinforce", "deprecate", "promote"].includes(sub) ? positionals[2] : process.cwd();

      if (sub === "list") {
        const merged = loadMergedRules(target, TOOLKIT_ROOT);
        const rules = isGlobal ? merged.globalRules : merged.allActive;
        output(rules, asJson, (list) => {
          if (list.length === 0) return "No active learned rules found.";
          return list.map((r) => `- ${r.id} [${r.origin}/${r.category}] ${r.title}: ${r.rule}`).join("\n");
        });
        return 0;
      }

      if (sub === "query") {
        const merged = loadMergedRules(target, TOOLKIT_ROOT);
        const matches = queryRules(merged.allActive, {
          paths: asArray(flags.paths),
          tags: asArray(flags.tags),
          category: asString(flags.category),
          query: asString(flags.query)
        });
        output(matches, asJson, (list) => {
          if (list.length === 0) return "No matching learned rules found.";
          return list
            .map((r) => `- ${r.id} [${r.category}] (${(r.scope || ["**/*"]).join(", ")}) ${r.title}: ${r.rule}`)
            .join("\n");
        });
        return 0;
      }

      if (sub === "add") {
        const title = asString(flags.title);
        const rule = asString(flags.rule);
        if (!title || !rule) {
          process.stderr.write("Error: memory add requires --title and --rule.\n");
          return 1;
        }
        const isWorkspace = Boolean(flags.workspace);
        const scopeKind = isGlobal ? "global" : isWorkspace ? "workspace" : "local";
        const paths = isGlobal ? getGlobalMemoryPaths(TOOLKIT_ROOT) : getLocalMemoryPaths(target);
        const res = addLearnedRule(
          paths.rulesFile,
          paths.reviewLogFile,
          {
            title,
            rule,
            category: asString(flags.category, "general"),
            scope: asArray(flags.scope),
            tags: asArray(flags.tags),
            rationale: asString(flags.rationale),
            badExample: asString(flags["bad-example"]),
            goodExample: asString(flags["good-example"]),
            sourcePr: asString(flags["source-pr"], "manual"),
            sourceUrl: asString(flags["source-url"])
          },
          {
            scopeKind,
            force: Boolean(flags.force)
          }
        );

        if (res.added && isGlobal) {
          const store = loadMemoryStore(paths.rulesFile, "global");
          writeText(
            paths.compiledFile,
            compileLearnedRulesMarkdown(store.rules, { heading: "# Global Learned Rules" })
          );
        }

        output(res, asJson, (r) => {
          if (!r.added) {
            return `Skipped: similar rule already exists (${r.duplicateOf.id}: ${r.duplicateOf.title}, similarity=${r.similarity}). Pass --force to add anyway.`;
          }
          return `Added ${r.rule.id} [${r.rule.category}]: ${r.rule.title}\nNext: run 'agentic sync' to update AGENTS.md / CLAUDE.md in your PR.`;
        });
        return res.added ? 0 : 2;
      }

      if (sub === "reinforce") {
        const ruleId = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!ruleId) {
          process.stderr.write("Error: memory reinforce requires <rule-id>.\n");
          return 1;
        }
        const paths =
          ruleId.toUpperCase().startsWith("GR-") || isGlobal
            ? getGlobalMemoryPaths(TOOLKIT_ROOT)
            : getLocalMemoryPaths(dir);
        const updated = reinforceRule(paths.rulesFile, paths.reviewLogFile, ruleId, asString(flags.pr));
        if (!updated) {
          process.stderr.write(`Rule ${ruleId} not found.\n`);
          return 1;
        }
        output(updated, asJson, (r) => `Reinforced ${r.id} (timesApplied=${r.timesApplied}).`);
        return 0;
      }

      if (sub === "deprecate") {
        const ruleId = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!ruleId) {
          process.stderr.write("Error: memory deprecate requires <rule-id>.\n");
          return 1;
        }
        const paths =
          ruleId.toUpperCase().startsWith("GR-") || isGlobal
            ? getGlobalMemoryPaths(TOOLKIT_ROOT)
            : getLocalMemoryPaths(dir);
        const updated = deprecateRule(paths.rulesFile, paths.reviewLogFile, ruleId, asString(flags.reason));
        if (!updated) {
          process.stderr.write(`Rule ${ruleId} not found.\n`);
          return 1;
        }
        output(updated, asJson, (r) => `Deprecated ${r.id}. Run 'agentic sync' to refresh compiled rules.`);
        return 0;
      }

      if (sub === "promote") {
        const ruleId = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!ruleId) {
          process.stderr.write("Error: memory promote requires <LR-id>.\n");
          return 1;
        }
        const res = promoteRuleToGlobal(dir, TOOLKIT_ROOT, ruleId);
        output(res, asJson, (r) =>
          r.promoted && r.rule
            ? `Promoted ${ruleId} -> global rule ${r.rule.id}: ${r.rule.title}`
            : `Could not promote ${ruleId}: ${r.error || `duplicate of ${r.duplicateOf?.id}`}`
        );
        return res.promoted ? 0 : 1;
      }

      if (sub === "stats") {
        const merged = loadMergedRules(target, TOOLKIT_ROOT);
        const stats = {
          local: getMemoryStats(merged.localRules),
          global: getMemoryStats(merged.globalRules)
        };
        output(stats, asJson, (s) =>
          [
            `Local Memory:  ${s.local.active} active rules (${s.local.totalApplications} applications)`,
            `Global Memory: ${s.global.active} active rules (${s.global.totalApplications} applications)`
          ].join("\n")
        );
        return 0;
      }

      process.stderr.write(`Unknown memory subcommand: ${sub}\n`);
      return 1;
    }

    case "pr": {
      const sub = positionals[1];
      if (sub === "fetch") {
        const prNum = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!prNum) {
          process.stderr.write("Error: pr fetch requires <pr-number>.\n");
          return 1;
        }
        const digest = fetchPrReviewDigest(prNum, dir);
        output(digest, asJson, (d) => {
          if (!d.ok) return `Error fetching PR #${prNum}: ${d.error}`;
          const lines = [
            `PR #${d.pr.number}: ${d.pr.title} (${d.pr.state} / ${d.pr.reviewDecision || "UNREVIEWED"})`,
            `Branch: ${d.pr.headRefName} -> ${d.pr.baseRefName}`,
            `URL: ${d.pr.url}`,
            `Comments: ${d.summary.inlineCommentCount} inline, ${d.summary.reviewSummaryCount} reviews, ${d.summary.conversationCommentCount} conversation`,
            ""
          ];
          for (const c of d.inlineComments) {
            lines.push(`- [INLINE] ${c.path}:${c.line || "?"} (@${c.author}): ${c.body.replace(/\r?\n/g, " ")}`);
          }
          for (const r of d.reviewSummaries) {
            lines.push(`- [REVIEW:${r.state}] (@${r.author}): ${r.body.replace(/\r?\n/g, " ")}`);
          }
          for (const c of d.issueComments) {
            lines.push(`- [COMMENT] (@${c.author}): ${c.body.replace(/\r?\n/g, " ")}`);
          }
          return lines.join("\n");
        });
        return digest.ok ? 0 : 1;
      }

      if (sub === "harvest") {
        const dir = positionals[2] || process.cwd();
        const res = harvestPrHistory(dir, {
          limit: flags.limit ? Number(flags.limit) : 25,
          state: asString(flags.state, "all"),
          dryRun: Boolean(flags["dry-run"])
        });
        output(res, asJson, (r) => {
          if (!r.ok) return `PR history harvest skipped: ${r.error}`;
          return [
            `Harvested ${r.prsInspected} PR(s): ${r.totalInlineComments} inline comments, ${r.totalReviewSummaries} review summaries`,
            `Substantive learning candidates extracted: ${r.candidates.length}`,
            `Review digest written: ${r.reviewDocFile}`
          ].join("\n");
        });
        return res.ok ? 0 : 1;
      }

      if (sub === "record-fix") {
        const prNum = positionals[2];
        const dir = positionals[3] || process.cwd();
        if (!prNum) {
          process.stderr.write("Error: pr record-fix requires <pr-number>.\n");
          return 1;
        }
        const fixedItems = asArray(flags.fixed);
        const verification = asArray(flags.verify);
        const localPaths = getLocalMemoryPaths(dir);
        const localStore = loadMemoryStore(localPaths.rulesFile, "local");
        const cleanPr = `#${String(prNum).replace(/^#/, "")}`;
        const proposedRules = localStore.rules.filter(
          (r) => r.status !== "deprecated" && String(r.sourcePr || "").includes(cleanPr)
        );

        logPrFixEvent(dir, prNum, {
          fixedCount: fixedItems.length,
          proposedRuleIds: proposedRules.map((r) => r.id),
          verification
        });

        const markdown = buildFixSummaryMarkdown({
          prNumber: prNum,
          fixedItems,
          proposedRules,
          verification
        });

        output({ prNumber: prNum, proposedRuleIds: proposedRules.map((r) => r.id), markdown }, asJson, (r) => r.markdown);
        return 0;
      }

      process.stderr.write(`Unknown pr subcommand: ${sub || "(none)"}\n`);
      return 1;
    }

    default:
      process.stderr.write(`Unknown command: ${cmd}\nRun 'agentic --help' for usage.\n`);
      return 1;
  }
}
