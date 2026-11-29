import os from "node:os";
import path from "node:path";
import { resolveAgentRoster } from "./agents.ts";
import {
  copyDirRecursive,
  readJson,
  readText,
  upsertManagedBlock,
  writeJson,
  writeText
} from "./fs-utils.ts";
import { compileLearnedRulesMarkdown, getGlobalMemoryPaths, loadMemoryStore } from "./memory.ts";

const ALL_TARGETS = ["antigravity", "claude", "codex", "openclaw", "hermes"] as const;

export interface InstallGlobalResult {
  homeDir: string;
  dryRun: boolean;
  targets: string[];
  globalRuleCount: number;
  installed: Array<{ target: string; destination: string; fileCount: number }>;
}

export function installGlobal(
  toolkitRoot: string,
  options: { homeDir?: string; dryRun?: boolean; targets?: string[] } = {}
): InstallGlobalResult {
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  const dryRun = Boolean(options.dryRun);
  const requestedTargets =
    Array.isArray(options.targets) && options.targets.length > 0
      ? options.targets.map((t) => t.toLowerCase())
      : [...ALL_TARGETS];

  const srcSkillsDir = path.join(toolkitRoot, "core", "skills");
  const srcHooksDir = path.join(toolkitRoot, "core", "hooks");
  const coreProtocol = readText(path.join(toolkitRoot, "core", "rules", "core-protocol.md"));
  const learningLoop = readText(path.join(toolkitRoot, "core", "rules", "learning-loop.md"));

  const globalMemPaths = getGlobalMemoryPaths(toolkitRoot);
  const globalStore = loadMemoryStore(globalMemPaths.rulesFile, "global");
  const compiledGlobal = compileLearnedRulesMarkdown(globalStore.rules, {
    heading: "## Global Learned Rules (Personal Memory)"
  });

  const sharedGlobalInstructions = [
    coreProtocol.trim(),
    learningLoop.trim(),
    compiledGlobal.trim(),
    `Central Agentic Toolkit Path: \`${path.resolve(toolkitRoot)}\``
  ].join("\n\n");

  const installed: Array<{ target: string; destination: string; fileCount: number }> = [];

  const doCopy = (src: string, dest: string, label: string): void => {
    const files = copyDirRecursive(src, dest, { dryRun });
    installed.push({ target: label, destination: dest, fileCount: files.length });
  };

  const doUpsertMd = (filePath: string, blockId: string, header: string, label: string): void => {
    const existing = readText(filePath, "");
    const next = upsertManagedBlock(existing, blockId, sharedGlobalInstructions, {
      defaultHeader: header
    });
    if (!dryRun) writeText(filePath, next);
    installed.push({ target: label, destination: filePath, fileCount: 1 });
  };

  if (requestedTargets.includes("antigravity")) {
    const agySkills = path.join(homeDir, ".gemini", "config", "skills");
    const agyPluginDir = path.join(homeDir, ".gemini", "config", "plugins", "agentic-loop");
    doCopy(srcSkillsDir, agySkills, "antigravity:skills");
    doCopy(srcHooksDir, path.join(agyPluginDir, "hooks"), "antigravity:plugin-hooks");
    if (!dryRun) {
      writeJson(
        path.join(agyPluginDir, "plugin.json"),
        readJson<Record<string, unknown>>(
          path.join(toolkitRoot, "adapters", "antigravity", "plugin.template.json"),
          { name: "agentic-loop" }
        )
      );
      writeJson(path.join(agyPluginDir, "hooks.json"), {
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
      });
      writeText(path.join(agyPluginDir, "rules", "AGENTS.md"), `# Global Agentic Rules\n\n${sharedGlobalInstructions}\n`);
    }
    installed.push({ target: "antigravity:plugin", destination: agyPluginDir, fileCount: 3 });
  }

  if (requestedTargets.includes("claude")) {
    doCopy(srcSkillsDir, path.join(homeDir, ".claude", "skills"), "claude:skills");
    const resolvedRoster = resolveAgentRoster(toolkitRoot, toolkitRoot);
    const enabledAgents = resolvedRoster.agents.filter((a) => a.enabled);
    if (!dryRun) {
      for (const agent of enabledAgents) {
        const modelLine = agent.models.claude && agent.models.claude !== "inherit" ? `model: ${agent.models.claude}\n` : "";
        const toolsLine = agent.tools?.claude ? `tools: ${agent.tools.claude}\n` : "";
        const body = `---\nname: ${agent.id}\ndescription: "${agent.whenToUse.replace(/"/g, '\\"')}"\n${modelLine}${toolsLine}---\n\n# ${agent.role}\n\n${agent.instructions.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n`;
        writeText(path.join(homeDir, ".claude", "agents", `${agent.id}.md`), body);
      }
    }
    installed.push({
      target: "claude:agents",
      destination: path.join(homeDir, ".claude", "agents"),
      fileCount: enabledAgents.length
    });
    doUpsertMd(
      path.join(homeDir, ".claude", "CLAUDE.md"),
      "GLOBAL-AGENTIC",
      "# Global Claude Code Agentic Setup",
      "claude:CLAUDE.md"
    );
  }

  if (requestedTargets.includes("codex") || requestedTargets.includes("openclaw")) {
    doCopy(srcSkillsDir, path.join(homeDir, ".agents", "skills"), "shared:~/.agents/skills");
  }
  if (requestedTargets.includes("codex")) {
    doUpsertMd(
      path.join(homeDir, ".codex", "AGENTS.md"),
      "GLOBAL-AGENTIC",
      "# Global Codex Agentic Setup",
      "codex:AGENTS.md"
    );
  }
  if (requestedTargets.includes("openclaw")) {
    doCopy(
      path.join(toolkitRoot, "adapters", "openclaw"),
      path.join(homeDir, ".openclaw", "agentic-loop"),
      "openclaw:adapter"
    );
  }

  if (requestedTargets.includes("hermes")) {
    doCopy(srcSkillsDir, path.join(homeDir, ".hermes", "skills"), "hermes:skills");
    doCopy(
      path.join(toolkitRoot, "adapters", "hermes"),
      path.join(homeDir, ".hermes", "agentic-loop"),
      "hermes:adapter"
    );
  }

  return {
    homeDir,
    dryRun,
    targets: requestedTargets,
    globalRuleCount: globalStore.rules.filter((r) => r.status !== "deprecated").length,
    installed
  };
}
