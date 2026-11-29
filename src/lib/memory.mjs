import path from "node:path";
import {
  appendJsonl,
  fileExists,
  matchGlob,
  readJson,
  writeJson,
  writeText
} from "./fs-utils.mjs";
import { findParentWorkspaceRoot } from "./workspace.mjs";

const DEFAULT_MEMORY_BUDGET_BYTES = 14000;

export function getLocalMemoryPaths(targetDir) {
  const memDir = path.join(path.resolve(targetDir), ".agentic", "memory");
  return {
    memDir,
    rulesFile: path.join(memDir, "rules.json"),
    reviewLogFile: path.join(memDir, "review-log.jsonl"),
    compiledFile: path.join(memDir, "LEARNED_RULES.md")
  };
}

export function getGlobalMemoryPaths(toolkitRoot) {
  const memDir = path.join(path.resolve(toolkitRoot), "memory");
  return {
    memDir,
    rulesFile: path.join(memDir, "rules.json"),
    reviewLogFile: path.join(memDir, "review-log.jsonl"),
    compiledFile: path.join(memDir, "LEARNED_RULES.md")
  };
}

export function loadMemoryStore(rulesFile, scopeKind = "local") {
  const existing = readJson(rulesFile, null);
  if (existing && Array.isArray(existing.rules)) {
    return existing;
  }
  return {
    version: "1.0.0",
    scope: scopeKind,
    updatedAt: new Date().toISOString(),
    rules: []
  };
}

export function saveMemoryStore(rulesFile, store) {
  store.updatedAt = new Date().toISOString();
  writeJson(rulesFile, store);
  return store;
}

function nextRuleId(rules, prefix) {
  let maxNum = 0;
  for (const r of rules) {
    const match = String(r.id || "").match(new RegExp(`^${prefix}-(\\d+)$`));
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(3, "0")}`;
}

function tokenize(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );
}

export function computeTextSimilarity(a, b) {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / Math.max(setA.size, setB.size);
}

export function findSimilarRules(rules, candidateText, threshold = 0.55) {
  return rules
    .filter((r) => r.status !== "deprecated")
    .map((r) => ({
      rule: r,
      score: computeTextSimilarity(`${r.title} ${r.rule}`, candidateText)
    }))
    .filter((item) => item.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

export function addLearnedRule(rulesFile, reviewLogFile, input, options = {}) {
  const scopeKind = options.scopeKind || "local";
  const prefix = scopeKind === "global" ? "GR" : scopeKind === "workspace" ? "WR" : "LR";
  const store = loadMemoryStore(rulesFile, scopeKind);

  const candidateText = `${input.title || ""} ${input.rule || ""}`;
  const similar = findSimilarRules(store.rules, candidateText, 0.65);

  if (similar.length > 0 && !options.force) {
    return {
      added: false,
      duplicateOf: similar[0].rule,
      similarity: Number(similar[0].score.toFixed(2)),
      store
    };
  }

  const now = new Date().toISOString();
  const newRule = {
    id: nextRuleId(store.rules, prefix),
    title: String(input.title || "Untitled Rule").trim(),
    category: String(input.category || "general").trim().toLowerCase(),
    scope: Array.isArray(input.scope) && input.scope.length > 0 ? input.scope : ["**/*"],
    tags: Array.isArray(input.tags) ? input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean) : [],
    rule: String(input.rule || "").trim(),
    rationale: String(input.rationale || "").trim(),
    badExample: input.badExample ? String(input.badExample).trim() : "",
    goodExample: input.goodExample ? String(input.goodExample).trim() : "",
    sourcePr: input.sourcePr ? String(input.sourcePr).trim() : "manual",
    sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : "",
    status: input.status || "active",
    timesApplied: Number(input.timesApplied || 0),
    createdAt: now,
    updatedAt: now
  };

  store.rules.push(newRule);
  saveMemoryStore(rulesFile, store);

  if (reviewLogFile) {
    appendJsonl(reviewLogFile, {
      event: "rule_added",
      timestamp: now,
      ruleId: newRule.id,
      sourcePr: newRule.sourcePr,
      sourceUrl: newRule.sourceUrl,
      title: newRule.title,
      category: newRule.category
    });
  }

  return {
    added: true,
    rule: newRule,
    similarWarnings: similar.slice(0, 3).map((s) => ({ id: s.rule.id, title: s.rule.title, score: s.score })),
    store
  };
}

export function reinforceRule(rulesFile, reviewLogFile, ruleId, prRef = "") {
  const store = loadMemoryStore(rulesFile);
  const found = store.rules.find((r) => r.id.toLowerCase() === String(ruleId).toLowerCase());
  if (!found) return null;
  found.timesApplied = Number(found.timesApplied || 0) + 1;
  found.updatedAt = new Date().toISOString();
  saveMemoryStore(rulesFile, store);
  if (reviewLogFile) {
    appendJsonl(reviewLogFile, {
      event: "rule_applied",
      timestamp: found.updatedAt,
      ruleId: found.id,
      pr: prRef || null,
      timesApplied: found.timesApplied
    });
  }
  return found;
}

export function deprecateRule(rulesFile, reviewLogFile, ruleId, reason = "") {
  const store = loadMemoryStore(rulesFile);
  const found = store.rules.find((r) => r.id.toLowerCase() === String(ruleId).toLowerCase());
  if (!found) return null;
  found.status = "deprecated";
  found.deprecatedReason = reason;
  found.updatedAt = new Date().toISOString();
  saveMemoryStore(rulesFile, store);
  if (reviewLogFile) {
    appendJsonl(reviewLogFile, {
      event: "rule_deprecated",
      timestamp: found.updatedAt,
      ruleId: found.id,
      reason
    });
  }
  return found;
}

export function queryRules(allRules, filters = {}) {
  const { paths = [], tags = [], category = "", query = "", includeDeprecated = false } = filters;
  const normTags = tags.map((t) => t.toLowerCase().trim()).filter(Boolean);
  const normCategory = category.toLowerCase().trim();
  const normQuery = query.toLowerCase().trim();

  return allRules.filter((r) => {
    if (!includeDeprecated && r.status === "deprecated") return false;
    if (normCategory && r.category !== normCategory) return false;
    if (normTags.length > 0) {
      const ruleTags = (r.tags || []).map((t) => t.toLowerCase());
      const hasAnyTag = normTags.some((t) => ruleTags.includes(t) || r.category === t);
      if (!hasAnyTag) return false;
    }
    if (paths.length > 0) {
      const scopes = Array.isArray(r.scope) && r.scope.length > 0 ? r.scope : ["**/*"];
      const matchesPath = paths.some((p) => scopes.some((pattern) => matchGlob(pattern, p)));
      if (!matchesPath) return false;
    }
    if (normQuery) {
      const hay = `${r.id} ${r.title} ${r.rule} ${r.rationale} ${(r.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(normQuery)) return false;
    }
    return true;
  });
}

export function loadMergedRules(targetDir, toolkitRoot) {
  const resolvedTarget = path.resolve(targetDir);
  const globalPaths = getGlobalMemoryPaths(toolkitRoot);
  const localPaths = getLocalMemoryPaths(resolvedTarget);
  const parentWorkspaceRoot = findParentWorkspaceRoot(resolvedTarget);

  const globalStore = fileExists(globalPaths.rulesFile)
    ? loadMemoryStore(globalPaths.rulesFile, "global")
    : { rules: [] };
  const workspaceStore =
    parentWorkspaceRoot &&
    path.resolve(parentWorkspaceRoot) !== resolvedTarget &&
    fileExists(getLocalMemoryPaths(parentWorkspaceRoot).rulesFile)
      ? loadMemoryStore(getLocalMemoryPaths(parentWorkspaceRoot).rulesFile, "workspace")
      : { rules: [] };
  const localStore =
    resolvedTarget !== path.resolve(toolkitRoot) && fileExists(localPaths.rulesFile)
      ? loadMemoryStore(localPaths.rulesFile, "local")
      : { rules: [] };

  const globalActive = globalStore.rules
    .filter((r) => r.status !== "deprecated")
    .map((r) => ({ ...r, origin: "global" }));
  const workspaceActive = workspaceStore.rules
    .filter((r) => r.status !== "deprecated")
    .map((r) => ({ ...r, origin: "workspace" }));
  const localActive = localStore.rules
    .filter((r) => r.status !== "deprecated")
    .map((r) => ({ ...r, origin: "local" }));

  return {
    parentWorkspaceRoot,
    globalRules: globalActive,
    workspaceRules: workspaceActive,
    localRules: localActive,
    allActive: [...localActive, ...workspaceActive, ...globalActive]
  };
}

/**
 * Compiles active learned rules into a compact, budget-safe Markdown reference.
 * Respects context size limits so AGENTS.md / CLAUDE.md stay well under 24KB.
 */
export function compileLearnedRulesMarkdown(rules, options = {}) {
  const maxBytes = options.maxBytes || DEFAULT_MEMORY_BUDGET_BYTES;
  const heading = options.heading || "## Learned Rules (From Past PR Reviews)";

  const active = rules.filter((r) => r.status !== "deprecated");
  if (active.length === 0) {
    return `${heading}\n\n_No learned rules recorded yet. Rules extracted from PR reviews will appear here after \`agentic sync\`._\n`;
  }

  // Group by category; local rules appear before global rules inside each category
  const byCategory = new Map();
  for (const r of active) {
    const cat = r.category || "general";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(r);
  }

  const lines = [
    heading,
    "",
    "_Auto-generated from `.agentic/memory/rules.json` and global memory. Cite rule IDs (e.g., `LR-001`, `GR-001`) in PR descriptions when applied._",
    ""
  ];

  let byteCount = Buffer.byteLength(lines.join("\n"), "utf8");
  const overflow = [];

  for (const [category, catRules] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const catHeader = `### ${category.toUpperCase()}\n`;
    const headerBytes = Buffer.byteLength(catHeader, "utf8");
    const renderedCatLines = [];

    for (const r of catRules) {
      const scopeTag =
        Array.isArray(r.scope) && !(r.scope.length === 1 && r.scope[0] === "**/*")
          ? ` _(scope: \`${r.scope.join("`, `")}\`)_`
          : "";
      const sourceTag = r.sourcePr ? ` _(source: ${r.sourcePr})_` : "";
      const rationalePart = r.rationale ? ` Why: ${r.rationale}` : "";
      const bullet = `- **${r.id} — ${r.title}**${scopeTag}: ${r.rule}${rationalePart}${sourceTag}`;
      const bulletBytes = Buffer.byteLength(bullet + "\n", "utf8");

      if (byteCount + headerBytes + bulletBytes > maxBytes - 450) {
        overflow.push(r);
        continue;
      }
      renderedCatLines.push(bullet);
      byteCount += bulletBytes;
    }

    if (renderedCatLines.length > 0) {
      lines.push(catHeader.trimEnd());
      lines.push(...renderedCatLines);
      lines.push("");
      byteCount += headerBytes + 1;
    }
  }

  if (overflow.length > 0) {
    lines.push("### Additional Rules (On-Demand)");
    lines.push(
      `_${overflow.length} additional rule(s) omitted from inline summary to stay within context budget. Run \`agentic memory query --paths <files>\` before editing to retrieve them:_`
    );
    lines.push(`- Overflow IDs: ${overflow.map((r) => `\`${r.id}\` (${r.title})`).join(", ")}`);
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function promoteRuleToGlobal(targetDir, toolkitRoot, ruleId) {
  const localPaths = getLocalMemoryPaths(targetDir);
  const globalPaths = getGlobalMemoryPaths(toolkitRoot);
  const localStore = loadMemoryStore(localPaths.rulesFile, "local");
  const found = localStore.rules.find((r) => r.id.toLowerCase() === String(ruleId).toLowerCase());
  if (!found) {
    return { promoted: false, error: `Local rule ${ruleId} not found in ${localPaths.rulesFile}` };
  }

  const res = addLearnedRule(
    globalPaths.rulesFile,
    globalPaths.reviewLogFile,
    {
      ...found,
      sourcePr: `${path.basename(path.resolve(targetDir))}:${found.sourcePr || found.id}`
    },
    { scopeKind: "global" }
  );

  if (res.added) {
    const globalStore = loadMemoryStore(globalPaths.rulesFile, "global");
    writeText(
      globalPaths.compiledFile,
      compileLearnedRulesMarkdown(globalStore.rules, {
        heading: "# Global Learned Rules"
      })
    );
  }

  return { promoted: res.added, ...res };
}

export function getMemoryStats(rules) {
  const active = rules.filter((r) => r.status !== "deprecated");
  const deprecated = rules.filter((r) => r.status === "deprecated");
  const byCategory = {};
  let totalApplications = 0;
  for (const r of active) {
    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    totalApplications += Number(r.timesApplied || 0);
  }
  return {
    total: rules.length,
    active: active.length,
    deprecated: deprecated.length,
    totalApplications,
    byCategory
  };
}
