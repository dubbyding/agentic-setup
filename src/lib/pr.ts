import { execFileSync } from "node:child_process";
import path from "node:path";
import { appendJsonl, ensureDir, writeJson, writeText } from "./fs-utils.ts";
import { getLocalMemoryPaths } from "./memory.ts";
import type { LearnedRule } from "./types.ts";

const NOISE_COMMENT_RE =
  /^(lgtm|looks good|nice|thanks|thank you|approved|ship it|\+1|👍|✅|done|fixed|updated)\s*[!.]*$/i;

export interface InlineReviewComment {
  id?: number;
  author: string;
  path: string;
  line: number | null;
  diffHunk?: string;
  body: string;
  url?: string;
  inReplyToId?: number | null;
  createdAt?: string;
}

export interface ReviewSummaryItem {
  author: string;
  state: string;
  body: string;
  submittedAt?: string;
}

export interface IssueCommentItem {
  author: string;
  body: string;
  url?: string;
  createdAt?: string;
}

export interface PrMetadata {
  number: number;
  title: string;
  url: string;
  headRefName?: string;
  baseRefName?: string;
  state?: string;
  reviewDecision?: string;
}

export interface PrReviewDigest {
  ok: true;
  pr: PrMetadata;
  summary: {
    inlineCommentCount: number;
    reviewSummaryCount: number;
    conversationCommentCount: number;
  };
  inlineComments: InlineReviewComment[];
  reviewSummaries: ReviewSummaryItem[];
  issueComments: IssueCommentItem[];
}

export interface PrReviewError {
  ok: false;
  error: string;
  missingGh?: boolean;
}

export interface ReviewCandidate {
  sourcePr: string;
  prTitle: string;
  kind: string;
  author: string;
  filePath: string;
  line: number | null;
  suggestedScope: string[];
  suggestedCategory: string;
  comment: string;
  url: string;
}

function classifyFeedbackCategory(text: string): string {
  const t = String(text || "").toLowerCase();
  if (/\b(test|spec|assert|coverage|mock|fixture|regression|edge case)\b/.test(t)) return "testing";
  if (/\b(auth|token|secret|xss|csrf|sql|inject|sanitize|permission|security|escape)\b/.test(t)) return "security";
  if (/\b(perf|latency|cache|n\+1|memory|complexity|slow|index|memo)\b/.test(t)) return "performance";
  if (/\b(arch|layer|module|decouple|boundary|service|dependency|circular|schema|validate|zod|abstraction)\b/.test(t)) {
    return "architecture";
  }
  if (/\b(naming|rename|format|lint|style|early return|readable|clean|comment|typing|type|any)\b/.test(t)) return "style";
  if (/\b(branch|commit|pr|changelog|migration|rollback)\b/.test(t)) return "git-pr";
  return "general";
}

function deriveScopeFromPath(filePath: string): string[] {
  if (!filePath) return ["**/*"];
  const parts = String(filePath).split("/");
  if (parts.length <= 1) return ["**/*"];
  return [`${parts.slice(0, Math.min(2, parts.length - 1)).join("/")}/**`];
}

export function extractReviewCandidates(
  prDigests: Array<{
    pr: Pick<PrMetadata, "number" | "title" | "url">;
    inlineComments?: InlineReviewComment[];
    reviewSummaries?: ReviewSummaryItem[];
  }>
): ReviewCandidate[] {
  const candidates: ReviewCandidate[] = [];

  for (const digest of prDigests) {
    const prRef = `#${digest.pr.number}`;
    const prTitle = digest.pr.title || "";

    for (const c of digest.inlineComments || []) {
      const body = String(c.body || "").trim();
      if (body.length < 15 || NOISE_COMMENT_RE.test(body)) continue;
      if (/\[bot\]$/i.test(c.author || "")) continue;
      candidates.push({
        sourcePr: prRef,
        prTitle,
        kind: "inline",
        author: c.author || "unknown",
        filePath: c.path || "",
        line: c.line || null,
        suggestedScope: deriveScopeFromPath(c.path),
        suggestedCategory: classifyFeedbackCategory(body),
        comment: body,
        url: c.url || digest.pr.url || ""
      });
    }

    for (const r of digest.reviewSummaries || []) {
      const body = String(r.body || "").trim();
      if (body.length < 15 || NOISE_COMMENT_RE.test(body)) continue;
      if (/\[bot\]$/i.test(r.author || "")) continue;
      candidates.push({
        sourcePr: prRef,
        prTitle,
        kind: `review:${r.state || "COMMENTED"}`,
        author: r.author || "unknown",
        filePath: "",
        line: null,
        suggestedScope: ["**/*"],
        suggestedCategory: classifyFeedbackCategory(body),
        comment: body,
        url: digest.pr.url || ""
      });
    }
  }

  return candidates;
}

export function buildPrHistoryReviewMarkdown(harvestResult: {
  generatedAt: string;
  prsInspected: number;
  candidates: ReviewCandidate[];
}): string {
  const lines = [
    "# Historical PR Review Harvest (Initial Learning Input)",
    "",
    `_Generated on ${harvestResult.generatedAt}. Inspected ${harvestResult.prsInspected} PR(s); extracted ${harvestResult.candidates.length} substantive review feedback item(s)._`,
    ""
  ];

  if (harvestResult.candidates.length === 0) {
    lines.push("_No substantive human review comments were found across the inspected PRs._");
    return lines.join("\n") + "\n";
  }

  lines.push("## How to Distill Into Permanent Rules");
  lines.push("Review the items below and add durable preferences/patterns into `.agentic/memory/rules.json` using:");
  lines.push("```bash");
  lines.push(
    'agentic memory add --title "..." --category "<cat>" --scope "<glob>" --rule "..." --source-pr "#<N>" --source-url "<url>"'
  );
  lines.push("agentic sync");
  lines.push("```");
  lines.push("");

  const byPr = new Map<string, ReviewCandidate[]>();
  for (const item of harvestResult.candidates) {
    if (!byPr.has(item.sourcePr)) byPr.set(item.sourcePr, []);
    byPr.get(item.sourcePr)!.push(item);
  }

  for (const [prRef, items] of byPr.entries()) {
    lines.push(`## PR ${prRef} — ${items[0].prTitle}`);
    for (const item of items) {
      const loc = item.filePath ? `\`${item.filePath}${item.line ? `:${item.line}` : ""}\`` : "PR-level";
      const snippet = item.comment.replace(/\r?\n+/g, " ").slice(0, 300);
      lines.push(
        `- **[${item.suggestedCategory}]** (${loc}, @${item.author}, scope \`${item.suggestedScope.join(", ")}\`): ${snippet}${item.url ? ` ([link](${item.url}))` : ""}`
      );
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

function runGh(
  args: string[],
  cwd: string
): { ok: true; stdout: string } | { ok: false; missing: boolean; error: string } {
  try {
    const stdout = execFileSync("gh", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { ok: true, stdout };
  } catch (err: unknown) {
    const e = err as { stderr?: Buffer | string; message?: string; code?: string };
    const stderr = e.stderr ? String(e.stderr).trim() : String(e.message || err);
    const missing = e.code === "ENOENT";
    return {
      ok: false,
      missing,
      error: missing
        ? "GitHub CLI (`gh`) is not installed or not in PATH. Install it from https://cli.github.com/ and run `gh auth login`."
        : stderr
    };
  }
}

interface RawGhPrView {
  number: number;
  title: string;
  url: string;
  headRefName: string;
  baseRefName: string;
  state: string;
  reviewDecision: string;
  reviews?: Array<{ author?: { login?: string }; state?: string; body?: string; submittedAt?: string }>;
  comments?: Array<{ author?: { login?: string }; body?: string; url?: string; createdAt?: string }>;
}

interface RawGhInlineComment {
  id: number;
  user?: { login?: string };
  path: string;
  line?: number | null;
  original_line?: number | null;
  diff_hunk?: string;
  body?: string;
  html_url?: string;
  in_reply_to_id?: number | null;
  created_at?: string;
}

export function fetchPrReviewDigest(prNumber: string | number, targetDir: string): PrReviewDigest | PrReviewError {
  const cwd = path.resolve(targetDir);
  const num = String(prNumber).replace(/^#/, "");

  const prView = runGh(
    [
      "pr",
      "view",
      num,
      "--json",
      "number,title,url,headRefName,baseRefName,state,reviewDecision,reviews,comments"
    ],
    cwd
  );

  if (!prView.ok) {
    return { ok: false, error: prView.error, missingGh: prView.missing };
  }

  const prData = JSON.parse(prView.stdout) as RawGhPrView;

  const inlineRes = runGh(["api", `repos/{owner}/{repo}/pulls/${num}/comments`, "--paginate", "--slurp"], cwd);

  let inlineComments: InlineReviewComment[] = [];
  if (inlineRes.ok && inlineRes.stdout.trim()) {
    try {
      const parsed = JSON.parse(inlineRes.stdout) as RawGhInlineComment[] | RawGhInlineComment[][];
      const flat: RawGhInlineComment[] = Array.isArray(parsed) ? parsed.flat() : [];
      inlineComments = flat.map((c) => ({
        id: c.id,
        author: c.user?.login || "unknown",
        path: c.path,
        line: c.line || c.original_line || null,
        diffHunk: c.diff_hunk || "",
        body: c.body || "",
        url: c.html_url || "",
        inReplyToId: c.in_reply_to_id || null,
        createdAt: c.created_at
      }));
    } catch {
      inlineComments = [];
    }
  }

  const reviewSummaries: ReviewSummaryItem[] = (prData.reviews || [])
    .filter((r) => (r.body && r.body.trim()) || r.state === "CHANGES_REQUESTED")
    .map((r) => ({
      author: r.author?.login || "unknown",
      state: r.state || "COMMENTED",
      body: r.body || "",
      submittedAt: r.submittedAt
    }));

  const issueComments: IssueCommentItem[] = (prData.comments || []).map((c) => ({
    author: c.author?.login || "unknown",
    body: c.body || "",
    url: c.url || "",
    createdAt: c.createdAt
  }));

  return {
    ok: true,
    pr: {
      number: prData.number,
      title: prData.title,
      url: prData.url,
      headRefName: prData.headRefName,
      baseRefName: prData.baseRefName,
      state: prData.state,
      reviewDecision: prData.reviewDecision
    },
    summary: {
      inlineCommentCount: inlineComments.length,
      reviewSummaryCount: reviewSummaries.length,
      conversationCommentCount: issueComments.length
    },
    inlineComments,
    reviewSummaries,
    issueComments
  };
}

export interface HarvestPrHistoryResult {
  ok: boolean;
  skipped: boolean;
  missingGh?: boolean;
  error?: string;
  generatedAt?: string;
  prsInspected: number;
  totalInlineComments?: number;
  totalReviewSummaries?: number;
  candidates: ReviewCandidate[];
  digests?: PrReviewDigest[];
  digestFile?: string;
  reviewDocFile?: string;
}

export function harvestPrHistory(
  targetDir: string,
  options: { limit?: number; state?: string; dryRun?: boolean } = {}
): HarvestPrHistoryResult {
  const cwd = path.resolve(targetDir);
  const limit = Number(options.limit || 25);
  const state = options.state || "all";
  const dryRun = Boolean(options.dryRun);

  const listRes = runGh(
    [
      "pr",
      "list",
      "--state",
      state,
      "--limit",
      String(limit),
      "--json",
      "number,title,url,state,mergedAt,createdAt,author,headRefName,baseRefName,reviewDecision"
    ],
    cwd
  );

  if (!listRes.ok) {
    return {
      ok: false,
      skipped: true,
      missingGh: listRes.missing,
      error: listRes.error,
      prsInspected: 0,
      candidates: []
    };
  }

  let prList: Array<{ number: number }> = [];
  try {
    prList = JSON.parse(listRes.stdout || "[]") as Array<{ number: number }>;
  } catch {
    prList = [];
  }

  const digests: PrReviewDigest[] = [];
  for (const pr of prList) {
    const digest = fetchPrReviewDigest(pr.number, cwd);
    if (digest.ok) {
      digests.push(digest);
    }
  }

  const candidates = extractReviewCandidates(digests);
  const generatedAt = new Date().toISOString();
  const result: HarvestPrHistoryResult = {
    ok: true,
    skipped: false,
    generatedAt,
    prsInspected: digests.length,
    totalInlineComments: digests.reduce((sum, d) => sum + d.summary.inlineCommentCount, 0),
    totalReviewSummaries: digests.reduce((sum, d) => sum + d.summary.reviewSummaryCount, 0),
    candidates,
    digests
  };

  const memPaths = getLocalMemoryPaths(cwd);
  const digestFile = path.join(memPaths.memDir, "pr-history-digest.json");
  const reviewDocFile = path.join(memPaths.memDir, "PR_HISTORY_REVIEW.md");
  const reviewMarkdown = buildPrHistoryReviewMarkdown({
    generatedAt,
    prsInspected: result.prsInspected,
    candidates
  });

  if (!dryRun) {
    ensureDir(memPaths.memDir);
    writeJson(digestFile, result);
    writeText(reviewDocFile, reviewMarkdown);
    appendJsonl(memPaths.reviewLogFile, {
      event: "pr_history_harvested",
      timestamp: generatedAt,
      prsInspected: result.prsInspected,
      candidateCount: candidates.length
    });
  }

  return {
    ...result,
    digestFile,
    reviewDocFile
  };
}

export function buildFixSummaryMarkdown({
  prNumber,
  fixedItems = [],
  proposedRules = [],
  verification = []
}: {
  prNumber: string | number;
  fixedItems?: string[];
  proposedRules?: Array<Pick<LearnedRule, "id" | "category" | "title" | "rule">>;
  verification?: string[];
}): string {
  const lines = [`### Review Fixes & Learning Update (PR #${String(prNumber).replace(/^#/, "")})`, ""];

  lines.push("#### Addressed Review Feedback");
  if (fixedItems.length === 0) {
    lines.push("- _Add specific fixes completed here._");
  } else {
    for (const item of fixedItems) {
      lines.push(`- ${item}`);
    }
  }

  lines.push("");
  lines.push("#### Proposed Learned Rules (PR-Gated Memory)");
  if (proposedRules.length === 0) {
    lines.push("- No new permanent rules proposed from this review round.");
  } else {
    lines.push(
      "The following lessons were added to `.agentic/memory/rules.json` and synced into `AGENTS.md` / `CLAUDE.md` in this PR. Review or edit them directly before merging:"
    );
    for (const rule of proposedRules) {
      lines.push(`- **${rule.id}** (${rule.category}): **${rule.title}** — ${rule.rule}`);
    }
  }

  if (verification.length > 0) {
    lines.push("");
    lines.push("#### Verification");
    for (const v of verification) {
      lines.push(`- \`${v}\``);
    }
  }

  return lines.join("\n") + "\n";
}

export function logPrFixEvent(targetDir: string, prNumber: string | number, details: Record<string, unknown> = {}): void {
  const { reviewLogFile } = getLocalMemoryPaths(targetDir);
  appendJsonl(reviewLogFile, {
    event: "pr_fix_recorded",
    timestamp: new Date().toISOString(),
    prNumber: String(prNumber).replace(/^#/, ""),
    ...details
  });
}
