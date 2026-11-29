import os from "node:os";
import path from "node:path";
import { resolveAgentRoster } from "./agents.mjs";
import {
  copyDirRecursive,
  readJson,
  readText,
  upsertManagedBlock,
  writeJson,
  writeText
} from "./fs-utils.mjs";
import { compileLearnedRulesMarkdown, getGlobalMemoryPaths, loadMemoryStore } from "./memory.mjs";

const ALL_TARGETS = ["antigravity", "claude", "codex", "openclaw", "hermes"];

export function installGlobal(toolkitRoot, options = {}) {
  const homeDir = options.homeDir ? path.resolve(options.homeDir) : os.homedir();
  const dryRun = Boolean(options.dryRun);
  const requestedTargets =
    Array.isArray(options.targets) && options.targets.length > 0
      ? options.targets.map((t) => t.toLowerCase())
      : ALL_TARGETS;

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

  const installed = [];

  const doCopy = (src, dest, label) => {
    const files = copyDirRecursive(src, dest, { dryRun });
    installed.push({ target: label, destination: dest, fileCount: files.length });
  };

  const doUpsertMd = (filePath, blockId, header, label) => {
    const existing = readText(filePath, "");
    const next = upsertManagedBlock(existing, blockId, sharedGlobalInstructions, {
      defaultHeader: header
    });
    if (!dryRun) writeText(filePath, next);
    installed.push({ target: label, destination: filePath, fileCount: 1 });
  };

  // 1. Antigravity (~/.gemini/config/)
  if (requestedTargets.includes("antigravity")) {
    const agySkills = path.join(homeDir, ".gemini", "config", "skills");
    const agyPluginDir = path.join(homeDir, ".gemini", "config", "plugins", "agentic-loop");
    doCopy(srcSkillsDir, agySkills, "antigravity:skills");
    doCopy(srcHooksDir, path.join(agyPluginDir, "hooks"), "antigravity:plugin-hooks");
    if (!dryRun) {
      writeJson(
        path.join(agyPluginDir, "plugin.json"),
        readJson(path.join(toolkitRoot, "adapters", "antigravity", "plugin.template.json"))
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

  // 2. Claude Code (~/.claude/)
  if (requestedTargets.includes("claude")) {
    doCopy(srcSkillsDir, path.join(homeDir, ".claude", "skills"), "claude:skills");
    const resolvedRoster = resolveAgentRoster(toolkitRoot, toolkitRoot);
    if (!dryRun) {
      for (const agent of resolvedRoster.agents.filter((a) => a.enabled)) {
        const modelLine = agent.models.claude && agent.models.claude !== "inherit" ? `model: ${agent.models.claude}\n` : "";
        const toolsLine = agent.tools?.claude ? `tools: ${agent.tools.claude}\n` : "";
        const body = `---\nname: ${agent.id}\ndescription: "${agent.whenToUse.replace(/"/g, '\\"')}"\n${modelLine}${toolsLine}---\n\n# ${agent.role}\n\n${agent.instructions.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n`;
        writeText(path.join(homeDir, ".claude", "agents", `${agent.id}.md`), body);
      }
    }
    installed.push({
      target: "claude:agents",
      destination: path.join(homeDir, ".claude", "agents"),
      fileCount: resolvedRoster.agents.filter((a) => a.enabled).length
    });
    doUpsertMd(
      path.join(homeDir, ".claude", "CLAUDE.md"),
      "GLOBAL-AGENTIC",
      "# Global Claude Code Agentic Setup",
      "claude:CLAUDE.md"
    );
  }

  // 3. OpenAI Codex CLI (~/.codex/ + ~/.agents/skills/) & OpenClaw (~/.agents/skills/)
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

  // 4. Hermes Agent (~/.hermes/skills/ + adapter snippets)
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
