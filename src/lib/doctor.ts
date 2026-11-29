import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileExists, readText } from "./fs-utils.ts";
import { getMemoryStats, loadMergedRules } from "./memory.ts";

export interface DoctorCheck {
  name: string;
  status: "pass" | "warn" | "info" | "fail";
  detail: string;
}

export interface DoctorReport {
  root: string;
  checks: DoctorCheck[];
  ok: boolean;
}

function probeCommand(cmd: string, args: string[] = ["--version"]): { installed: boolean; version: string | null } {
  try {
    const out = execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
    return { installed: true, version: out.split(/\r?\n/)[0] };
  } catch {
    return { installed: false, version: null };
  }
}

export function runDoctor(targetDir: string, toolkitRoot: string): DoctorReport {
  const root = path.resolve(targetDir);
  const checks: DoctorCheck[] = [];

  const coreTools: Array<{ name: string; required: boolean; hint?: string }> = [
    { name: "node", required: true },
    { name: "git", required: true },
    {
      name: "gh",
      required: true,
      hint: "Install GitHub CLI (https://cli.github.com/) and run `gh auth login` for automatic PR creation & review fetching."
    }
  ];

  for (const t of coreTools) {
    const res = probeCommand(t.name);
    checks.push({
      name: `cli:${t.name}`,
      status: res.installed ? "pass" : t.required ? "warn" : "info",
      detail: res.installed && res.version ? res.version : t.hint || `${t.name} not found in PATH`
    });
  }

  const ghProbe = checks.find((c) => c.name === "cli:gh");
  if (ghProbe && ghProbe.status === "pass") {
    const authRes = probeCommand("gh", ["auth", "status"]);
    checks.push({
      name: "github:auth",
      status: authRes.installed ? "pass" : "warn",
      detail: authRes.installed
        ? "Authenticated with GitHub CLI"
        : "Run `gh auth login` to enable PR creation and comment fetching."
    });
  }

  const agentClis = ["claude", "codex", "agy", "openclaw", "hermes"];
  for (const cli of agentClis) {
    const res = probeCommand(cli);
    checks.push({
      name: `agent:${cli}`,
      status: res.installed ? "pass" : "info",
      detail: res.installed && res.version ? res.version : "Not detected in PATH (optional)"
    });
  }

  const agentsMdPath = path.join(root, "AGENTS.md");
  const claudeMdPath = path.join(root, "CLAUDE.md");
  const hasAgentsMd = fileExists(agentsMdPath);
  const hasClaudeMd = fileExists(claudeMdPath);

  checks.push({
    name: "file:AGENTS.md",
    status: hasAgentsMd ? "pass" : "warn",
    detail: hasAgentsMd
      ? `${Buffer.byteLength(readText(agentsMdPath), "utf8")} bytes (budget: 24,000 bytes)`
      : "Missing AGENTS.md — run `agentic init .` or `agentic sync .`"
  });

  if (hasAgentsMd) {
    const bytes = Buffer.byteLength(readText(agentsMdPath), "utf8");
    if (bytes > 22000) {
      checks.push({
        name: "budget:AGENTS.md",
        status: "warn",
        detail: `AGENTS.md is ${bytes} bytes (close to Antigravity 24,000-byte rule cap). Run the memory-curator skill to consolidate rules.`
      });
    }
  }

  checks.push({
    name: "file:CLAUDE.md",
    status: hasClaudeMd ? "pass" : "warn",
    detail: hasClaudeMd ? "Present" : "Missing CLAUDE.md — run `agentic sync .`"
  });

  const { localRules, globalRules, allActive } = loadMergedRules(root, toolkitRoot);
  const stats = getMemoryStats(allActive);
  checks.push({
    name: "memory:rules",
    status: "pass",
    detail: `${localRules.length} local active, ${globalRules.length} global active (${stats.totalApplications} recorded applications)`
  });

  return {
    root,
    checks,
    ok: checks.every((c) => c.status !== "fail")
  };
}
